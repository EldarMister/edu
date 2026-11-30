// Port of PWA warehouse/MenuStockCatalogue.tsx + IngredientsTab.tsx (catalogue mode) for «Ингредиенты» and «Полуфабрикаты».
import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { ScrollView, View } from '@/components/themed';
import { Alert, Text, TextInput as PlainTextInput } from '@/components/typography';
import { Button, Field, Toggle } from '@/components/ui';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { usePermissions } from '@/hooks/usePermissions';
import { useColumnPreference } from '@/hooks/useColumnPreference';
import { useAuth } from '@/store/auth';
import { useNotifications } from '@/store/notifications';
import { useCatalogueIngredientMutations, type CatalogueIngredient } from '@/services/api/menuCatalogue';
import {
  qty, useIngredientMutations, useIngredients, useWarehouseLocations, useWarehousePolicy,
  type Ingredient, type PreparationProcessingMethod, type WarehouseLocation,
} from '@/services/api/warehouse';
import { useIngredientCategories } from '@/services/api/menuWorkspace';
import { ALL_UNITS, UNIT_OPTIONS, unitLabel, type UnitCode } from '@/services/api/warehouseUnits';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { balanceMoney, balanceQuantity, balanceValue } from '@/utils/warehouseBalance';
import { colors, fontSize, radius, spacing } from '@/theme';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { WarehouseWorkspace } from './WarehouseWorkspace';
import { AdminLoadingSkeleton } from './AdminLoadingSkeleton';
import { CatalogueUsage, PreparationComposition, PreparationCost } from './MenuCatalogueDetails';
import { MenuEntryEditor } from './MenuEntryEditor';
import { NewIngredientCategory } from './MenuCategoriesWorkspace';
import { IngredientImportButton, RecipeExportButton } from './MenuListTools';
import { PreparationCardEditor } from './WarehousePreparationTab';
import { PreparationBatchSheet } from './PreparationBatchEditor';
import { ProductionBatchPage } from './WarehouseProductionTab';
import { PROCESSING_METHODS } from './menuRecipeDraft';
import { shareCsv } from './print';
import {
  AddButton, ColumnSettingsSheet, DialogButtons, ListLoadError, MenuDialog, printTableReport, RowActionMenu, RowIconButton,
  ToolIconButton, ToolTextButton, visibleColumns,
} from './MenuWorkspaceUi';

export function rawCatalogueItems(items: CatalogueIngredient[]) {
  return items.filter(item => !item.isPrepared && item.kind !== 'preparation' && item.kind !== 'prepared_dish' && item.kind !== 'goods' && item.kind !== 'beverage');
}

const ingredientColumns = {
  name: { label: 'Название', width: 180 },
  category: { label: 'Категория', width: 130 },
  unit: { label: 'Ед. измерения', width: 110 },
  pieceWeight: { label: 'Вес штуки', width: 120, numeric: true, optional: true },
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
type Editor = { type: 'item'; item: Ingredient | null } | { type: 'preparation'; id?: string } | { type: 'produce'; item: Ingredient }
  | { type: 'entry'; id: string; kind: 'goods' | 'recipe'; variantId?: string }
  | { type: 'batch'; id: string } | null;
type CatalogueItem = Ingredient & { pieceWeightGrams?: number | null; knownRecipeTotalCost?: number | null; stockValue?: number | null };

function unitConversionFactor(from: UnitCode, to: UnitCode) {
  const source = ALL_UNITS.find(({ code }) => code === from), target = ALL_UNITS.find(({ code }) => code === to);
  return source && target && source.type === target.type ? source.factor / target.factor : null;
}

export function MenuStockCatalogue({ view = 'ingredients', initialCategory = '' }: { view?: 'ingredients' | 'preparations'; initialCategory?: string }) {
  const t = useT();
  const { canSection, canEditSection, canAction } = usePermissions();
  const push = useNotifications((state) => state.push);
  const userId = useAuth((state) => state.user?.id);
  const allowed = canSection('warehouse');
  const preparedCatalogue = view === 'preparations';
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
  const [columnsOpen, setColumnsOpen] = useState(false);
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
  const [savedIngredientColumns, saveIngredientColumns] = useColumnPreference<IngredientColumn>('menu-ingredients', []);
  const selectedIngredientColumns = visibleColumns(savedIngredientColumns, ingredientDefaults, ingredientOptions);
  const ingredientDataColumns = selectedIngredientColumns.slice(1);
  const prepAvailable: PrepColumn[] = costs ? ['name', 'output', 'cost'] : ['name', 'output'];
  const [savedPrepColumns, savePrepColumns] = useColumnPreference<PrepColumn>('menu-preparations', []);
  const prepColumns = visibleColumns(savedPrepColumns, prepAvailable);
  const searchText = search.trim().toLocaleLowerCase();
  const catalogueRows = ((query.data ?? []) as CatalogueItem[]).filter((item) => preparedCatalogue ? item.isPrepared
    : !item.isPrepared && item.kind !== 'goods' && item.kind !== 'beverage');
  const rows = catalogueRows.filter((item) => (!searchText || [item.name, item.category].some((value) => value?.toLocaleLowerCase().includes(searchText)))
    && (!category || item.category === category) && (!unit || item.displayUnit === unit)
    && (preparedCatalogue || !filter || (filter === 'empty' ? item.stock <= 0 : item.isLow && item.stock > 0)))
    .sort((a, b) => a.name.localeCompare(b.name, 'ru') * (sort === 'desc' ? -1 : 1));
  const categories = [...new Set([...(categoryQuery.data ?? []).map(({ name }) => name),
    ...catalogueRows.flatMap((item) => item.category ? [item.category] : [])])].sort((a, b) => a.localeCompare(b, 'ru'));
  const virtual = (item: Ingredient) => !!item.isPrepared && item.preparationMode === 'virtual';
  const unitCost = (item: Ingredient) => virtual(item) ? item.recipeUnitCost ?? null : item.avgCost;
  const listCost = (item: Ingredient) => preparedCatalogue ? item.recipeTotalCost ?? null : unitCost(item);
  const stock = (item: Ingredient) => virtual(item) ? 'По рецепту' : balanceQuantity(item.stock, item.unit, item.unitType);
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
      case 'pieceWeight': return item.unitType === 'count' && item.pieceWeightGrams != null ? qty(item.pieceWeightGrams, 'г') : '—';
      case 'losses': return item.unitType === 'mass'
        ? PROCESSING_METHODS.map(({ value, label }) => `${label} ${item.processingLosses?.[value] ?? 0}%`).join(', ') : '—';
      case 'stock': return stock(item);
      case 'cost': { const value = listCost(item); return value == null ? '—' : balanceMoney(value); }
      case 'total': { const value = itemValue(item); return value == null ? '—' : balanceMoney(value); }
    }
  }
  async function report(print: boolean) {
    const title = preparedCatalogue ? 'Полуфабрикаты' : 'Ингредиенты';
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
  const actions = (item: CatalogueItem) => <View style={listStyles.actions}>
    {preparedCatalogue ? <FastPressable accessibilityRole="button" accessibilityLabel={`${t('Состав')}: ${item.name}`}
      accessibilityState={{ expanded: details.get(item.id) === 'composition' }} onPress={() => toggle(item.id, 'composition')} style={listStyles.textAction}>
      <Text style={listStyles.link} translate>Состав</Text></FastPressable>
      : <RowIconButton icon="eye" label={`${t('Детали')}: ${item.name}`} active={details.get(item.id) === 'usage'} onPress={() => toggle(item.id, 'usage')} />}
    {canEditItem ? <RowIconButton label={`${t('Редактировать')}: ${item.name}`}
      onPress={() => setEditor(preparedCatalogue ? { type: 'preparation', id: item.id } : { type: 'item', item })} />
      : <FastPressable accessibilityRole="button" style={listStyles.textAction}
        onPress={() => setEditor(preparedCatalogue ? { type: 'preparation', id: item.id } : { type: 'item', item })}>
        <Text style={listStyles.link} translate>Открыть</Text></FastPressable>}
    {manageIngredients ? <RowActionMenu label={`${t('Другие действия')}: ${item.name}`} title={item.name} actions={[{ value: 'delete', label: 'Удалить' }]}
      onAction={() => { remove.reset(); setRemoving(item); }} /> : null}
    {production && item.isPrepared && item.preparationMode !== 'virtual' && canAction('warehouseProduce')
      ? <FastPressable accessibilityRole="button" style={listStyles.textAction} onPress={() => setEditor({ type: 'produce', item })}>
        <Text style={listStyles.link} translate>Приготовить</Text></FastPressable> : null}
  </View>;
  return <View style={listStyles.flex}>
    <SheetScrollView contentContainerStyle={listStyles.content} keyboardShouldPersistTaps="handled">
      <View style={listStyles.card}>
        <View style={listStyles.header}>
          <View style={listStyles.toolbar}>
            <Text style={listStyles.count}>{query.data ? catalogueRows.length : ''}</Text>
            <View style={listStyles.flex} />
            <ToolIconButton icon="columns" label="Столбцы" active={columnsOpen} onPress={() => setColumnsOpen(true)} />
            {preparedCatalogue && canSection('menu') && canAction('exportReports')
              ? <RecipeExportButton kind="preparations" ids={rows.map(({ id }) => id)} pending={!query.isSuccess} /> : null}
            {!preparedCatalogue && canAction('exportReports')
              ? <ToolIconButton icon="export" label="Экспорт CSV" disabled={!query.isSuccess} onPress={() => void report(false)} /> : null}
            {!preparedCatalogue && canCreate ? <IngredientImportButton /> : null}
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
          <ScrollView horizontal showsHorizontalScrollIndicator>
            <View style={{ width: tableWidth }}>
              <View style={listStyles.headRow}>
                <FastPressable accessibilityRole="button" onPress={() => setSort(sort === 'desc' ? 'asc' : 'desc')}
                  style={{ width: preparedCatalogue ? prepWidths.name : spec('name').width }}>
                  <Text style={listStyles.heading}>{t('Название')} {sort === 'desc' ? '↓' : '↑'}</Text></FastPressable>
                {preparedCatalogue ? prepColumns.slice(1).map((key) => <Text key={key} style={[listStyles.heading, listStyles.right, { width: prepWidths[key] }]} translate>{prepLabels[key]}</Text>)
                  : ingredientDataColumns.map((key) => <Text key={key} style={[listStyles.heading, { width: spec(key).width },
                    spec(key).numeric && listStyles.right]} translate>{spec(key).label}</Text>)}
              </View>
              {rows.map((item) => <React.Fragment key={item.id}>
                <View style={[listStyles.row, details.has(item.id) && listStyles.rowExpanded]}>
                  <FastPressable accessibilityRole="button" accessibilityState={{ expanded: details.get(item.id) === 'usage' }}
                    accessibilityHint={t(preparedCatalogue ? 'Где используется полуфабрикат' : 'Остатки и использование ингредиента')}
                    onPress={() => toggle(item.id, 'usage')} style={{ width: preparedCatalogue ? prepWidths.name : spec('name').width }}>
                    <Text style={preparedCatalogue ? listStyles.link : listStyles.name} numberOfLines={2}>{item.name}</Text>
                  </FastPressable>
                  {preparedCatalogue ? prepColumns.slice(1).map((key) => <View key={key} style={{ width: prepWidths[key] }}>
                    {key === 'output' ? <Text style={[listStyles.cell, listStyles.right]}>{output(item)}</Text>
                      : <PreparationCost value={listCost(item)} known={item.knownRecipeTotalCost} style={[listStyles.cell, listStyles.right]} />}
                  </View>) : ingredientDataColumns.map((key) => <View key={key} style={{ width: spec(key).width }}>
                    {key === 'losses' && item.unitType === 'mass' ? <View style={listStyles.losses}>
                      {PROCESSING_METHODS.map((method) => { const loss = item.processingLosses?.[method.value] ?? 0;
                        return <Text key={method.value} style={listStyles.loss} accessibilityLabel={`${method.label}: ${loss}%`}>{loss}%</Text>; })}
                    </View> : <Text style={[listStyles.cell, spec(key).numeric && listStyles.right]} numberOfLines={2}
                      translate={key === 'category' && !item.category}>{ingredientText(item, key)}</Text>}
                  </View>)}
                  <View style={listStyles.flex}>{actions(item)}</View>
                </View>
                {details.has(item.id) ? <View style={listStyles.detail}>
                  {details.get(item.id) === 'composition' ? <PreparationComposition id={item.id} />
                    : <CatalogueUsage id={item.id} prepared={preparedCatalogue} onOpen={(target) => setEditor(target.kind === 'preparation'
                      ? { type: 'preparation', id: target.id } : { type: 'entry', id: target.id, kind: target.kind === 'goods' ? 'goods' : 'recipe', variantId: target.variantId ?? undefined })} />}
                </View> : null}
              </React.Fragment>)}
              {showTotal ? <View style={[listStyles.row, listStyles.totalRow]}>
                <Text style={[listStyles.strong, { width: spec('name').width }]} translate>{totalLabel}</Text>
                {ingredientDataColumns.map((key) => <Text key={key} style={[listStyles.strong, listStyles.right, { width: spec(key).width }]}>
                  {key === 'total' ? balanceMoney(total) : ''}</Text>)}
              </View> : null}
            </View>
          </ScrollView>
          {!rows.length ? <View style={listStyles.empty}>
            <Text style={listStyles.emptyTitle} translate>{filtered ? 'Ничего не найдено' : preparedCatalogue ? 'Здесь будут ваши полуфабрикаты' : 'Здесь будут ваши ингредиенты'}</Text>
            <Text style={listStyles.emptyText} translate>{filtered ? 'Измените поиск или выбранные фильтры.'
              : preparedCatalogue ? 'Полуфабрикаты объединяют ингредиенты в заготовки для блюд.'
              : canCreate ? 'Нажмите «Добавить», чтобы создать первый ингредиент.' : 'Ингредиенты появятся здесь после добавления в каталог.'}</Text>
          </View> : null}
          {unknown && showTotal ? <Text style={[listStyles.muted, listStyles.inset]} translate>Стоимость части остатков неизвестна. Итог неполный.</Text> : null}
        </>}
      </View>
    </SheetScrollView>
    {columnsOpen && preparedCatalogue ? <ColumnSettingsSheet columns={prepColumns} available={prepAvailable} resetColumns={prepAvailable}
      label={(key) => prepLabels[key]} onClose={() => setColumnsOpen(false)} onChange={(selected) => savePrepColumns(selected)} /> : null}
    {columnsOpen && !preparedCatalogue ? <ColumnSettingsSheet columns={selectedIngredientColumns} available={ingredientOptions} resetColumns={ingredientDefaults}
      label={(key) => spec(key).label} onClose={() => setColumnsOpen(false)}
      onChange={(selected) => saveIngredientColumns(selected.join(',') === ingredientDefaults.join(',') ? [] : selected)} /> : null}
    {creatingCategory ? <NewIngredientCategory onClose={() => setCreatingCategory(false)} /> : null}
    {removing ? <MenuDialog title="Удалить ингредиент?" dismissible={!remove.isPending} onClose={() => setRemoving(null)} footer={<DialogButtons>
      <Button title="Отмена" variant="secondary" disabled={remove.isPending} onPress={() => setRemoving(null)} style={listStyles.flex} />
      <Button title="Удалить" variant="danger" loading={remove.isPending} style={listStyles.flex}
        onPress={() => remove.mutate(removing.id, { onSuccess: () => setRemoving(null) })} />
    </DialogButtons>}>
      <Text style={listStyles.secondary}>{t('Ингредиент')} «{removing.name}» {t('исчезнет из справочника. Существующие техкарты и складская история сохранятся.')}</Text>
      {remove.error ? <Text accessibilityRole="alert" style={listStyles.error}>{apiError(remove.error)}</Text> : null}
    </MenuDialog> : null}
    {editor?.type === 'item' ? <CatalogueIngredientEditor item={editor.item as CatalogueIngredient | null} onClose={() => setEditor(null)} /> : null}
    {editor?.type === 'preparation' ? <PreparationCardEditor id={editor.id} warehouseId={warehouse?.id} onClose={() => setEditor(null)} /> : null}
    {editor?.type === 'produce' ? (warehouse ? <PreparationBatchSheet item={editor.item} warehouseId={warehouse.id} locations={locations.data?.locations ?? []}
      onClose={() => setEditor(null)} onBatch={(id) => setEditor({ type: 'batch', id })} />
      : <WarehouseWorkspace title="Производство" onClose={() => setEditor(null)} pending={locations.isPending} />) : null}
    {editor?.type === 'entry' ? <MenuEntryEditor id={editor.id} kind={editor.kind} initialVariantId={editor.variantId} onClose={() => setEditor(null)} /> : null}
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

const lossFields: [PreparationProcessingMethod, string][] = [
  ['cleaning', 'Потери при очистке, %'], ['boiling', 'Потери при варке, %'],
  ['frying', 'Потери при жарке, %'], ['stewing', 'Потери при тушении, %'], ['baking', 'Потери при запекании, %'],
];
const amount = (value: string) => Number(value.trim().replace(',', '.'));

export function CatalogueIngredientEditor({ item, warehouse, onClose, onSaved }: {
  item: CatalogueIngredient | null;
  warehouse?: WarehouseLocation;
  onClose: () => void;
  onSaved?: (item: CatalogueIngredient) => void;
}) {
  const { canAction } = usePermissions();
  const editable = canAction(item ? 'warehouseSettings' : 'warehouseReceive');
  const { save } = useCatalogueIngredientMutations();
  const [name, setName] = useState(item?.name ?? '');
  const [unit, setUnit] = useState<UnitCode>(item?.displayUnit ?? 'kg');
  const [category, setCategory] = useState(item?.category ?? '');
  const [threshold, setThreshold] = useState(String(item?.lowStockThreshold ?? 0));
  const [active, setActive] = useState(item?.isActive ?? true);
  const [advanced, setAdvanced] = useState(false);
  const [losses, setLosses] = useState(() => Object.fromEntries(lossFields.map(([key]) =>
    [key, item?.processingLosses?.[key]?.toString() ?? ''])));
  const showOpening = !item && !onSaved && editable && canAction('warehouseApprove') && canAction('warehouseCosts');
  const locations = useWarehouseLocations(showOpening);
  const warehouses = locations.data?.locations ?? [];
  const [warehouseId, setWarehouseId] = useState('');
  const openingWarehouse = warehouseId || warehouse?.id || (warehouses.find((item) => item.isDefault) ?? warehouses[0])?.id || '';
  const [openingQuantity, setOpeningQuantity] = useState('');
  const [openingPrice, setOpeningPrice] = useState('');
  const [requestKey] = useState(randomUUID);
  const [error, setError] = useState('');
  const signature = JSON.stringify([name, unit, category, threshold, active, losses, warehouseId, openingQuantity, openingPrice]);
  const baseline = React.useRef(signature);
  const close = () => {
    if (save.isPending) return;
    if (!editable || baseline.current === signature) onClose();
    else Alert.alert('Есть несохранённые изменения', 'Выйти без сохранения?', [{ text: 'Продолжить', style: 'cancel' }, { text: 'Выйти', style: 'destructive', onPress: onClose }]);
  };
  async function submit() {
    if (!editable || save.isPending) return;
    const minimum = amount(threshold);
    if (!name.trim() || threshold.trim() === '' || !Number.isFinite(minimum) || minimum < 0) { setError('Укажите название и минимальный остаток не меньше нуля'); return; }
    const processingLosses = Object.fromEntries(lossFields.filter(([key]) => losses[key].trim())
      .map(([key]) => [key, amount(losses[key])]));
    if (Object.values(processingLosses).some(value => !Number.isFinite(value) || value < 0 || value >= 100)) {
      setError('Укажите потери при обработке от 0 до 99,99%.'); return;
    }
    const hasOpening = showOpening && (openingQuantity.trim() !== '' || openingPrice.trim() !== '');
    const quantity = amount(openingQuantity);
    const unitPrice = amount(openingPrice);
    if (hasOpening && (!openingWarehouse || !Number.isFinite(quantity) || quantity < 0.001
      || !openingPrice.trim() || !Number.isFinite(unitPrice) || unitPrice < 0)) {
      setError('Для начальной поставки укажите количество, цену за единицу и склад.'); return;
    }
    setError('');
    try {
      const saved = await save.mutateAsync({ id: item?.id, name: name.trim(), unit, category: category.trim() || null,
        lowStockThreshold: minimum, processingLosses, ...(item ? { isActive: active, warehouseId: warehouse?.id } : {}),
        ...(hasOpening ? { initialSupply: { quantity, unitPrice, warehouseId: openingWarehouse, requestKey } } : {}),
      });
      onClose();
      onSaved?.(saved);
    }
    catch (cause) { setError(apiError(cause)); }
  }
  return <WarehouseWorkspace title={item ? 'Карточка ингредиента' : 'Новый ингредиент'} onClose={close} footer={editable ? <Button title="Сохранить" loading={save.isPending} onPress={() => void submit()} /> : undefined}>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled"><View pointerEvents={editable && !save.isPending ? 'auto' : 'none'} style={styles.stack}>
      {warehouse && <Text style={styles.notice}>{warehouse.name}</Text>}
      <Field label="Название" value={name} onChangeText={setName} maxLength={120} editable={editable} />
      <Field label="Категория" value={category} onChangeText={setCategory} maxLength={120} editable={editable} />
      <Text style={styles.heading} translate>Единица измерения</Text>
      {item ? <Text style={styles.text}>{unitLabel(unit)}</Text>
        : <Select title="Единица измерения" disabled={!editable || save.isPending} value={unit} onChange={setUnit} options={UNIT_OPTIONS} />}
      <FastPressable accessibilityRole="button" accessibilityState={{ expanded: advanced }}
        onPress={() => setAdvanced(!advanced)}><Text style={styles.link} translate>Дополнительно</Text></FastPressable>
      {advanced && <View style={styles.stack}>
        {lossFields.map(([key, label]) => <Field key={key} label={label} value={losses[key]} keyboardType="decimal-pad"
          onChangeText={value => setLosses(current => ({ ...current, [key]: value }))} editable={editable} />)}
        <Field label="Минимальный остаток" value={threshold} onChangeText={setThreshold} keyboardType="decimal-pad" editable={editable} />
        {item && <View style={styles.toolbar}><Text style={styles.text} translate>Активен</Text><Toggle checked={active} onChange={setActive} /></View>}
      </View>}
      {showOpening && <View style={styles.stack}>
        <Text style={styles.heading} translate>Складской учёт</Text>
        <Text style={styles.text} translate>Если ингредиент уже есть в наличии, укажите количество, цену и склад. При сохранении будет проведена поставка.</Text>
        <Field label={`Количество в наличии, ${unitLabel(unit)}`} value={openingQuantity} onChangeText={setOpeningQuantity} keyboardType="decimal-pad" />
        <Field label={`Цена за ${unitLabel(unit)}, с`} value={openingPrice} onChangeText={setOpeningPrice} keyboardType="decimal-pad" />
        <Select title="Склад начальной поставки" value={openingWarehouse} onChange={setWarehouseId} disabled={!warehouses.length}
          options={warehouses.map(location => ({ value: location.id, label: location.name, translate: false }))} />
        {locations.isError && <CatalogueError error={locations.error} retry={() => void locations.refetch()} />}
      </View>}
    </View>{error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}</ScrollView>
  </WarehouseWorkspace>;
}


function CatalogueError({ error, retry }: { error: unknown; retry: () => void }) {
  return <View style={styles.stack}><Text accessibilityRole="alert" style={styles.error}>{apiError(error)}</Text><Button title="Повторить" variant="secondary" onPress={retry} /></View>;
}
const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md }, stack: { gap: spacing.md }, flex: { flex: 1 },
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  table: { minWidth: 620, borderWidth: 1, borderColor: colors.border, borderRadius: 10, overflow: 'hidden', backgroundColor: colors.card },
  row: { flexDirection: 'row', alignItems: 'center', padding: spacing.md, minHeight: 52, borderBottomWidth: 1, borderBottomColor: colors.border },
  heading: { color: colors.textMuted, fontSize: 13, fontWeight: '500' }, text: { color: colors.textPrimary, fontSize: 14 },
  name: { width: 245, paddingRight: 16 }, category: { width: 150 }, unit: { width: 56 }, cost: { width: 130, textAlign: 'right' },
  categoryRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border },
  link: { color: colors.primary }, muted: { color: colors.textMuted, fontSize: 12 }, notice: { padding: spacing.lg, color: colors.textMuted }, error: { color: colors.danger, fontSize: 14 },
});
