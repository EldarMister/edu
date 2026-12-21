// Port of PWA warehouse/MenuStockCatalogue.tsx + IngredientsTab.tsx (catalogue mode) for «Ингредиенты» and «Полуфабрикаты».
import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import { ScrollView, View } from '@/components/themed';
import { Text, TextInput as PlainTextInput } from '@/components/typography';
import { Button } from '@/components/ui';
import { AnchoredSelectScope, Select } from '@/components/Select';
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
import { colors, fontSize, radius, spacing } from '@/theme';
import { useRecordCards } from './RecordCards';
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
import { PROCESSING_METHODS } from './menuRecipeDraft';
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

export function MenuStockCatalogue({ view = 'ingredients', initialCategory = '' }: { view?: 'ingredients' | 'preparations' | 'packaging'; initialCategory?: string }) {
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
  const [filterOpen, setFilterOpen] = useState(false);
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
  const [savedIngredientColumns, saveIngredientColumns] = useColumnPreference<IngredientColumn>(packagingCatalogue ? 'menu-packaging' : 'menu-ingredients', []);
  const selectedIngredientColumns = visibleColumns(savedIngredientColumns, ingredientDefaults, ingredientOptions);
  const ingredientDataColumns = selectedIngredientColumns.slice(1);
  const prepAvailable: PrepColumn[] = costs ? ['name', 'output', 'cost'] : ['name', 'output'];
  const [savedPrepColumns, savePrepColumns] = useColumnPreference<PrepColumn>('menu-preparations', []);
  const prepColumns = visibleColumns(savedPrepColumns, prepAvailable);
  const searchText = search.trim().toLocaleLowerCase();
  const catalogueRows = ((query.data ?? []) as CatalogueItem[]).filter((item) => preparedCatalogue ? item.isPrepared
    : packagingCatalogue ? item.kind === 'packaging'
      : !item.isPrepared && item.kind !== 'goods' && item.kind !== 'beverage' && item.kind !== 'packaging');
  const rows = catalogueRows.filter((item) => (!searchText || [item.name, item.category].some((value) => value?.toLocaleLowerCase().includes(searchText)))
    && (!category || item.category === category) && (!unit || item.displayUnit === unit)
    && (preparedCatalogue || !filter || (filter === 'empty' ? item.stock <= 0 : item.isLow && item.stock > 0)))
    .sort((a, b) => a.name.localeCompare(b.name, 'ru') * (sort === 'desc' ? -1 : 1));
  const categories = [...new Set([...(categoryQuery.data ?? []).map(({ name }) => name),
    ...catalogueRows.flatMap((item) => item.category ? [item.category] : [])])].sort((a, b) => a.localeCompare(b, 'ru'));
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
  // Phones: every entry is a block — the name on top, the columns under it as labelled values.
  const cards = useRecordCards();
  const tableWidth = preparedCatalogue ? prepColumns.reduce((sum, key) => sum + prepWidths[key], 200)
    : selectedIngredientColumns.reduce((sum, key) => sum + spec(key).width, manageIngredients ? 130 : 96);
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
      case 'category': return item.category || 'Без категории';
      case 'unit': return item.unit;
      case 'pieceWeight': return item.unitType !== 'count' ? '—' : [item.pieceWeightGrams != null && qty(item.pieceWeightGrams, 'г'),
        item.pieceVolumeMl != null && qty(item.pieceVolumeMl, 'мл')].filter(Boolean).join(' · ') || '—';
      case 'losses': return item.unitType === 'mass'
        ? PROCESSING_METHODS.map(({ value, label }) => `${label} ${item.processingLosses?.[value] ?? 0}%`).join(', ') : '—';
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
      : selectedIngredientColumns.map((key) => key === 'category' && !print ? item.category ?? '' : ingredientText(item, key)));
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
  const unitSelect = <View style={listStyles.filterBox}><Select title="Единица измерения" value={unit} onChange={setUnit}
    options={[{ value: '', label: 'Ед. измерения' }, ...UNIT_OPTIONS]} /></View>;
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
  return <View style={listStyles.flex}>
    <SheetScrollView contentContainerStyle={listStyles.content} keyboardShouldPersistTaps="handled">
      <View style={listStyles.card}>
        <View style={listStyles.header}>
          <View style={listStyles.toolbar}>
            <Text style={listStyles.count}>{query.data ? catalogueRows.length : ''}</Text>
            <View style={listStyles.flex} />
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
          <PlainTextInput style={listStyles.search} value={search} onChangeText={setSearch} placeholder={t('Быстрый поиск')}
            accessibilityLabel={t('Поиск позиции')} placeholderTextColor={colors.textLight} />
          <AnchoredSelectScope><View style={listStyles.filters}>
            {!preparedCatalogue ? <>
              <View style={listStyles.filterBox}><Select title="Категория" value={category} onChange={setCategory} searchable
                options={[{ value: '', label: 'Категория' }, ...categories.map((value) => ({ value, label: value, translate: false }))]} /></View>
              {unitSelect}
            </> : null}
            <FastPressable accessibilityRole="button" accessibilityState={{ expanded: filterOpen }} onPress={() => setFilterOpen(!filterOpen)} style={listStyles.addFilter}>
              <Text style={listStyles.link}>{t('+ Фильтр')}{filter || (preparedCatalogue && category) ? ' •' : ''}</Text>
            </FastPressable>
            {filterOpen ? <View style={listStyles.filterBox}>{preparedCatalogue
              ? <Select title="Категория" value={category} onChange={setCategory}
                options={[{ value: '', label: 'Все категории' }, ...categories.map((value) => ({ value, label: value, translate: false }))]} />
              : <Select title="Остатки" value={filter} onChange={setFilter}
                options={[{ value: '' as StockFilter, label: 'Все остатки' }, { value: 'low' as StockFilter, label: 'Ниже лимита' }, { value: 'empty' as StockFilter, label: 'Закончилось' }]} />}
            </View> : null}
          </View></AnchoredSelectScope>
        </View>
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
          <ScrollView horizontal={!cards} scrollEnabled={!cards} showsHorizontalScrollIndicator>
            <View style={cards ? undefined : { width: tableWidth }}>
              <View style={listStyles.headRow}>
                <FastPressable accessibilityRole="button" onPress={() => setSort(sort === 'desc' ? 'asc' : 'desc')}
                  style={{ width: preparedCatalogue ? prepWidths.name : spec('name').width }}>
                  <Text style={listStyles.heading}>{t('Название')} {sort === 'desc' ? '↓' : '↑'}</Text></FastPressable>
                {cards ? null : preparedCatalogue ? prepColumns.slice(1).map((key) => <Text key={key} style={[listStyles.heading, listStyles.right, { width: prepWidths[key] }]} translate>{prepLabels[key]}</Text>)
                  : ingredientDataColumns.map((key) => <Text key={key} style={[listStyles.heading, { width: spec(key).width },
                    spec(key).numeric && listStyles.right]} translate>{spec(key).label}</Text>)}
              </View>
              {rows.map((item) => <React.Fragment key={item.id}>
                <View style={[listStyles.row, cards && listStyles.recordCard, details.has(item.id) && listStyles.rowExpanded]}>
                  <FastPressable accessibilityRole="button" accessibilityState={{ expanded: details.get(item.id) === 'usage' }}
                    accessibilityHint={t(preparedCatalogue ? 'Где используется полуфабрикат'
                      : packagingCatalogue ? 'Остатки и использование упаковки' : 'Остатки и использование ингредиента')}
                    onPress={() => toggle(item.id, 'usage')} style={cards ? listStyles.cardName : { width: preparedCatalogue ? prepWidths.name : spec('name').width }}>
                    <Text style={preparedCatalogue ? listStyles.link : listStyles.name} numberOfLines={2}>{item.name}</Text>
                  </FastPressable>
                  {preparedCatalogue ? prepColumns.slice(1).map((key) => <View key={key} style={cards ? listStyles.cardCell : { width: prepWidths[key] }}>
                    {cards ? <Text style={listStyles.cardLabel} translate>{prepLabels[key]}</Text> : null}
                    {key === 'output' ? <Text style={[listStyles.cell, !cards && listStyles.right]}>{output(item)}</Text>
                      : <PreparationCost value={listCost(item)} known={item.knownRecipeTotalCost} style={[listStyles.cell, !cards && listStyles.right]} />}
                  </View>) : ingredientDataColumns.map((key) => <View key={key} style={cards ? listStyles.cardCell : { width: spec(key).width }}>
                    {cards ? <Text style={listStyles.cardLabel} translate>{spec(key).label}</Text> : null}
                    {key === 'losses' && item.unitType === 'mass' ? <View style={listStyles.losses}>
                      {PROCESSING_METHODS.map((method) => { const loss = item.processingLosses?.[method.value] ?? 0;
                        return <Text key={method.value} style={listStyles.loss} accessibilityLabel={`${method.label}: ${loss}%`}>{loss}%</Text>; })}
                    </View> : <Text style={[listStyles.cell, spec(key).numeric && !cards && listStyles.right]} numberOfLines={2}
                      translate={key === 'category' && !item.category}>{ingredientText(item, key)}</Text>}
                  </View>)}
                  <View style={cards ? listStyles.cardActions : listStyles.flex}>{actions(item)}</View>
                </View>
                {details.has(item.id) ? <View style={listStyles.detail}>
                  {details.get(item.id) === 'composition' ? <PreparationComposition id={item.id} warehouseId={warehouse?.id} />
                    : <CatalogueUsage id={item.id} prepared={preparedCatalogue} onOpen={(target) => setEditor({ type: 'usage', target })} />}
                </View> : null}
              </React.Fragment>)}
              {showTotal && cards ? <View style={[listStyles.row, listStyles.totalRow, listStyles.cardTotal]}>
                <Text style={listStyles.strong} translate>{totalLabel}</Text>
                <Text style={listStyles.strong}>{balanceMoney(total)}</Text>
              </View> : showTotal ? <View style={[listStyles.row, listStyles.totalRow]}>
                <Text style={[listStyles.strong, { width: spec('name').width }]} translate>{totalLabel}</Text>
                {ingredientDataColumns.map((key) => <Text key={key} style={[listStyles.strong, listStyles.right, { width: spec(key).width }]}>
                  {key === 'total' ? balanceMoney(total) : ''}</Text>)}
              </View> : null}
            </View>
          </ScrollView>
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
  content: { padding: spacing.lg, paddingBottom: spacing.xxl },
  card: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, borderRadius: 16, overflow: 'hidden' },
  header: { gap: 12, padding: 16, borderBottomWidth: 1, borderColor: colors.border },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  count: { fontSize: 14, color: colors.textMuted },
  search: { height: 40, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.white,
    paddingHorizontal: spacing.md, fontSize: fontSize.sm, color: colors.textPrimary },
  filters: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  filterBox: { width: 200 },
  addFilter: { minHeight: 36, paddingHorizontal: 8, justifyContent: 'center' },
  inset: { paddingHorizontal: 16, paddingBottom: 12 },
  headRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1, borderColor: colors.border },
  heading: { fontSize: 12, color: colors.textMuted, paddingRight: 8 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 52, paddingHorizontal: 16, paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  rowExpanded: { backgroundColor: colors.background },
  recordCard: { flexWrap: 'wrap', alignItems: 'flex-start', rowGap: 8, paddingVertical: 12 },
  cardName: { width: '100%' },
  cardCell: { width: '50%', alignItems: 'flex-start' },
  cardLabel: { fontSize: 11, lineHeight: 16, color: colors.textMuted },
  cardActions: { width: '100%' },
  cardTotal: { justifyContent: 'space-between' },
  totalRow: { borderBottomWidth: 0 },
  name: { fontSize: 14, color: colors.textPrimary, paddingRight: 8 },
  cell: { fontSize: 14, color: colors.textSecondary, paddingRight: 8 },
  strong: { fontSize: 14, fontWeight: '600', color: colors.textPrimary, paddingRight: 8 },
  right: { textAlign: 'right' },
  losses: { flexDirection: 'row', justifyContent: 'space-between', paddingRight: 8 },
  loss: { fontSize: 12, color: colors.textSecondary },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4 },
  textAction: { minHeight: 32, paddingHorizontal: 6, justifyContent: 'center' },
  detail: { padding: 16, borderBottomWidth: 1, borderColor: colors.border, backgroundColor: colors.background },
  link: { fontSize: 14, color: colors.primary },
  secondary: { fontSize: 14, color: colors.textSecondary },
  muted: { fontSize: 12, color: colors.textMuted },
  error: { fontSize: 14, color: colors.danger },
  notice: { padding: spacing.lg, color: colors.textMuted },
  empty: { paddingVertical: 32, alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg },
  emptyTitle: { fontSize: 15, fontWeight: '500', color: colors.textPrimary, textAlign: 'center' },
  emptyText: { fontSize: 14, color: colors.textMuted, textAlign: 'center' },
  guide: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md, margin: 16, padding: spacing.lg, borderRadius: radius.md,
    borderWidth: 1, borderColor: colors.primarySoft, backgroundColor: colors.primaryFaint },
  guideSymbol: { fontSize: 28 },
  guideTitle: { fontSize: 16, fontWeight: '600', color: colors.primary, marginBottom: 4 },
  guideClose: { fontSize: 22, color: colors.textMuted },
});
