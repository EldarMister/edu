import { ScrollView, View } from '@/components/themed';
import React, { useState } from 'react';
import { Image, StyleSheet, type ViewInstance as NativeView } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { Alert, Text, TextInput } from '@/components/typography';
import { SheetScrollView } from '@/components/BottomSheet';
import { useDeletionParticles } from '@/components/DeletionParticles';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { Select } from '@/components/Select';
import { Button } from '@/components/ui';
import { colors, fontSize, radius, spacing } from '@/theme';
import { RecordSort, useRecordCards } from './RecordCards';
import { apiError } from '@/lib/api';
import { useNotifications } from '@/store/notifications';
import { usePermissions } from '@/hooks/usePermissions';
import { useColumnPreference } from '@/hooks/useColumnPreference';
import { useT } from '@/lib/i18n';
import { prepStationOptions, usePrepStations } from '@/services/api/prepStations';
import { useMenuTaxOptions } from '@/services/api/taxes';
import { useMenuCostRows, useRecipeTrash, type MenuCostRow } from '@/services/api/menuWorkspace';
import { normalizeUnitLabel } from '@/services/api/warehouseUnits';
import { minDishUnitPrice, variantNamesLine } from '@/utils/format';
import { balanceMoney, balanceQuantity } from '@/utils/warehouseBalance';
import {
  useAdminCategories, useAdminDishes, useAdminGoods, useAdminSets, useDishMutations, useSetMutations,
  type AdminDish, type AdminGood,
} from '@/services/api/admin';
import type { PrepStation } from '@/types';
import type { MenuView } from './menuCatalogue';
import { MenuStockCatalogue } from './MenuStockCatalogue';
import { MenuCategoryWorkspace } from './MenuCategoriesWorkspace';
import { MenuEntryEditor } from './MenuEntryEditor';
import { WarehouseWorkspace } from './WarehouseWorkspace';
import { AdminLoadingSkeleton } from './AdminLoadingSkeleton';
import { WarehouseMultiSelect } from './WarehouseMultiSelect';
import { filterMenuGoods, initialMenuFilters, isGoodsCostColumn, MenuAdditionalFilters, MenuGoodsActions, menuGoodsColumns, useMenuGoodsColumns,
  type MenuFilters, type MenuGoodsColumn, type MenuSort } from './MenuGoodsControls';
import { dishTaxInput, dishTaxValue, effectiveMenuTaxId, MenuTaxSelect, menuTaxLabel } from './MenuTaxSelect';
import {
  accountingCost, compareRecipeValues, costExcludingVat, costPercent, lowestValue, markupPricing, markupValue, menuCategoryOptions, recipeCost,
  recipeMetric, salePrice,
} from './menuRecipeDraft';
import { useVatEnabled } from './MenuRecipeComposition';
import { DishComposition } from './MenuCatalogueDetails';
import { MenuImportButton, RecipeExportButton } from './MenuListTools';
import {
  AddButton, ColumnSettingsButton, DialogButtons, ListLoadError, MenuDialog, PartialCostText, printTableReport, RowActionMenu,
  RowIconButton, ToolIconButton, ToolTextButton, visibleColumns,
} from './MenuWorkspaceUi';
import { WorkspaceHeaderActions, WorkspaceHeaderCount } from './WorkspaceHeader';
import { resolveApiImage } from './menuImage';
export type { MenuView } from './menuCatalogue';

/** Меню (владелец/админ) — порт PWA MenuPage: товары, техкарты, полуфабрикаты, ингредиенты, категории. */
export function MenuScreen({ view = 'goods' }: { view?: MenuView } = {}) {
  if (view === 'ingredients' || view === 'preparations') return <MenuStockCatalogue key={view} view={view} />;
  if (view === 'categories' || view === 'ingredientCategories') {
    return <MenuCategoryWorkspace key={view} initialType={view === 'ingredientCategories' ? 'ingredients' : 'menu'} />;
  }
  return <MenuDishList key={view} view={view} />;
}

const recipePageSize = 24;
// PWA MenuPage recipeColumnLabels: the columns, their order and the Poster default set.
const recipeColumnLabels = {
  name: 'Название', category: 'Категория', station: 'Цех', weighted: 'Весовая тех. карта', tax: 'Налог', output: 'Выход',
  foodCostExcludingVat: 'Себестоимость без НДС', foodCost: 'Учётная себестоимость', price: 'Цена', profit: 'Прибыль', markupPercent: 'Наценка',
};
type RecipeColumn = keyof typeof recipeColumnLabels;
const recipeColumnOrder = Object.keys(recipeColumnLabels) as RecipeColumn[];
const recipeCostColumns = new Set<RecipeColumn>(['foodCostExcludingVat', 'foodCost', 'profit', 'markupPercent']);
/** Sorting by these needs the costs of every listed card, not only of the visible page. */
const recipeCostSortColumns = new Set<RecipeColumn>([...recipeCostColumns, 'output']);
const recipeTextColumns = new Set<RecipeColumn>(['category', 'station', 'weighted', 'tax']);
/** Shown until the user picks columns: the same set as Poster (the rest stay available in «Столбцы»). */
const recipePosterColumns = new Set<RecipeColumn>(['name', 'category', 'output', 'foodCostExcludingVat', 'price', 'profit', 'markupPercent']);
const recipeWidths: Record<RecipeColumn, number> = {
  name: 250, category: 140, station: 120, weighted: 140, tax: 165, output: 115, foodCostExcludingVat: 160, foodCost: 160, price: 125,
  profit: 115, markupPercent: 130,
};
type RecipeSort = { column: Exclude<RecipeColumn, 'name'>; direction: 1 | -1 } | null;
type Editor = { type: 'entry'; id?: string; action?: 'copy' } | { type: 'set'; id?: string } | { type: 'recipeTrash' } | null;

function MenuDishList({ view }: { view: 'goods' | 'recipes' }) {
  const t = useT();
  const isGoods = view === 'goods';
  const qc = useQueryClient();
  const push = useNotifications((state) => state.push);
  const particles = useDeletionParticles();
  const { canAction, canSection } = usePermissions();
  const editable = canAction('editMenu');
  const warehouse = canSection('warehouse');
  const [filters, setFilters] = useState(initialMenuFilters);
  const [sort, setSort] = useState<MenuSort>({ nameSort: 'asc', taxSort: '' });
  // Recipes sort by any column like Poster; goods keep their name / tax sort.
  const [recipeSortState, setRecipeSort] = useState<RecipeSort>(null);
  const [page, setPage] = useState(1);
  const updateFilters = (patch: Partial<MenuFilters>) => { setPage(1); setFilters((current) => ({ ...current, ...patch })); };
  const [editor, setEditor] = useState<Editor>(null);
  const [compositionId, setCompositionId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<AdminDish | null>(null);
  const [printing, setPrinting] = useState(false);
  const { stations } = usePrepStations();
  const categoriesQ = useAdminCategories();
  const taxes = useMenuTaxOptions().data ?? [];
  const displayTax = !isGoods && (taxes.length > 0 || !!filters.tax);
  const taxNames = new Map(taxes.map((tax) => [tax.id, menuTaxLabel(tax)]));
  const taxFilters = [{ value: 'none', label: 'Без налога' }, ...[...taxNames].map(([value, label]) => ({ value, label, translate: false }))];
  const menuTaxName = (item: AdminDish) => taxNames.get(effectiveMenuTaxId(item) ?? '') ?? '';
  const taxCell = (item: AdminDish) => menuTaxName(item) || '—';
  const dishesQ = useAdminDishes('', filters.search.trim(), !isGoods);
  const vat = useVatEnabled();
  const goodsColumns = useMenuGoodsColumns(canAction('warehouseCosts'), vat);
  const { columns, saveColumns } = goodsColumns;
  const goodsQ = useAdminGoods(isGoods, canAction('warehouseCosts') && columns.some(isGoodsCostColumn));
  const listQ = isGoods ? goodsQ : dishesQ;
  const dataColumns = columns.filter((column) => column !== 'name');
  const { remove, update } = useDishMutations();
  const canExportRecipes = !isGoods && warehouse && canAction('exportReports');
  const showRecipeCosts = !isGoods && warehouse && canAction('warehouseCosts');
  // A single accounting cost is displayed when the cafe disables VAT.
  const defaultCost = vat ? costExcludingVat : accountingCost;
  const recipeLabel = (column: RecipeColumn) => !vat && column === 'foodCostExcludingVat' ? 'Себестоимость' : recipeColumnLabels[column];
  const recipeDefaults = recipeColumnOrder.filter((column) =>
    (column !== 'tax' || displayTax) && (showRecipeCosts || !recipeCostColumns.has(column)) && (vat || column !== 'foodCost'));
  const recipeReset = recipeDefaults.filter((column) => recipePosterColumns.has(column));
  const [savedRecipeColumns, saveRecipeColumns] = useColumnPreference<RecipeColumn>('menu-recipes-v2', []);
  const recipeColumns = visibleColumns(vat ? savedRecipeColumns
    : [...new Set(savedRecipeColumns.map((column) => column === 'foodCost' ? 'foodCostExcludingVat' : column))], recipeReset, recipeDefaults);
  const recipeDataColumns = recipeColumns.slice(1);
  const filtered = Object.entries(filters).some(([, value]) => Array.isArray(value) ? value.length > 0 : !!value);
  const categories = categoriesQ.data ?? [];
  const categoryStations = new Map(categories.map((category) => [category.id, category.prepStation]));
  const categoryOptions = menuCategoryOptions(categories, { includeMain: true });
  const categoryLabels = new Map(categoryOptions.map(({ value, label }) => [value, label]));
  const dishStation = (dish: AdminDish) => dish.prepStation ?? categoryStations.get(dish.categoryId) ?? 'none';
  const stationOptions = [...stations.map((station) => ({ value: station.id, label: station.name, translate: station.isBuiltIn })),
    { value: 'none', label: 'Без цеха' }];
  const stationLabel = (dish: AdminDish) => stationOptions.find((option) => option.value === dishStation(dish))?.label ?? '—';
  const recipeSort = !isGoods && recipeSortState?.column && (recipeSortState.column !== 'tax' || recipeColumns.includes('tax')) ? recipeSortState : null;
  const sortsByCost = !!recipeSort && showRecipeCosts && recipeCostSortColumns.has(recipeSort.column);
  const costsByDish = new Map<string, MenuCostRow[]>();
  const recipeSortValue = (dish: AdminDish, column: RecipeColumn): string | number | null => {
    const costs = costsByDish.get(dish.id);
    switch (column) {
      case 'name': return dish.name;
      case 'category': return categoryLabels.get(dish.categoryId) ?? dish.category.name;
      case 'station': return stationLabel(dish);
      case 'weighted': return dish.isWeighted ? 1 : 0;
      case 'tax': return menuTaxName(dish) || null;
      case 'output': return lowestValue(costs, (row) => (row.output ?? row.approximateOutput)?.amount) ?? metadataOutput(dish)?.amount ?? null;
      case 'price': return dish.variants.length ? minDishUnitPrice(dish) : Number(dish.price);
      case 'foodCostExcludingVat': return lowestValue(costs, defaultCost);
      case 'foodCost': return lowestValue(costs, accountingCost);
      case 'profit': return lowestValue(costs, (row) => row.profit);
      case 'markupPercent': return lowestValue(costs, (row) => row.markupPercent);
    }
  };
  const byRecipeColumn = (current: NonNullable<RecipeSort>) => (a: AdminDish, b: AdminDish) =>
    compareRecipeValues(recipeSortValue(a, current.column), recipeSortValue(b, current.column), current.direction, a.name, b.name);
  const filteredRows = (isGoods ? filterMenuGoods(goodsQ.data ?? [], filters) : (dishesQ.data ?? []).filter((dish) =>
    (dish.catalogKind ?? (dish.hasDirectStock ? 'goods' : 'recipe')) === 'recipe' &&
    (!filters.categories.length || filters.categories.includes(dish.categoryId)) &&
    (!filters.stations.length || filters.stations.includes(dishStation(dish))) &&
    (!filters.tax || (effectiveMenuTaxId(dish) ?? 'none') === filters.tax) &&
    (!filters.availability || (filters.availability === 'visible' ? dish.isAvailable && dish.isActive : !dish.isAvailable || !dish.isActive)),
  )).sort((a, b) => {
    if (recipeSort) return a.name.localeCompare(b.name, 'ru');
    const listTaxSort = isGoods ? sort.taxSort : '';
    const byTax = listTaxSort ? menuTaxName(a).localeCompare(menuTaxName(b), 'ru') * (listTaxSort === 'desc' ? -1 : 1) : 0;
    return byTax || a.name.localeCompare(b.name, 'ru') * (sort.nameSort === 'desc' ? -1 : 1);
  });
  const recipePages = Math.max(1, Math.ceil(filteredRows.length / recipePageSize));
  const recipePage = Math.min(recipePages, Math.max(1, page));
  const pageOf = (list: AdminDish[]) => isGoods ? list : list.slice((recipePage - 1) * recipePageSize, recipePage * recipePageSize);
  const listSorted = recipeSort && !sortsByCost ? [...filteredRows].sort(byRecipeColumn(recipeSort)) : filteredRows;
  // PWA: sorting by a cost loads the costs of every filtered card (30 per request); otherwise only the visible page.
  const costIds = (sortsByCost ? filteredRows : pageOf(listSorted)).map(({ id }) => id);
  const costQuery = useMenuCostRows(costIds, showRecipeCosts && !editor && costIds.length > 0);
  for (const row of costQuery.rows) costsByDish.set(row.dishId, [...(costsByDish.get(row.dishId) ?? []), row]);
  const rows = sortsByCost && recipeSort ? [...filteredRows].sort(byRecipeColumn(recipeSort)) : listSorted;
  const visibleRows = pageOf(rows);
  const sortRecipesBy = (column: RecipeColumn) => {
    setPage(1);
    if (column === 'name') {
      setSort({ taxSort: '', nameSort: !recipeSort && sort.nameSort === 'asc' ? 'desc' : 'asc' });
      setRecipeSort(null);
    } else setRecipeSort({ column, direction: recipeSort?.column === column && recipeSort.direction > 0 ? -1 : 1 });
  };
  const unitOptions = [...new Set((goodsQ.data ?? []).flatMap((item) => item.goodsUnits))].sort((a, b) => a.localeCompare(b, 'ru'))
    .map((unit) => ({ value: unit, label: unit, translate: false }));
  const tableWidth = isGoods
    ? columns.reduce((sum, column) => sum + menuGoodsColumns[column].width, 0) + 120
    : recipeColumns.reduce((sum, column) => sum + recipeWidths[column], 0) + (warehouse ? 150 : 110);

  // Phones: every position is a block — the name on top, the columns under it as labelled values.
  const cards = useRecordCards();
  function priceCell(dish: AdminDish, display: string) {
    if (!(editable && !dish.isSet && !dish.isWeighted && !dish.variants.length)) return <Text style={[styles.cellText, styles.priceText]}>{display}</Text>;
    return <InlineMenuPrice name={dish.name} price={Number(dish.price)} display={display} onSave={async (price) => {
      await update.mutateAsync({ id: dish.id, price });
      void qc.invalidateQueries({ queryKey: ['admin', 'menu-entry', dish.id] });
      push({ message: 'Цена сохранена', type: 'success', at: new Date().toISOString() });
    }} />;
  }
  /** Like Poster, the markup is edited in the list: the price is recounted from the cost (sales tax included). */
  function markupCell(dish: AdminDish, label: string) {
    const costs = costsByDish.get(dish.id);
    const pricing = costs?.length === 1 ? markupPricing(costs[0]) : null;
    if (!editable || dish.isSet || dish.isWeighted || dish.variants.length || !pricing) {
      return <Text style={[styles.cellText, styles.priceText]} translate={label === 'По вариантам'}>{label}</Text>;
    }
    return <InlineMenuPrice kind="markup" name={dish.name} price={pricing.markupPercent} display={label} onSave={async (markup) => {
      const price = pricing.price(markup);
      if (!(price > 0)) throw new Error(t('С такой наценкой цена получится нулевой.'));
      await update.mutateAsync({ id: dish.id, price });
      void qc.invalidateQueries({ queryKey: ['admin', 'menu-entry', dish.id] });
      push({ message: `${t('Наценка сохранена, цена')} ${balanceMoney(price)}`, type: 'success', at: new Date().toISOString() });
    }} />;
  }
  /** PWA goodsCell: one value, or one line per variant «Вариант — value»; a hint when the cost is not known. */
  function goodsCost(dish: AdminGood, column: 'foodCostExcludingVat' | 'foodCost' | 'markupPercent') {
    const values = dish.goodsCosts ?? [];
    const format = column === 'markupPercent' ? costPercent : balanceMoney;
    const first = values[0]?.[column];
    const text = values.every((row) => row[column] === first) ? first == null ? '—' : format(first)
      : values.map((row) => `${row.variantName} — ${row[column] == null ? '—' : format(row[column] as number)}`).join('\n');
    const help = column === 'foodCost' && values.some((row) => row.foodCost === 0 && !row.costKnown)
      ? 'Нет данных о закупочной себестоимости'
      : column === 'foodCostExcludingVat' && values.some((row) => row.foodCostExcludingVat == null && row.costKnown)
        ? 'Нет подтверждённых данных для расчёта себестоимости без НДС' : '';
    return { text, help };
  }
  function goodsText(dish: AdminGood, column: MenuGoodsColumn): string {
    switch (column) {
      case 'foodCostExcludingVat':
      case 'foodCost':
      case 'markupPercent': return goodsCost(dish, column).text;
      case 'category': return categoryLabels.get(dish.categoryId) ?? dish.category.name;
      case 'price': return `${dish.variants.length ? 'от ' : ''}${balanceMoney(dish.goodsPrice)}`;
      case 'station': return stationOptions.find((option) => option.value === dish.goodsStation)?.label ?? dish.goodsStation;
      case 'unit': return dish.goodsUnits.join(', ');
      case 'weighted': return dish.isWeighted ? 'Да' : 'Нет';
      case 'availability': return dish.isAvailable && dish.isActive ? 'Доступен в меню' : 'Скрыт';
      case 'tax': return taxCell(dish);
      default: return dish.name;
    }
  }
  function recipeText(dish: AdminDish, column: RecipeColumn): { text: string; partial?: string[] | null } {
    const costs = costsByDish.get(dish.id);
    switch (column) {
      case 'category': return { text: categoryLabels.get(dish.categoryId) ?? dish.category.name };
      case 'tax': return { text: taxCell(dish) };
      case 'output': return { text: dishOutput(dish, costs) };
      case 'price': return { text: dish.variants.length ? `от ${balanceMoney(minDishUnitPrice(dish))}` : balanceMoney(Number(dish.price)) };
      case 'station': return { text: stationLabel(dish) };
      case 'weighted': return { text: dish.isWeighted ? 'Да' : 'Нет' };
      case 'foodCost': { const cost = recipeCost(costs, balanceMoney, accountingCost); return { text: cost.label, partial: cost.partial }; }
      case 'foodCostExcludingVat': { const cost = recipeCost(costs, balanceMoney, defaultCost, !vat); return { text: cost.label, partial: cost.partial }; }
      case 'profit': return { text: recipeMetric(costs, 'profit', balanceMoney) };
      case 'markupPercent': return { text: recipeMetric(costs, 'markupPercent', costPercent) };
      default: return { text: dish.name };
    }
  }
  async function printList() {
    if (printing) return;
    const headers = isGoods ? dataColumns.map((column) => menuGoodsColumns[column].label) : recipeDataColumns.map(recipeLabel);
    const values = visibleRows.map((dish) => [dish.name, ...(isGoods ? dataColumns.map((column) => goodsText(dish as AdminGood, column))
      : recipeDataColumns.map((column) => { const cell = recipeText(dish, column); return cell.text + (cell.partial ? '*' : ''); }))]);
    setPrinting(true);
    try {
      await printTableReport(isGoods ? 'Товары' : 'Техкарты', !isGoods && recipePages > 1 ? `Страница ${recipePage} из ${recipePages}` : '',
        ['Название', ...headers], values);
    } catch (failure) {
      push({ message: apiError(failure), type: 'error', at: new Date().toISOString() });
    } finally { setPrinting(false); }
  }
  async function onDelete(dish: AdminDish) {
    if (remove.isPending) return;
    setPendingDelete(null);
    const play = particles.capture(dish.id);
    try {
      await remove.mutateAsync(dish.id);
      play?.();
      push({ message: !isGoods && !dish.isSet ? 'Техкарта перемещена в корзину' : 'Позиция удалена', type: 'danger', at: new Date().toISOString() });
      if (!isGoods && !dish.isSet) void qc.invalidateQueries({ queryKey: ['admin', 'recipe-trash'] });
    } catch (failure) {
      push({ message: apiError(failure), type: 'error', at: new Date().toISOString() });
    }
  }
  const openDish = (dish: AdminDish) => setEditor({ type: dish.isSet ? 'set' : 'entry', id: dish.id });
  const nameHeader = <FastPressable accessibilityRole="button" accessibilityLabel={t('Сортировать по названию')}
    onPress={() => isGoods ? setSort({ nameSort: !sort.taxSort && sort.nameSort === 'asc' ? 'desc' : 'asc', taxSort: '' }) : sortRecipesBy('name')}>
    <Text style={styles.heading}>{t('Название')}{(isGoods ? sort.taxSort : recipeSort) ? '' : sort.nameSort === 'desc' ? ' ↓' : ' ↑'}</Text>
  </FastPressable>;
  const recipeHeader = (column: RecipeColumn) => {
    const sorted = recipeSort?.column === column;
    return <FastPressable accessibilityRole="button" accessibilityState={{ selected: sorted }} onPress={() => sortRecipesBy(column)}>
      <Text style={[styles.heading, !recipeTextColumns.has(column) && styles.right]}>
        {t(recipeLabel(column))}{sorted ? (recipeSort.direction < 0 ? ' ↓' : ' ↑') : ''}</Text>
    </FastPressable>;
  };
  const taxHeader = <FastPressable accessibilityRole="button" accessibilityLabel={t('Сортировать по налогу')}
    onPress={() => setSort({ ...sort, taxSort: sort.taxSort === 'asc' ? 'desc' : 'asc' })}>
    <Text style={styles.heading} translate>Налог{sort.taxSort === 'asc' ? ' ↑' : sort.taxSort === 'desc' ? ' ↓' : ''}</Text>
  </FastPressable>;

  return (
    <View style={styles.particleFrame}>
      <SheetScrollView contentContainerStyle={styles.listContent} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <View style={styles.menuCard}>
          {/* PWA MenuPage: the count and the catalogue actions live in the workspace header. */}
          <WorkspaceHeaderCount count={listQ.isSuccess ? rows.length : undefined} />
          {!editor ? <WorkspaceHeaderActions>
            <View style={styles.headerActions}>
              {isGoods ? <MenuGoodsActions filters={filters} sort={sort} {...goodsColumns}
                ready={goodsQ.isSuccess} canExport={canAction('exportReports')} /> : null}
              {!isGoods ? <ColumnSettingsButton columns={recipeColumns} available={recipeDefaults} resetColumns={recipeReset}
                label={recipeLabel} onChange={(selected, reset) =>
                  saveRecipeColumns(reset && selected.join(',') === recipeReset.join(',') ? [] : selected)} /> : null}
              {canExportRecipes ? <RecipeExportButton kind="recipes" ids={rows.map(({ id }) => id)} pending={!dishesQ.isSuccess} /> : null}
              {editable ? <MenuImportButton kind={isGoods ? 'goods' : 'recipe'} /> : null}
              <ToolIconButton icon="adminPrinter" label="Печать" loading={printing} onPress={() => void printList()}
                disabled={!listQ.isSuccess || !visibleRows.length || (showRecipeCosts && costQuery.isPending)} />
              {!isGoods && editable ? <ToolTextButton catalogue icon="trash" label="Корзина" onPress={() => setEditor({ type: 'recipeTrash' })} /> : null}
              {!isGoods && editable ? <RowActionMenu label="Другие действия" actions={[{ value: 'set', label: 'Добавить сет' }]}
                onAction={() => setEditor({ type: 'set' })} /> : null}
              {editable ? <AddButton accessibilityLabel={isGoods ? 'Добавить товар' : 'Добавить блюдо'} onPress={() => setEditor({ type: 'entry' })} /> : null}
            </View>
          </WorkspaceHeaderActions> : null}
          <View style={styles.headerWrap}>
            {/* PWA poster-toolbar: the 200px search, then the filters, wrapping in one row. */}
            <View style={styles.filterRow}>
              <TextInput style={[styles.search, styles.searchField]} placeholder={isGoods ? t('Поиск товаров') : t('Поиск техкарт')} accessibilityLabel={isGoods ? t('Поиск товаров') : t('Поиск техкарт')}
                placeholderTextColor={colors.textLight} value={filters.search} onChangeText={(search) => updateFilters({ search })} />
              <WarehouseMultiSelect label="Категория" options={categoryOptions.map((option) => ({ ...option, translate: false }))}
                value={filters.categories} onChange={(selected) => updateFilters({ categories: selected })} />
              <WarehouseMultiSelect label="Цех" options={stationOptions}
                value={filters.stations} onChange={(selected) => updateFilters({ stations: selected })} />
              <MenuAdditionalFilters filters={filters} update={updateFilters} goods={isGoods} units={unitOptions}
                taxes={isGoods || displayTax ? taxFilters : []} />
            </View>
          </View>
          {categoriesQ.isError ? <View style={styles.inset}><ListLoadError error={categoriesQ.error} onRetry={() => void categoriesQ.refetch()} pending={categoriesQ.isFetching} /></View> : null}
          {showRecipeCosts && costQuery.isError ? <View style={styles.inset}><ListLoadError error={costQuery.error}
            onRetry={() => void costQuery.refetch()} pending={costQuery.isFetching} /></View> : null}
          {listQ.isPending ? <AdminLoadingSkeleton /> : listQ.isError ? (
            <View style={styles.inset}><ListLoadError error={listQ.error} onRetry={() => void listQ.refetch()} pending={listQ.isFetching} /></View>
          ) : <>
            <ScrollView horizontal={!cards} scrollEnabled={!cards} showsHorizontalScrollIndicator contentContainerStyle={cards ? undefined : { width: tableWidth }}>
              <View style={cards ? undefined : { width: tableWidth }}>
                {cards && !isGoods ? <View style={styles.cardSort}><RecordSort columns={recipeColumns.map((key) => ({ key, label: recipeLabel(key) }))}
                  active={recipeSort?.column ?? 'name'} descending={recipeSort ? recipeSort.direction < 0 : sort.nameSort === 'desc'}
                  onSort={sortRecipesBy} /></View>
                : cards ? <View style={styles.tableHead}>
                  <View style={styles.headCell}>{nameHeader}</View>
                  {dataColumns.some((column) => column === 'tax') ? <View style={styles.headCell}>{taxHeader}</View> : null}
                </View> : <View style={styles.tableHead}>
                  <View style={[styles.headCell, { width: isGoods ? menuGoodsColumns.name.width : recipeWidths.name }]}>{nameHeader}</View>
                  {isGoods ? dataColumns.map((column) => <View key={column} style={[styles.headCell, { width: menuGoodsColumns[column].width }]}>
                    {column === 'tax' ? taxHeader : <Text style={[styles.heading, column === 'price' && styles.right]} translate>{menuGoodsColumns[column].label}</Text>}
                  </View>) : recipeDataColumns.map((column) => <View key={column} style={[styles.headCell, { width: recipeWidths[column] }]}>
                    {recipeHeader(column)}
                  </View>)}
                </View>}
                {visibleRows.map((dish) => <React.Fragment key={dish.id}>
                  <View ref={(row: NativeView | null) => particles.register(dish.id, row)} collapsable={false}
                    style={[styles.dishRow, cards && styles.dishCard, compositionId === dish.id && styles.dishRowExpanded]}>
                    <FastPressable accessibilityRole="button" onPress={() => openDish(dish)}
                      style={[styles.nameCell, cards ? styles.cardName : { width: isGoods ? menuGoodsColumns.name.width : recipeWidths.name }]}>
                      <View style={styles.thumb}>{dish.imageUrl ? <Image source={{ uri: resolveApiImage(dish.imageUrl) ?? undefined }} style={styles.thumbImage} /> : null}</View>
                      <View style={styles.nameText}>
                        <Text style={styles.dishName} numberOfLines={2}>
                          {dish.name}
                          {dish.isSet ? <Text style={styles.nameTag} translate>{'  '}Сет</Text> : null}
                          {!dish.isAvailable || !dish.isActive ? <Text style={styles.nameTag} translate>{'  '}Скрыт</Text> : null}
                        </Text>
                        {dish.variants.length > 0 ? <Text style={styles.variants} numberOfLines={1}>{variantNamesLine(dish.variants)}</Text> : null}
                      </View>
                    </FastPressable>
                    {isGoods ? dataColumns.map((column) => <View key={column} style={cards ? styles.cardCell : [styles.cell, { width: menuGoodsColumns[column].width }]}>
                      {cards ? <Text style={styles.cardLabel} translate>{menuGoodsColumns[column].label}</Text> : null}
                      {column === 'price' ? priceCell(dish, goodsText(dish as AdminGood, column))
                        : isGoodsCostColumn(column) ? (() => {
                          const cost = goodsCost(dish as AdminGood, column as 'foodCost');
                          return <Text style={[styles.cellText, !cards && styles.right, styles.strongCell]} accessibilityHint={cost.help ? t(cost.help) : undefined}
                            onPress={cost.help ? () => Alert.alert(cost.help) : undefined}>{cost.text}</Text>;
                        })()
                        : <Text style={styles.cellText} numberOfLines={2} translate={column === 'weighted' || column === 'availability'}>{goodsText(dish as AdminGood, column)}</Text>}
                    </View>) : recipeDataColumns.map((column) => {
                      const cell = recipeText(dish, column);
                      const left = recipeTextColumns.has(column);
                      return <View key={column} style={cards ? styles.cardCell : [styles.cell, { width: recipeWidths[column] }]}>
                        {cards ? <Text style={styles.cardLabel} translate>{recipeLabel(column)}</Text> : null}
                        {column === 'price' ? priceCell(dish, cell.text) : column === 'markupPercent' ? markupCell(dish, cell.text)
                          : cell.partial ? <PartialCostText style={[styles.cellText, !cards && styles.right, styles.strongCell]} missing={cell.partial}>{cell.text}</PartialCostText>
                          : <Text style={[styles.cellText, !left && !cards && styles.right, !left && styles.strongCell]} numberOfLines={2}
                            translate={cell.text === 'По вариантам' || column === 'weighted'}>{cell.text}</Text>}
                      </View>;
                    })}
                    <View style={[styles.actions, cards && styles.cardActions]}>
                      {!isGoods && warehouse ? <RowIconButton icon="eye" label={`${t('Состав')}: ${dish.name}`} active={compositionId === dish.id}
                        onPress={() => setCompositionId(compositionId === dish.id ? null : dish.id)} /> : null}
                      {editable ? <RowIconButton label={`${t('Редактировать')}: ${dish.name}`} onPress={() => openDish(dish)} />
                        : !(!isGoods && warehouse) ? <RowIconButton icon="eye" label={`${t('Открыть')}: ${dish.name}`} onPress={() => openDish(dish)} /> : null}
                      {(() => {
                        // PWA MenuPage row menu: «Открыть» for a read-only tech card, «Копировать» for products too, «Удалить».
                        const actions = [
                          ...(!editable && !isGoods && warehouse ? [{ value: 'open', label: 'Открыть' }] : []),
                          ...(editable && !dish.isSet && (isGoods || canAction('warehouseRecipes')) ? [{ value: 'copy', label: 'Копировать' }] : []),
                          ...(editable ? [{ value: 'delete', label: 'Удалить', danger: true }] : []),
                        ];
                        return actions.length ? <RowActionMenu label={`Действия: ${dish.name}`} title={dish.name} disabled={remove.isPending}
                          actions={actions} onAction={(action) => {
                            if (action === 'open') openDish(dish);
                            if (action === 'delete') setPendingDelete(dish);
                            if (action === 'copy') setEditor({ type: 'entry', id: dish.id, action: 'copy' });
                          }} /> : null;
                      })()}
                    </View>
                  </View>
                  {compositionId === dish.id ? <View style={styles.detail}><DishComposition dish={dish} /></View> : null}
                </React.Fragment>)}
              </View>
            </ScrollView>
            {!isGoods && recipePages > 1 ? <View style={styles.pagination} accessibilityLabel={t('Страницы техкарт')}>
              <Button title="‹" variant="secondary" size="md" disabled={recipePage <= 1} onPress={() => setPage(recipePage - 1)} />
              <Text style={styles.pageText}>Страница {recipePage} из {recipePages}</Text>
              <Button title="›" variant="secondary" size="md" disabled={recipePage >= recipePages} onPress={() => setPage(recipePage + 1)} />
            </View> : null}
            {!rows.length ? <View style={styles.empty} accessibilityRole="text">
              <Text style={styles.emptyText} translate>{filtered ? 'Нет позиций по выбранным условиям'
                : isGoods ? editable ? 'Добавьте первый товар для продажи' : 'Товаров пока нет'
                  : editable ? 'Добавьте первое блюдо' : 'Блюд пока нет'}</Text>
              {filtered ? <FastPressable accessibilityRole="button" onPress={() => updateFilters(initialMenuFilters)}>
                <Text style={styles.link} translate>Сбросить фильтры</Text>
              </FastPressable> : null}
            </View> : null}
          </>}
        </View>
      </SheetScrollView>
      {editable && pendingDelete ? <MenuDialog title={isGoods ? 'Удалить товар' : 'Удалить позицию'} onClose={() => setPendingDelete(null)}
        footer={<DialogButtons>
          <Button title="Отмена" variant="secondary" onPress={() => setPendingDelete(null)} style={styles.flex} />
          <Button title="Удалить" variant="danger" fontWeight="600" disabled={remove.isPending} onPress={() => void onDelete(pendingDelete)} style={styles.flex} />
        </DialogButtons>}>
        <Text style={styles.dialogText}>{t('Удалить')} «{pendingDelete.name}» {t('из меню?')}</Text>
        <Text style={styles.dialogMuted} translate>{!isGoods && !pendingDelete.isSet
          ? 'Техкарта переместится в корзину, её можно будет восстановить.'
          : 'Позиция исчезнет из меню. История заказов сохранится.'}</Text>
      </MenuDialog> : null}
      {editor?.type === 'entry' ? <MenuEntryEditor id={editor.id} kind={isGoods ? 'goods' : 'recipe'}
        categoryId={filters.categories.length === 1 ? filters.categories[0] : ''}
        copy={editor.action === 'copy' && editable && (isGoods || canAction('warehouseRecipes'))} onClose={() => setEditor(null)} /> : null}
      {editor?.type === 'set' ? (editor.id ? <ExistingSetPage id={editor.id} onClose={() => setEditor(null)} />
        : <SetEditor set={null} onClose={() => setEditor(null)} />) : null}
      {editor?.type === 'recipeTrash' && !isGoods && editable ? <RecipeTrashPage onClose={() => setEditor(null)} /> : null}
      {particles.overlay}
    </View>
  );
}

/** Like the PWA, output comes from the cost rows; without them the saved metadata is shown. */
function dishOutput(dish: AdminDish, costs?: MenuCostRow[]) {
  if (costs?.length) {
    const approximate = costs.some(({ output, approximateOutput }) => !output && approximateOutput);
    const outputs = costs.flatMap(({ output, approximateOutput }) => { const value = output ?? approximateOutput; return value ? [value] : []; });
    if (!outputs.length) return '—';
    const units = new Set(outputs.map(({ unit }) => normalizeUnitLabel(unit)));
    if (units.size > 1 || outputs.length !== costs.length) return 'По вариантам';
    const amounts = outputs.map(({ amount }) => amount);
    const min = Math.min(...amounts), max = Math.max(...amounts);
    const label = (amount: number) => balanceQuantity(amount, normalizeUnitLabel(outputs[0].unit));
    return min === max ? (approximate ? '≈ ' : '') + label(min)
      : `${balanceQuantity(min, normalizeUnitLabel(outputs[0].unit)).replace(/\s\S+$/, '')} – ${label(max)}`;
  }
  if (dish.variants.length) return 'По вариантам';
  const output = metadataOutput(dish);
  return output ? balanceQuantity(output.amount, output.unit ? normalizeUnitLabel(output.unit) : '') : '—';
}

function metadataOutput(dish: AdminDish) {
  const metadata = (dish as AdminDish & { recipeMetadata?: { outputQuantity?: number; outputUnit?: string } | null }).recipeMetadata;
  return metadata?.outputQuantity != null ? { amount: metadata.outputQuantity, unit: metadata.outputUnit ?? '' } : null;
}

const inlineFields = {
  price: { noun: 'цену', title: 'Цена', parse: (draft: string) => { const value = salePrice(draft); return value != null && value > 0 ? value : null; },
    invalid: 'Введите цену больше нуля, до двух знаков после запятой.' },
  markup: { noun: 'наценку', title: 'Наценка', parse: markupValue, invalid: 'Введите наценку в процентах, например 250 или 120,5.' },
};

function InlineMenuPrice({ name, price, display, onSave, kind = 'price' }: {
  name: string; price: number; display: string; onSave: (price: number) => Promise<void>; kind?: keyof typeof inlineFields;
}) {
  const t = useT();
  const field = inlineFields[kind];
  const markup = kind === 'markup';
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const submitting = React.useRef(false);
  const close = () => { setDraft(null); setError(''); };
  async function save() {
    if (submitting.current || draft == null) return;
    const next = field.parse(draft);
    if (next == null) { setError(field.invalid); return; }
    if (next === price) { close(); return; }
    submitting.current = true;
    setSaving(true);
    try { await onSave(next); close(); }
    catch (failure) { setError(failure instanceof Error && !('isAxiosError' in failure) ? failure.message : apiError(failure)); }
    finally { submitting.current = false; setSaving(false); }
  }
  if (draft == null) return <FastPressable accessibilityRole="button"
    accessibilityLabel={`${t(markup ? 'Изменить наценку' : 'Изменить цену')}: ${name}, ${display}`}
    onPress={() => setDraft(String(price).replace('.', ','))} style={styles.inlinePrice}>
    <Text style={[styles.cellText, styles.priceText, styles.underline]}>{display}</Text>
  </FastPressable>;
  return <View style={styles.inlineEditor}>
    <View style={styles.inlineRow}>
      <TextInput value={draft} autoFocus selectTextOnFocus editable={!saving} keyboardType="decimal-pad" accessibilityLabel={`${t(field.title)}: ${name}`}
        onChangeText={(value) => { setDraft(value); setError(''); }} onSubmitEditing={() => void save()}
        style={[styles.inlineInput, !!error && { borderColor: colors.danger }]} />
      <FastPressable accessibilityRole="button" accessibilityLabel={t(markup ? 'Сохранить наценку' : 'Сохранить цену')} disabled={saving} onPress={() => void save()} style={styles.inlineButton}>
        <PwaIcon name="check" size={16} color={colors.primary} />
      </FastPressable>
      <FastPressable accessibilityRole="button" accessibilityLabel={t(markup ? 'Отменить изменение наценки' : 'Отменить изменение цены')} disabled={saving} onPress={close} style={styles.inlineButton}>
        <PwaIcon name="close" size={16} color={colors.textMuted} />
      </FastPressable>
    </View>
    {error ? <Text accessibilityRole="alert" style={styles.inlineError} translate>{error}</Text> : null}
  </View>;
}

const trashWidths = [240, 180, 140, 150, 120];

function RecipeTrashPage({ onClose }: { onClose: () => void }) {
  const t = useT();
  const { list, restore } = useRecipeTrash();
  const push = useNotifications((state) => state.push);
  const { stations } = usePrepStations();
  const categories = useAdminCategories().data ?? [];
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string[]>([]);
  const [stationFilter, setStationFilter] = useState<string[]>([]);
  const categoryNames = new Map(menuCategoryOptions(categories, { includeMain: true }).map(({ value, label }) => [value, label]));
  const stationNames = new Map<string, string>(prepStationOptions(stations).map(({ value, label }) => [value, label]));
  const recipes = list.data ?? [];
  const categoryOptions = Array.from(new Map(recipes.map(({ category }) =>
    [category.id, { value: category.id, label: categoryNames.get(category.id) ?? category.name, translate: false }])).values())
    .sort((a, b) => a.label.localeCompare(b.label, 'ru'));
  const stationOptions = [...new Set(recipes.map(({ prepStation }) => prepStation))]
    .map((value) => ({ value, label: stationNames.get(value) ?? value, translate: false })).sort((a, b) => a.label.localeCompare(b.label, 'ru'));
  const query = search.trim().toLocaleLowerCase('ru');
  const rows = recipes.filter(({ name, category, prepStation }) => (!query || name.toLocaleLowerCase('ru').includes(query))
    && (!categoryFilter.length || categoryFilter.includes(category.id)) && (!stationFilter.length || stationFilter.includes(prepStation)));
  // PWA RecipeTrashPage: a table Название / Категория / Цех / Дата удаления; phones keep one block per card.
  const cards = useRecordCards();
  const deletedAt = (value: string) => new Date(value).toLocaleString('ru-RU', { timeZone: 'Asia/Bishkek', dateStyle: 'short', timeStyle: 'short' });
  const restoreButton = (row: (typeof rows)[number]) => <FastPressable accessibilityRole="button" accessibilityLabel={t('Восстановить') + ' ' + row.name}
    disabled={restore.isPending} onPress={() => restore.mutate(row.id, { onSuccess: () =>
      push({ message: `Техкарта «${row.name}» восстановлена`, type: 'success', at: new Date().toISOString() }) })}>
    <Text style={styles.link} translate>Восстановить</Text>
  </FastPressable>;
  return <WarehouseWorkspace title="Корзина техкарт" onClose={onClose}>
    <ScrollView contentContainerStyle={styles.pageContent} keyboardShouldPersistTaps="handled">
      <Text style={styles.dialogMuted} translate>Техкарту с её вариантами и модификаторами можно восстановить в течение 30 дней после удаления.</Text>
      <TextInput style={styles.search} placeholder={t('Поиск техкарт в корзине')} accessibilityLabel={t('Поиск техкарт в корзине')}
        placeholderTextColor={colors.textLight} value={search} onChangeText={setSearch} />
      <View style={styles.filterRow}>
        <WarehouseMultiSelect label="Категория" value={categoryFilter} options={categoryOptions} onChange={setCategoryFilter} />
        <WarehouseMultiSelect label="Цех" value={stationFilter} options={stationOptions} onChange={setStationFilter} />
      </View>
      {list.isPending ? <AdminLoadingSkeleton /> : list.isError ? <ListLoadError error={list.error} pending={list.isFetching} onRetry={() => void list.refetch()} />
        : !rows.length ? <Text style={styles.dialogText} translate>{recipes.length ? 'Техкарты по этим фильтрам не найдены' : 'Корзина пуста'}</Text>
        : !cards ? <ScrollView horizontal showsHorizontalScrollIndicator={false}><View style={styles.trashTable}>
          <View style={styles.trashTableRow}>
            {['Название', 'Категория', 'Цех', 'Дата удаления'].map((label, index) =>
              <Text key={label} style={[styles.trashHead, { width: trashWidths[index] }]} translate>{label}</Text>)}
            <View style={{ width: trashWidths[4] }} />
          </View>
          {rows.map((row) => <View key={row.id} style={styles.trashTableRow}>
            <Text style={[styles.trashCell, { width: trashWidths[0] }]}>{row.name}</Text>
            <Text style={[styles.trashCell, { width: trashWidths[1] }]}>{categoryNames.get(row.category.id) ?? row.category.name}</Text>
            <Text style={[styles.trashCell, { width: trashWidths[2] }]}>{stationNames.get(row.prepStation) ?? row.prepStation}</Text>
            <Text style={[styles.trashCell, { width: trashWidths[3] }]}>{deletedAt(row.archivedAt)}</Text>
            <View style={[styles.trashAction, { width: trashWidths[4] }]}>{restoreButton(row)}</View>
          </View>)}
        </View></ScrollView>
        : <View style={styles.trashList}>{rows.map((row) => <View key={row.id} style={styles.trashRow}>
          <View style={styles.flex}>
            <Text style={styles.dishName}>{row.name}</Text>
            <Text style={styles.dialogMuted}>{[categoryNames.get(row.category.id) ?? row.category.name, stationNames.get(row.prepStation) ?? row.prepStation,
              deletedAt(row.archivedAt)].join(' · ')}</Text>
          </View>
          {restoreButton(row)}
        </View>)}</View>}
      {restore.isError ? <Text accessibilityRole="alert" style={styles.error}>{apiError(restore.error)}</Text> : null}
    </ScrollView>
  </WarehouseWorkspace>;
}

export function ExistingSetPage({ id, onClose }: { id: string; onClose: () => void }) {
  const setsQ = useAdminSets();
  if (setsQ.isPending) return <WarehouseWorkspace title="Сет" onClose={onClose} pending />;
  if (setsQ.isError) return <WarehouseWorkspace title="Сет" onClose={onClose}>
    <View style={styles.pageContent}><ListLoadError error={setsQ.error} onRetry={() => void setsQ.refetch()} pending={setsQ.isFetching} /></View>
  </WarehouseWorkspace>;
  const set = setsQ.data.find((item) => item.id === id);
  if (!set) return <WarehouseWorkspace title="Сет не найден" onClose={onClose}>
    <View style={styles.pageContent}><Text style={styles.dialogText} translate>Позиция удалена или недоступна.</Text></View>
  </WarehouseWorkspace>;
  return <SetEditor key={id} set={set} onClose={onClose} />;
}

interface SetCompDraft { uid: string; dishId: string; dishVariantId?: string; name: string; quantity: number; removable: boolean; replaceable: boolean }

function SetEditor({ set, onClose }: { set: AdminDish | null; onClose: () => void }) {
  const isEdit = !!set;
  const { canAction } = usePermissions();
  const editable = canAction('editMenu');
  const { create, update } = useSetMutations();
  const { stations } = usePrepStations();
  const push = useNotifications((s) => s.push);
  const [name, setName] = useState(set?.name ?? '');
  const [tax, setTax] = useState(() => dishTaxValue(set));
  const [price, setPrice] = useState(set ? String(Number(set.price)) : '');
  const [prepStation, setPrepStation] = useState<PrepStation>(set?.prepStation ?? '');
  const [components, setComponents] = useState<SetCompDraft[]>(() => (set?.setComponents ?? []).flatMap((component) => {
    const dish = component.dish ?? component.dishVariant?.dish;
    if (!dish) return [];
    return [{ uid: component.id, dishId: dish.id, name: component.dishVariant ? `${dish.name} ${component.dishVariant.name}` : dish.name,
      quantity: component.quantity, removable: component.removable, replaceable: component.replaceable,
      ...(component.dishVariant?.id ? { dishVariantId: component.dishVariant.id } : {}) }];
  }));
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const dishesQ = useAdminDishes('', search.trim());
  const pending = create.isPending || update.isPending;
  type Candidate = { dishId: string; dishVariantId?: string; name: string };
  const candidates: Candidate[] = (dishesQ.data ?? []).filter((dish) => !dish.isSet && dish.isActive)
    .flatMap((dish): Candidate[] => dish.variants.length > 0
      ? dish.variants.map((variant) => ({ dishId: dish.id, dishVariantId: variant.id, name: `${dish.name} ${variant.name}` }))
      : [{ dishId: dish.id, name: dish.name }])
    .filter((candidate) => !components.some((component) => component.dishId === candidate.dishId && component.dishVariantId === candidate.dishVariantId));
  const patchComp = (uid: string, patch: Partial<SetCompDraft>) =>
    setComponents((current) => current.map((component) => (component.uid === uid ? { ...component, ...patch } : component)));
  const submit = async () => {
    if (!editable || pending) return;
    setError('');
    const priceNum = Number(price.replace(',', '.'));
    if (!name.trim()) return setError('Укажите название сета');
    if (!Number.isFinite(priceNum) || priceNum <= 0) return setError('Цена сета должна быть больше 0');
    if (components.length === 0) return setError('Добавьте блюда в состав сета');
    const body = {
      name: name.trim(), price: priceNum, ...(tax !== dishTaxValue(set) ? dishTaxInput(tax) : {}), prepStation: prepStation || null,
      components: components.map((component) => ({ dishId: component.dishId, dishVariantId: component.dishVariantId,
        quantity: Math.max(1, component.quantity), removable: component.removable, replaceable: component.replaceable })),
    };
    try {
      if (isEdit) {
        await update.mutateAsync({ id: set!.id, ...body });
        push({ message: 'Сет обновлён', type: 'success', at: new Date().toISOString() });
      } else {
        await create.mutateAsync(body);
        push({ message: 'Сет создан', type: 'success', at: new Date().toISOString() });
      }
      onClose();
    } catch (err) { setError(apiError(err)); }
  };
  return <WarehouseWorkspace onClose={onClose} title={isEdit ? (editable ? 'Изменить сет' : set!.name) : 'Новый сет'}
    footer={editable ? <Button title={isEdit ? 'Сохранить' : 'Создать сет'} fontWeight="600" loading={pending} onPress={() => void submit()} /> : undefined}>
    <ScrollView contentContainerStyle={styles.pageContent} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <View pointerEvents={editable && !pending ? 'auto' : 'none'} style={styles.formStack}>
        <View style={styles.grid2}>
          <LabeledField label="Название" style={styles.flex}>
            <TextInput style={styles.input} value={name} onChangeText={setName} placeholder="Сет-6" placeholderTextColor={colors.textLight} />
          </LabeledField>
          <LabeledField label="Цена (с)" style={styles.flex}>
            <TextInput style={styles.input} value={price} onChangeText={setPrice} keyboardType="decimal-pad" placeholderTextColor={colors.textLight} />
          </LabeledField>
        </View>
        <LabeledField label="Куда отправлять сет">
          <Select value={prepStation} onChange={setPrepStation} title="Куда отправлять сет"
            options={[{ value: '', label: 'По категории' }, ...prepStationOptions(stations, prepStation)]} />
        </LabeledField>
        <LabeledField label="Налог">
          <MenuTaxSelect value={tax} onChange={setTax} inherit categoryTaxId={set?.category.taxId} disabled={!editable || pending} />
        </LabeledField>
        <View>
          <Text style={styles.fieldLabel} translate>Состав сета</Text>
          {components.length === 0 ? <Text style={styles.setEmptyBox} translate>{editable ? 'Добавьте блюда из списка ниже' : 'Состав сета не задан'}</Text>
            : <View style={styles.formStackSm}>{components.map((component) => <View key={component.uid} style={styles.setCompRow}>
              <Text style={styles.setCompName} numberOfLines={1}>{component.name}</Text>
              <View style={styles.setControls}>
                <View style={styles.qtyControl}>
                  <FastPressable accessibilityRole="button" accessibilityLabel="Уменьшить количество" hitSlop={6} style={styles.qtyBtn}
                    onPress={() => patchComp(component.uid, { quantity: Math.max(1, component.quantity - 1) })}>
                    <PwaIcon name="minus" size={14} color={colors.textSecondary} strokeWidth={2} />
                  </FastPressable>
                  <Text style={styles.qtyValue}>{component.quantity}</Text>
                  <FastPressable accessibilityRole="button" accessibilityLabel="Увеличить количество" hitSlop={6} style={styles.qtyBtn}
                    onPress={() => patchComp(component.uid, { quantity: component.quantity + 1 })}>
                    <PwaIcon name="plus" size={14} color={colors.textSecondary} strokeWidth={2} />
                  </FastPressable>
                </View>
                <SetFlag label="убирать" checked={component.removable} onChange={(removable) => patchComp(component.uid, { removable })} />
                <SetFlag label="заменять" checked={component.replaceable} onChange={(replaceable) => patchComp(component.uid, { replaceable })} />
                {editable ? <FastPressable accessibilityRole="button" accessibilityLabel="Убрать из состава" hitSlop={6} style={styles.trashBtn}
                  onPress={() => setComponents((current) => current.filter((item) => item.uid !== component.uid))}>
                  <PwaIcon name="trash" size={16} color={colors.danger} strokeWidth={2} />
                </FastPressable> : null}
              </View>
            </View>)}</View>}
        </View>
        {editable ? <View>
          <Text style={styles.fieldLabel} translate>Добавить блюдо</Text>
          <TextInput style={styles.input} value={search} onChangeText={setSearch} placeholder="Поиск блюда" placeholderTextColor={colors.textLight} />
          <View style={styles.candidateList}>
            {dishesQ.isPending ? <AdminLoadingSkeleton /> : dishesQ.isError
              ? <ListLoadError error={dishesQ.error} onRetry={() => void dishesQ.refetch()} pending={dishesQ.isFetching} />
              : <>
                {candidates.map((candidate) => <FastPressable key={`${candidate.dishId}-${candidate.dishVariantId ?? ''}`} style={styles.candidateRow}
                  onPress={() => setComponents((current) => [...current, { uid: `tmp-${candidate.dishId}-${candidate.dishVariantId ?? ''}-${Date.now()}`,
                    dishId: candidate.dishId, dishVariantId: candidate.dishVariantId, name: candidate.name, quantity: 1, removable: true, replaceable: true }])}>
                  <Text style={styles.candidateName} numberOfLines={1}>{candidate.name}</Text>
                  <PwaIcon name="plus" size={16} color={colors.primary} strokeWidth={2.4} />
                </FastPressable>)}
                {candidates.length === 0 ? <Text style={styles.emptySmall} translate>Блюда не найдены</Text> : null}
              </>}
          </View>
        </View> : null}
        {error ? <Text style={styles.error} translate>{error}</Text> : null}
      </View>
    </ScrollView>
  </WarehouseWorkspace>;
}

function SetFlag({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return <FastPressable accessibilityRole="checkbox" accessibilityState={{ checked }} onPress={() => onChange(!checked)} style={styles.setFlag}>
    <View style={[styles.checkBox, checked && styles.checkBoxOn]}>{checked ? <PwaIcon name="check" size={12} color={colors.white} /> : null}</View>
    <Text style={styles.setFlagLabel} translate>{label}</Text>
  </FastPressable>;
}

function LabeledField({ label, children, style }: { label: string; children: React.ReactNode; style?: object }) {
  return <View style={style}><Text style={styles.fieldLabel} translate>{label}</Text>{children}</View>;
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  particleFrame: { flex: 1 },
  listContent: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: 12 },
  pageContent: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  menuCard: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, borderRadius: 16, overflow: 'hidden' },
  headerWrap: { gap: 12, padding: 16, borderBottomWidth: 1, borderColor: colors.border },
  inset: { paddingHorizontal: 16 },
  search: { height: 40, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.white,
    paddingHorizontal: spacing.md, fontSize: fontSize.sm, color: colors.textPrimary },
  filterRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
  headerActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: 4 },
  searchField: { width: 200, maxWidth: '100%' },
  tableHead: { flexDirection: 'row', borderBottomWidth: 1, borderColor: colors.border },
  headCell: { paddingHorizontal: 16, paddingVertical: 12, justifyContent: 'center' },
  heading: { fontSize: 12, color: colors.textMuted },
  right: { textAlign: 'right' },
  dishRow: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
  dishRowExpanded: { backgroundColor: colors.background },
  dishCard: { flexWrap: 'wrap', alignItems: 'flex-start', paddingBottom: 6 },
  cardName: { width: '100%' },
  cardCell: { width: '50%', paddingHorizontal: 16, paddingBottom: 8, alignItems: 'flex-start' },
  cardLabel: { fontSize: 11, lineHeight: 16, color: colors.textMuted },
  cardActions: { flex: 0, width: '100%', minHeight: 36 },
  cardSort: { paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1, borderColor: colors.border },
  nameCell: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 16, paddingRight: 12, paddingVertical: 12 },
  thumb: { width: 48, height: 36 },
  thumbImage: { width: 48, height: 36, borderRadius: 4 },
  nameText: { flex: 1, minWidth: 0 },
  dishName: { fontSize: 14, fontWeight: '500', color: colors.textPrimary },
  nameTag: { fontSize: 12, fontWeight: '400', color: colors.textMuted },
  variants: { marginTop: 2, fontSize: 12, color: colors.textMuted },
  cell: { paddingHorizontal: 16, paddingVertical: 12, justifyContent: 'center' },
  cellText: { fontSize: 14, color: colors.textSecondary },
  strongCell: { color: colors.textPrimary },
  priceText: { textAlign: 'right', fontWeight: '500', color: colors.textPrimary },
  underline: { textDecorationLine: 'underline' },
  actions: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 8, paddingHorizontal: 12 },
  compositionLink: { fontSize: 12, color: colors.primary },
  detail: { padding: 16, borderBottomWidth: 1, borderColor: colors.border, backgroundColor: colors.background },
  pagination: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: spacing.sm, padding: spacing.md },
  pageText: { fontSize: 14, color: colors.textPrimary },
  empty: { paddingVertical: 48, alignItems: 'center', gap: spacing.md },
  emptyText: { textAlign: 'center', fontSize: 14, color: colors.textMuted },
  link: { fontSize: 14, color: colors.primary },
  dialogText: { fontSize: 14, color: colors.textPrimary },
  dialogMuted: { fontSize: 14, color: colors.textMuted },
  error: { fontSize: 14, color: colors.danger },
  inlinePrice: { alignSelf: 'flex-end', paddingHorizontal: 4 },
  inlineEditor: { alignItems: 'flex-end', gap: 4 },
  inlineRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  inlineInput: { width: 84, height: 36, borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: 8, textAlign: 'right',
    fontSize: 14, color: colors.textPrimary, backgroundColor: colors.white },
  inlineButton: { width: 32, height: 36, alignItems: 'center', justifyContent: 'center' },
  inlineError: { maxWidth: 176, fontSize: 12, color: colors.danger },
  trashTable: { minWidth: '100%', borderTopWidth: 1, borderColor: colors.border },
  trashTableRow: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderColor: colors.border },
  trashHead: { padding: 12, fontSize: 14, color: colors.textSecondary },
  trashCell: { padding: 12, fontSize: 14, color: colors.textPrimary },
  trashAction: { padding: 12, alignItems: 'flex-end' },
  trashList: { borderTopWidth: 1, borderColor: colors.border },
  trashRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md, borderBottomWidth: 1, borderColor: colors.border },
  formStack: { gap: spacing.md },
  formStackSm: { gap: 6 },
  grid2: { flexDirection: 'row', gap: spacing.md },
  fieldLabel: { marginBottom: 6, fontSize: fontSize.sm, fontWeight: '500', color: colors.textSecondary },
  input: { height: 44, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: spacing.md,
    fontSize: fontSize.base, color: colors.textPrimary, backgroundColor: colors.white },
  setEmptyBox: { borderWidth: 1, borderStyle: 'dashed', borderColor: colors.border, borderRadius: radius.md, padding: spacing.md,
    fontSize: fontSize.sm, color: colors.textMuted },
  setCompRow: { gap: spacing.sm, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  setCompName: { fontSize: 15, color: colors.textPrimary },
  setControls: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  qtyControl: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, overflow: 'hidden' },
  qtyBtn: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  qtyValue: { minWidth: 32, textAlign: 'center', fontSize: fontSize.sm, fontWeight: '600', color: colors.textPrimary },
  setFlag: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 32 },
  setFlagLabel: { fontSize: 12, color: colors.textSecondary },
  checkBox: { width: 16, height: 16, borderRadius: 3, borderWidth: 1.5, borderColor: colors.slate300, alignItems: 'center', justifyContent: 'center' },
  checkBoxOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  trashBtn: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center', marginLeft: 'auto' },
  candidateList: { marginTop: spacing.sm, gap: 4, maxHeight: 320 },
  candidateRow: { minHeight: 42, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md,
    borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: spacing.md },
  candidateName: { flex: 1, minWidth: 0, fontSize: 15, color: colors.textPrimary },
  emptySmall: { paddingVertical: spacing.md, textAlign: 'center', fontSize: fontSize.sm, color: colors.textMuted },
});
