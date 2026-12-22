// Port of PWA warehouse/MenuStockCatalogue.tsx + IngredientsTab.tsx (catalogue mode) for «Ингредиенты» and «Полуфабрикаты».
import React, { useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { ScrollView, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button } from '@/components/ui';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { AnchoredDropdown } from '@/components/AnchoredDropdown';
import { SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { usePermissions } from '@/hooks/usePermissions';
import { useColumnPreference } from '@/hooks/useColumnPreference';
import { useAuth } from '@/store/auth';
import { useNotifications } from '@/store/notifications';
import {
  qty, useIngredientMutations, useIngredients, useWarehouseLocations, useWarehousePolicy,
  type Ingredient,
} from '@/services/api/warehouse';
import { useIngredientCategories } from '@/services/api/menuWorkspace';
import { UNIT_OPTIONS, unitConversionFactor, type UnitCode } from '@/services/api/warehouseUnits';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { balanceMoney, balanceQuantity, balanceValue, stockQuantity } from '@/utils/warehouseBalance';
import { balanceCategoryKey, ingredientCategoryOptions } from '@/utils/warehouseBalanceColumns';
import { colors, spacing } from '@/theme';
import { surfaceStyles, useTableRoom } from './reportSurface';
import { WorkspaceHeaderActions, WorkspaceHeaderCount } from './WorkspaceHeader';
import { WorkspaceSearch } from './WorkspaceSearch';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { WarehouseWorkspace } from './WarehouseWorkspace';
import { AdminLoadingSkeleton } from './AdminLoadingSkeleton';
import { CatalogueUsage, PreparationComposition, PreparationCost, type UsageTarget } from './MenuCatalogueDetails';
import { CatalogueUsageEditor } from './CatalogueUsageEditor';
import { CatalogueIngredientEditor } from './CatalogueIngredientEditor';
import { NewIngredientCategory } from './MenuCategoriesWorkspace';
import { IngredientImportButton, RecipeExportButton } from './MenuListTools';
import { PreparationCardEditor } from './WarehousePreparationTab';
import { PreparationBatchSheet } from './PreparationBatchEditor';
import { ProductionBatchPage } from './WarehouseProductionTab';
import { WarehouseMovementJournal, lastThirtyDays } from './WarehouseMovementJournal';
import { ingredientLossText } from './menuRecipeDraft';
import { shareCsv } from './print';
import {
  AddButton, ColumnSettingsButton, DialogButtons, ListLoadError, MenuDialog, printTableReport, RowActionMenu, RowIconButton,
  ToolIconButton, ToolTextButton, visibleColumns,
} from './MenuWorkspaceUi';

export { CatalogueIngredientEditor } from './CatalogueIngredientEditor';

export function rawCatalogueItems(items: Ingredient[]) {
  return items.filter(item => !item.isPrepared && item.kind !== 'preparation' && item.kind !== 'prepared_dish' && item.kind !== 'goods' && item.kind !== 'beverage');
}

const ingredientColumns = {
  name: { label: 'Название', width: 180 },
  category: { label: 'Категория', width: 130 },
  unit: { label: 'Ед. измерения', width: 110 },
  pieceWeight: { label: 'Вес / объём штуки', width: 140, numeric: true, optional: true },
  losses: { label: 'Потери', width: 170 },
  stock: { label: 'Остатки на складах', width: 150, numeric: true },
  cost: { label: 'Себестоимость', width: 125, numeric: true, costs: true },
  total: { label: 'Сумма остатков', width: 130, numeric: true, costs: true },
};
type IngredientColumn = keyof typeof ingredientColumns;
type ColumnSpec = { label: string; width: number; numeric?: boolean; costs?: boolean; optional?: boolean };
const spec = (key: IngredientColumn): ColumnSpec => ingredientColumns[key];
const prepLabels = { name: 'Название', output: 'Выход', cost: 'Себестоимость' };
type PrepColumn = keyof typeof prepLabels;
const prepWidths: Record<PrepColumn, number> = { name: 220, output: 130, cost: 140 };
type StockFilter = '' | 'low' | 'empty';
type Editor = { type: 'item'; item: Ingredient | null } | { type: 'preparation'; id?: string; copy?: boolean } | { type: 'produce'; item: Ingredient }
  | { type: 'usage'; target: UsageTarget }
  | { type: 'batch'; id: string } | null;
type CatalogueItem = Ingredient & { pieceWeightGrams?: number | null; knownRecipeTotalCost?: number | null; stockValue?: number | null };

export function MenuStockCatalogue({ view = 'ingredients', initialCategory = '' }: { view?: 'ingredients' | 'preparations' | 'packaging'; /** A balanceCategoryKey, as the category filter keeps it. */ initialCategory?: string }) {
  const t = useT();
  const { canSection, canEditSection, canAction } = usePermissions();
  const push = useNotifications((state) => state.push);
  const userId = useAuth((state) => state.user?.id);
  const allowed = canSection('warehouse');
  const preparedCatalogue = view === 'preparations';
  // PWA MENU_NAV «Упаковки»: the same catalogue as ingredients, limited to kind 'packaging'.
  const packagingCatalogue = view === 'packaging';
  const costs = canAction('warehouseCosts');
  const query = useIngredients('', undefined, allowed);
  const categoryQuery = useIngredientCategories(allowed && !preparedCatalogue);
  const locations = useWarehouseLocations(allowed);
  const policy = useWarehousePolicy(allowed);
  const warehouse = locations.data?.locations.find((location) => location.isDefault) ?? locations.data?.locations[0];
  const production = !!(policy.data?.warehouseProductionEnabled || policy.data?.productionInUse);
  const { remove } = useIngredientMutations();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState(initialCategory);
  const [unit, setUnit] = useState('');
  const [filter, setFilter] = useState<StockFilter>('');
  const [sort, setSort] = useState<'asc' | 'desc'>('asc');
  const [details, setDetails] = useState<Map<string, 'usage' | 'composition'>>(new Map());
  const [editor, setEditor] = useState<Editor>(null);
  const [history, setHistory] = useState<Ingredient | null>(null);
  const [creatingCategory, setCreatingCategory] = useState(false);
  const [removing, setRemoving] = useState<Ingredient | null>(null);
  const [guideHidden, setGuideHidden] = useState(true);
  const guideKey = 'edu-preparation-guide:' + (userId ?? '');
  React.useEffect(() => {
    if (!preparedCatalogue) return;
    let active = true;
    void AsyncStorage.getItem(guideKey).then((value) => { if (active) setGuideHidden(value === 'hidden'); }).catch(() => setGuideHidden(false));
    return () => { active = false; };
  }, [guideKey, preparedCatalogue]);
  const ingredientOptions = (Object.keys(ingredientColumns) as IngredientColumn[]).filter((key) => costs || !spec(key).costs);
  const ingredientDefaults = ingredientOptions.filter((key) => !spec(key).optional);
  // PWA: «Упаковки» и «Ингредиенты» share one set of columns.
  const [savedIngredientColumns, saveIngredientColumns] = useColumnPreference<IngredientColumn>('menu-ingredients', []);
  const selectedIngredientColumns = visibleColumns(savedIngredientColumns, ingredientDefaults, ingredientOptions);
  const ingredientDataColumns = selectedIngredientColumns.slice(1);
  const prepAvailable: PrepColumn[] = costs ? ['name', 'output', 'cost'] : ['name', 'output'];
  const [savedPrepColumns, savePrepColumns] = useColumnPreference<PrepColumn>('menu-preparations', []);
  const prepColumns = visibleColumns(savedPrepColumns, prepAvailable);
  const searchText = search.trim().toLocaleLowerCase();
  const catalogueRows = ((query.data ?? []) as CatalogueItem[]).filter((item) => preparedCatalogue ? item.isPrepared
    : packagingCatalogue ? item.kind === 'packaging'
      : !item.isPrepared && item.kind !== 'goods' && item.kind !== 'beverage' && item.kind !== 'packaging');
  // A category from the directory is found by its id: two may share a name («Соусы · №4»). Older servers give names only.
  const [categoryType, categoryKey] = category ? JSON.parse(category) as [string, string] : ['', ''];
  const inCategory = (item: Ingredient) => !category || (categoryType === 'id' ? item.categoryId === categoryKey : item.category === categoryKey);
  const rows = catalogueRows.filter((item) => (!searchText || [item.name, item.category].some((value) => value?.toLocaleLowerCase().includes(searchText)))
    && inCategory(item) && (!unit || item.displayUnit === unit)
    && (preparedCatalogue || !filter || (filter === 'empty' ? item.stock <= 0 : item.isLow && item.stock > 0)))
    .sort((a, b) => a.name.localeCompare(b.name, 'ru') * (sort === 'desc' ? -1 : 1));
  const categories = [...new Set([...(categoryQuery.data ?? []).map(({ name }) => name),
    ...catalogueRows.flatMap((item) => item.category ? [item.category] : [])])].sort((a, b) => a.localeCompare(b, 'ru'));
  const categoryRecords = ingredientCategoryOptions(categoryQuery.data ?? []);
  const categoryLabels = new Map(categoryRecords.map((option) => [option.value, option.label]));
  const categoryOptions = [...categoryRecords.map((option) => ({
    value: option.id ? balanceCategoryKey('id', option.id) : balanceCategoryKey('legacy', option.name), label: option.label, translate: false,
  })), ...categories.filter((name) => !categoryRecords.some((record) => record.name === name))
    .map((name) => ({ value: balanceCategoryKey('legacy', name), label: name, translate: false }))];
  const categoryLabel = (item: Ingredient) => item.categoryId ? categoryLabels.get(item.categoryId) ?? item.category : item.category;
  const virtual = (item: Ingredient) => !!item.isPrepared && item.preparationMode === 'virtual';
  const unitCost = (item: Ingredient) => virtual(item) ? item.recipeUnitCost ?? null : item.avgCost;
  const listCost = (item: Ingredient) => preparedCatalogue ? item.recipeTotalCost ?? null : unitCost(item);
  const stock = (item: Ingredient) => virtual(item) ? 'По рецепту' : stockQuantity(item.stock, item);
  const output = (item: Ingredient) => item.recipeOutputQuantity != null && item.recipeOutputUnit
    ? balanceQuantity(item.recipeOutputQuantity * (unitConversionFactor(item.recipeOutputUnit, item.displayUnit) ?? 1), item.unit, item.unitType) : 'Не задан';
  const itemValue = (item: CatalogueItem) => item.stockValue !== undefined ? item.stockValue : balanceValue(item);
  const valuedRows = rows.filter((item) => !virtual(item));
  const total = valuedRows.reduce((sum, item) => sum + (itemValue(item) ?? 0), 0);
  const unknown = valuedRows.some((item) => item.avgCost == null && item.stockBase !== 0);
  const canEditItem = canAction(preparedCatalogue ? 'warehouseRecipes' : 'warehouseSettings');
  const manageIngredients = !preparedCatalogue && canEditItem && canEditSection('warehouse') && canEditSection('menu');
  const canCreate = canEditSection('menu') && canEditSection('warehouse') && canAction(preparedCatalogue ? 'warehouseRecipes' : 'warehouseReceive');
  const filtered = !!(searchText || category || unit || (!preparedCatalogue && filter));
  const showTotal = !preparedCatalogue && costs && rows.length > 0 && selectedIngredientColumns.includes('total');
  const totalLabel = unknown ? 'Известная стоимость' : 'Итого';
  const showGuide = preparedCatalogue && query.isSuccess && catalogueRows.length === 0 && !guideHidden;
  // PWA md: below 768 every entry is a block — the name on top, the columns under it as labelled values.
  const { width } = useWindowDimensions();
  const cards = width < 768, phone = width < 640;
  const minWidth = preparedCatalogue ? prepColumns.reduce((sum, key) => sum + prepWidths[key], 200)
    : selectedIngredientColumns.reduce((sum, key) => sum + spec(key).width, manageIngredients ? 140 : 104);
  // The table keeps 16px at its sides; the name takes the spare room.
  const { stretch, onLayout } = useTableRoom(minWidth + 32);
  const tableWidth = minWidth + 32 + stretch;
  const nameWidth = (preparedCatalogue ? prepWidths.name : spec('name').width) + stretch;
  function toggle(id: string, kind: 'usage' | 'composition') {
    setDetails((current) => {
      const next = new Map(current);
      if (next.get(id) === kind) next.delete(id); else next.set(id, kind);
      return next;
    });
  }
  function ingredientText(item: CatalogueItem, key: IngredientColumn): string {
    switch (key) {
      case 'name': return item.name;
      case 'category': return categoryLabel(item) || 'Без категории';
      case 'unit': return item.unit;
      case 'pieceWeight': return item.unitType !== 'count' ? '—' : [item.pieceWeightGrams != null && qty(item.pieceWeightGrams, 'г'),
        item.pieceVolumeMl != null && qty(item.pieceVolumeMl, 'мл')].filter(Boolean).join(' · ') || '—';
      case 'losses': return ingredientLossText(item) || '—';
      case 'stock': return stock(item);
      case 'cost': { const value = listCost(item); return value == null ? '—' : balanceMoney(value); }
      case 'total': { const value = itemValue(item); return value == null ? '—' : balanceMoney(value); }
    }
  }
  async function report(print: boolean) {
    const title = preparedCatalogue ? 'Полуфабрикаты' : packagingCatalogue ? 'Упаковки' : 'Ингредиенты';
    const headings = preparedCatalogue ? prepColumns.map((key) => prepLabels[key]) : selectedIngredientColumns.map((key) => spec(key).label);
    const data = rows.map((item) => preparedCatalogue ? prepColumns.map((key) => key === 'name' ? item.name : key === 'output' ? output(item)
      : listCost(item) == null ? '—' : balanceMoney(listCost(item)!))
      : selectedIngredientColumns.map((key) => key === 'category' && !print ? categoryLabel(item) ?? '' : ingredientText(item, key)));
    try {
      if (print) await printTableReport(title, '', headings, data);
      else await shareCsv(title, [headings, ...data]);
    } catch (failure) { push({ message: apiError(failure), type: 'error', at: new Date().toISOString() }); }
  }
  function hideGuide() {
    setGuideHidden(true);
    void AsyncStorage.setItem(guideKey, 'hidden').catch(() => undefined);
  }
  if (!allowed) return <Text style={listStyles.notice} translate>Нет доступа к ингредиентам склада</Text>;
  const actions = (item: CatalogueItem) => {
    // PWA IngredientsTab: the eye shows the composition or the details, the pencil edits, the rest is in the row menu.
    const detail = preparedCatalogue ? 'composition' : 'usage';
    const open = () => setEditor(preparedCatalogue ? { type: 'preparation', id: item.id } : { type: 'item', item });
    const canProduce = production && item.isPrepared && item.preparationMode !== 'virtual' && canAction('warehouseProduce');
    const menu = [
      ...(!canEditItem ? [{ value: 'open', label: 'Открыть' }] : []),
      ...(preparedCatalogue && canCreate ? [{ value: 'copy', label: 'Копировать' }] : []),
      ...(canProduce ? [{ value: 'produce', label: 'Приготовить' }] : []),
      ...(manageIngredients ? [{ value: 'delete', label: 'Удалить', danger: true }] : []),
    ];
    return <View style={listStyles.actions}>
      <RowIconButton icon="eye" label={`${t(detail === 'composition' ? 'Состав' : 'Детали')}: ${item.name}`}
        active={details.get(item.id) === detail} onPress={() => toggle(item.id, detail)} />
      {canEditItem ? <RowIconButton label={`${t('Редактировать')}: ${item.name}`} onPress={open} /> : null}
      {menu.length ? <RowActionMenu label={`${t('Другие действия')}: ${item.name}`} title={item.name} actions={menu} onAction={(action) => {
        if (action === 'open') open();
        if (action === 'copy') setEditor({ type: 'preparation', id: item.id, copy: true });
        if (action === 'produce') setEditor({ type: 'produce', item });
        if (action === 'delete') { remove.reset(); setRemoving(item); }
      }} /> : null}
    </View>;
  };
  const detailOf = (item: Ingredient) => details.get(item.id) === 'composition'
    ? <PreparationComposition id={item.id} warehouseId={warehouse?.id} />
    : <CatalogueUsage id={item.id} prepared={preparedCatalogue} onOpen={(target) => setEditor({ type: 'usage', target })} />;
  return <View style={listStyles.flex}>
    <SheetScrollView contentContainerStyle={surfaceStyles.page} keyboardShouldPersistTaps="handled">
      <View style={surfaceStyles.surface} onLayout={onLayout}>
        <WorkspaceHeaderCount count={query.data ? catalogueRows.length : undefined} />
        {editor ? null : <WorkspaceHeaderActions>
          <View style={listStyles.headerActions}>
            {preparedCatalogue ? <ColumnSettingsButton columns={prepColumns} available={prepAvailable} resetColumns={prepAvailable}
              label={(key) => prepLabels[key]} onChange={(selected) => savePrepColumns(selected)} />
              : <ColumnSettingsButton columns={selectedIngredientColumns} available={ingredientOptions} resetColumns={ingredientDefaults}
                label={(key) => spec(key).label}
                onChange={(selected) => saveIngredientColumns(selected.join(',') === ingredientDefaults.join(',') ? [] : selected)} />}
            {preparedCatalogue && canSection('menu') && canAction('exportReports')
              ? <RecipeExportButton kind="preparations" ids={rows.map(({ id }) => id)} pending={!query.isSuccess} /> : null}
            {!preparedCatalogue && canAction('exportReports')
              ? <ToolIconButton icon="export" label="Экспорт CSV" disabled={!query.isSuccess} onPress={() => void report(false)} /> : null}
            {!preparedCatalogue && !packagingCatalogue && canCreate ? <IngredientImportButton /> : null}
            <ToolIconButton icon="adminPrinter" label="Печать" disabled={!query.isSuccess} onPress={() => void report(true)} />
            {manageIngredients ? <ToolTextButton label="Добавить категорию" onPress={() => setCreatingCategory(true)} /> : null}
            {canCreate ? <AddButton onPress={() => setEditor(preparedCatalogue ? { type: 'preparation' } : { type: 'item', item: null })} /> : null}
          </View>
        </WorkspaceHeaderActions>}
        <AnchoredSelectScope><View style={[surfaceStyles.toolbar, phone && surfaceStyles.toolbarPhone]}>
          <WorkspaceSearch label="Поиск позиции" value={search} onChange={setSearch} />
          {!preparedCatalogue ? <>
            <Select title="Категория" value={category} onChange={setCategory} searchable style={surfaceStyles.filter}
              options={[{ value: '', label: 'Категория' }, ...categoryOptions]} />
            <Select title="Единица измерения" value={unit} onChange={setUnit} style={surfaceStyles.filter}
              options={[{ value: '', label: 'Ед. измерения' }, ...UNIT_OPTIONS]} />
          </> : null}
          <AnchoredDropdown label="+ Фильтр" buttonStyle={listStyles.addFilter} fit width={240} height={200} popupStyle={listStyles.filterPopup}
            trigger={() => <Text style={listStyles.link}>{t('+ Фильтр')}{filter || (preparedCatalogue && category) ? ' •' : ''}</Text>}>
            {() => <AnchoredSelectScope>{preparedCatalogue
              ? <Select title="Категория" value={category} onChange={setCategory} style={surfaceStyles.filter}
                options={[{ value: '', label: 'Все категории' }, ...categories.map((name) => ({ value: balanceCategoryKey('legacy', name), label: name, translate: false }))]} />
              : <Select title="Остатки" value={filter} onChange={setFilter} style={surfaceStyles.filter}
                options={[{ value: '' as StockFilter, label: 'Все остатки' }, { value: 'low' as StockFilter, label: 'Ниже лимита' }, { value: 'empty' as StockFilter, label: 'Закончилось' }]} />}
            </AnchoredSelectScope>}
          </AnchoredDropdown>
        </View></AnchoredSelectScope>
        {showGuide ? <View style={listStyles.guide} accessibilityLabel={t('О полуфабрикатах')}>
          <Text style={listStyles.guideSymbol}>🥟</Text>
          <View style={listStyles.flex}>
            {canCreate ? <FastPressable accessibilityRole="button" onPress={() => setEditor({ type: 'preparation' })}>
              <Text style={listStyles.guideTitle} translate>Добавьте полуфабрикат</Text></FastPressable>
              : <Text style={listStyles.guideTitle} translate>Полуфабрикаты</Text>}
            <Text style={listStyles.secondary} translate>Объедините ингредиенты в заготовку и добавляйте её в состав блюд. Например, один раз укажите состав теста и используйте его в техкартах булочек и круассанов.</Text>
          </View>
          <FastPressable accessibilityRole="button" accessibilityLabel={t('Скрыть подсказку о полуфабрикатах')} onPress={hideGuide} hitSlop={8}>
            <Text style={listStyles.guideClose}>×</Text></FastPressable>
        </View> : null}
        {query.isPending ? <AdminLoadingSkeleton /> : query.isError ? <View style={listStyles.inset}>
          <ListLoadError error={query.error} onRetry={() => void query.refetch()} pending={query.isFetching} /></View> : <>
          {cards ? <View>
            {rows.map((item, index) => <View key={item.id} style={[listStyles.article, index > 0 && listStyles.articleNext]}>
              <View style={listStyles.articleHead}>
                <FastPressable accessibilityRole="button" accessibilityState={{ expanded: details.get(item.id) === 'usage' }}
                  onPress={() => toggle(item.id, 'usage')} style={listStyles.articleName}><Text style={listStyles.link}>{item.name}</Text></FastPressable>
                {preparedCatalogue && prepColumns.includes('cost')
                  ? <PreparationCost value={listCost(item)} known={item.knownRecipeTotalCost} style={listStyles.articleCost} /> : null}
              </View>
              {preparedCatalogue ? prepColumns.includes('output') ? <View style={listStyles.articleOutput}>
                <Text style={listStyles.muted} translate>Выход</Text><Text style={listStyles.muted}>{output(item)}</Text>
              </View> : null : ingredientDataColumns.length ? <View style={listStyles.articleValues}>
                {ingredientDataColumns.map((key) => <View key={key} style={listStyles.articleValue}>
                  <Text style={listStyles.cardLabel} translate>{spec(key).label}</Text>
                  <Text style={listStyles.articleText} translate={key === 'category' && !item.category}>{ingredientText(item, key)}</Text>
                </View>)}
              </View> : null}
              <View style={listStyles.articleActions}>{actions(item)}</View>
              {details.has(item.id) ? <View style={listStyles.articleDetail}>{detailOf(item)}</View> : null}
            </View>)}
            {showTotal ? <View style={[listStyles.article, listStyles.articleNext, listStyles.articleHead]}>
              <Text style={listStyles.strong} translate>{totalLabel}</Text>
              <Text style={listStyles.strong}>{balanceMoney(total)}</Text>
            </View> : null}
          </View> : <ScrollView horizontal showsHorizontalScrollIndicator>
            <View style={{ width: tableWidth }}>
              <View style={listStyles.headRow}>
                <FastPressable accessibilityRole="button" onPress={() => setSort(sort === 'desc' ? 'asc' : 'desc')}
                  style={{ width: nameWidth }}>
                  <Text style={listStyles.heading}>{t('Название')} {sort === 'desc' ? '↓' : '↑'}</Text></FastPressable>
                {preparedCatalogue ? prepColumns.slice(1).map((key) => <Text key={key} style={[listStyles.heading, listStyles.right, { width: prepWidths[key] }]} translate>{prepLabels[key]}</Text>)
                  : ingredientDataColumns.map((key) => <Text key={key} style={[listStyles.heading, { width: spec(key).width },
                    spec(key).numeric && listStyles.right]} translate>{spec(key).label}</Text>)}
              </View>
              {rows.map((item) => <React.Fragment key={item.id}>
                <View style={[listStyles.row, details.has(item.id) && listStyles.rowExpanded]}>
                  <FastPressable accessibilityRole="button" accessibilityState={{ expanded: details.get(item.id) === 'usage' }}
                    accessibilityHint={t(preparedCatalogue ? 'Где используется полуфабрикат'
                      : packagingCatalogue ? 'Остатки и использование упаковки' : 'Остатки и использование ингредиента')}
                    onPress={() => toggle(item.id, 'usage')} style={{ width: nameWidth }}>
                    <Text style={preparedCatalogue ? listStyles.link : listStyles.name} numberOfLines={2}>{item.name}</Text>
                  </FastPressable>
                  {preparedCatalogue ? prepColumns.slice(1).map((key) => <View key={key} style={{ width: prepWidths[key] }}>
                    {key === 'output' ? <Text style={[listStyles.cell, listStyles.right]}>{output(item)}</Text>
                      : <PreparationCost value={listCost(item)} known={item.knownRecipeTotalCost} style={[listStyles.cell, listStyles.right, listStyles.costCell]} />}
                  </View>) : ingredientDataColumns.map((key) => <View key={key} style={{ width: spec(key).width }}>
                    <Text style={[listStyles.cell, spec(key).numeric && listStyles.right]} numberOfLines={key === 'losses' ? undefined : 2}
                      translate={key === 'category' && !item.category}>{ingredientText(item, key)}</Text>
                  </View>)}
                  <View style={listStyles.flex}>{actions(item)}</View>
                </View>
                {details.has(item.id) ? <View style={listStyles.detail}>{detailOf(item)}</View> : null}
              </React.Fragment>)}
              {showTotal ? <View style={[listStyles.row, listStyles.totalRow]}>
                <Text style={[listStyles.strong, { width: nameWidth }]} translate>{totalLabel}</Text>
                {ingredientDataColumns.map((key) => <Text key={key} style={[listStyles.strong, listStyles.right, { width: spec(key).width }]}>
                  {key === 'total' ? balanceMoney(total) : ''}</Text>)}
              </View> : null}
            </View>
          </ScrollView>}
          {!rows.length ? <View style={listStyles.empty}>
            <Text style={listStyles.emptyTitle} translate>{filtered ? 'Ничего не найдено' : preparedCatalogue ? 'Здесь будут ваши полуфабрикаты'
              : packagingCatalogue ? 'Здесь будут ваши упаковки' : 'Здесь будут ваши ингредиенты'}</Text>
            <Text style={listStyles.emptyText} translate>{filtered ? 'Измените поиск или выбранные фильтры.'
              : preparedCatalogue ? 'Полуфабрикаты объединяют ингредиенты в заготовки для блюд.'
              : packagingCatalogue ? canCreate ? 'Нажмите «Добавить», чтобы создать первую упаковку: контейнер, пакет или коробку.'
                : 'Упаковки появятся здесь после добавления в каталог.'
              : canCreate ? 'Нажмите «Добавить», чтобы создать первый ингредиент.' : 'Ингредиенты появятся здесь после добавления в каталог.'}</Text>
          </View> : null}
          {unknown && showTotal ? <Text style={[listStyles.muted, listStyles.inset]} translate>Стоимость части остатков неизвестна. Итог неполный.</Text> : null}
        </>}
      </View>
    </SheetScrollView>
    {creatingCategory ? <NewIngredientCategory onClose={() => setCreatingCategory(false)} /> : null}
    {removing ? <MenuDialog title={packagingCatalogue ? 'Удалить упаковку?' : 'Удалить ингредиент?'} dismissible={!remove.isPending} onClose={() => setRemoving(null)} footer={<DialogButtons>
      <Button title="Отмена" variant="secondary" disabled={remove.isPending} onPress={() => setRemoving(null)} style={listStyles.flex} />
      <Button title="Удалить" variant="danger" loading={remove.isPending} style={listStyles.flex}
        onPress={() => remove.mutate(removing.id, { onSuccess: () => setRemoving(null) })} />
    </DialogButtons>}>
      <Text style={listStyles.secondary}>{t(packagingCatalogue ? 'Упаковка' : 'Ингредиент')} «{removing.name}» {t('исчезнет из справочника. Существующие техкарты и складская история сохранятся.')}</Text>
      {remove.error ? <Text accessibilityRole="alert" style={listStyles.error}>{apiError(remove.error)}</Text> : null}
    </MenuDialog> : null}
    {editor?.type === 'item' ? <CatalogueIngredientEditor item={editor.item} onClose={() => setEditor(null)}
      defaultKind={packagingCatalogue ? 'packaging' : undefined}
      onHistory={editor.item ? () => setHistory(editor.item) : undefined} /> : null}
    {editor?.type === 'preparation' ? <PreparationCardEditor id={editor.id} copy={editor.copy} warehouseId={warehouse?.id} onClose={() => setEditor(null)} /> : null}
    {editor?.type === 'produce' ? (warehouse ? <PreparationBatchSheet item={editor.item} warehouseId={warehouse.id} locations={locations.data?.locations ?? []}
      onClose={() => setEditor(null)} onBatch={(id) => setEditor({ type: 'batch', id })} />
      : <WarehouseWorkspace title="Производство" onClose={() => setEditor(null)} pending={locations.isPending} />) : null}
    {editor?.type === 'usage' ? <CatalogueUsageEditor target={editor.target} warehouseId={warehouse?.id} onClose={() => setEditor(null)} /> : null}
    {history ? <WarehouseMovementJournal title="История позиции" ingredientId={history.id} ingredientName={history.name}
      initialPeriod="custom" initialCustom={lastThirtyDays()}
      locations={locations.data?.locations ?? []} onClose={() => setHistory(null)} /> : null}
    {editor?.type === 'batch' ? <ProductionBatchPage id={editor.id} locations={locations.data?.locations ?? []} onClose={() => setEditor(null)} /> : null}
  </View>;
}

const listStyles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  headerActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: 4 },
  filterPopup: { padding: 12 },
  article: { paddingHorizontal: 12, paddingVertical: 14 },
  articleNext: { borderTopWidth: 1, borderColor: colors.border },
  articleHead: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
  articleName: { flexShrink: 1, minWidth: 0 },
  articleCost: { flexShrink: 0, fontSize: 14, color: colors.textPrimary },
  articleOutput: { marginTop: 4, flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  articleValues: { marginTop: 8, flexDirection: 'row', flexWrap: 'wrap', rowGap: 8 },
  articleValue: { width: '50%', paddingRight: 16 },
  articleText: { fontSize: 14, lineHeight: 20, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  articleActions: { marginTop: 8 },
  articleDetail: { marginTop: 12, marginHorizontal: -12, marginBottom: -14, paddingHorizontal: 12, paddingVertical: 16, backgroundColor: colors.background },
  addFilter: { minHeight: 36, paddingHorizontal: 8, justifyContent: 'center' },
  inset: { paddingHorizontal: 16, paddingBottom: 12 },
  headRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1, borderColor: colors.border },
  heading: { fontSize: 12, color: colors.textMuted, paddingRight: 8 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 52, paddingHorizontal: 16, paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  rowExpanded: { backgroundColor: colors.background },
  cardLabel: { fontSize: 11, lineHeight: 16, color: colors.textMuted },
  totalRow: { borderBottomWidth: 0 },
  name: { fontSize: 14, color: colors.textPrimary, paddingRight: 8 },
  cell: { fontSize: 14, color: colors.textSecondary, paddingRight: 8 },
  strong: { fontSize: 14, fontWeight: '600', color: colors.textPrimary, paddingRight: 8 },
  right: { textAlign: 'right' },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4 },
  costCell: { fontWeight: '600', color: colors.textPrimary },
  detail: { padding: 16, borderBottomWidth: 1, borderColor: colors.border, backgroundColor: colors.background },
  link: { fontSize: 14, color: colors.primary },
  secondary: { fontSize: 14, color: colors.textSecondary },
  muted: { fontSize: 12, color: colors.textMuted },
  error: { fontSize: 14, color: colors.danger },
  notice: { padding: spacing.lg, color: colors.textMuted },
  empty: { paddingVertical: 32, alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg },
  emptyTitle: { fontSize: 15, fontWeight: '500', color: colors.textPrimary, textAlign: 'center' },
  emptyText: { fontSize: 14, color: colors.textMuted, textAlign: 'center' },
  guide: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingLeft: 12, paddingRight: 14, paddingTop: 16, paddingBottom: 14,
    backgroundColor: colors.background, borderBottomWidth: 1, borderColor: colors.border },
  guideSymbol: { fontSize: 31, lineHeight: 38 },
  guideTitle: { fontSize: 16, fontWeight: '500', color: colors.textPrimary, marginBottom: 7 },
  guideClose: { fontSize: 22, color: colors.textMuted },
});
