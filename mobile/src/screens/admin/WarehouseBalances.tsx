import React, { useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { ActivityIndicator, ScrollView, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { Button } from '@/components/ui';
import { useColumnPreference } from '@/hooks/useColumnPreference';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useIngredientSupplies, useWarehousePolicy, type Ingredient, type WarehouseLocation } from '@/services/api/warehouse';
import { useBalances, type BalanceRow } from '@/services/api/warehousePurchasing';
import { usePublicSettings } from '@/services/api/settings';
import { UNIT_OPTIONS, type UnitCode } from '@/services/api/warehouseUnits';
import { colors, radius, spacing, useThemeColors } from '@/theme';
import { balanceMoney, balanceQuantity, stockQuantity } from '@/utils/warehouseBalance';
import {
  balanceCategoryFilterOptions, balanceColumnChoice, balanceColumnSpec, balanceKindLabel, ingredientCategoryOptions,
  unpackBalanceCategoryKeys, type BalanceColumn,
} from '@/utils/warehouseBalanceColumns';
import { warehouseTimeDisplay } from '@/utils/warehouseTiming';
import { PurchaseEditor } from './WarehousePurchaseEditor';
import { CatalogueIngredientEditor } from './MenuStockCatalogue';
import { WarehouseMovementJournal } from './WarehouseMovementJournal';
import { WarehouseWorkbook } from './WarehouseWorkbook';
import { ChoiceFilter, MultiChoiceFilter } from './FilterDropdown';
import { surfaceStyles, useTableRoom } from './reportSurface';
import { RowActionButton, RowActions, RowActionsMenu } from './RowActions';
import { WarehouseColumnButton } from './WarehouseFilters';
import { ProductionBatchPage } from './WarehouseProductionTab';
import { WorkspaceHeaderActions, WorkspaceHeaderCount } from './WorkspaceHeader';
import { WorkspaceSearch } from './WorkspaceSearch';
import { PreparationBatchSheet } from './PreparationBatchEditor';

const PAGE_SIZE = 50;
const NAME_WIDTH = 210;
const KINDS = [
  { value: 'ingredient', label: 'Ингредиент' },
  { value: 'goods', label: 'Товар' }, { value: 'preparation', label: 'Полуфабрикат' },
  { value: 'prepared_dish', label: 'Готовое блюдо' },
];
const STOCK = [{ value: 'low', label: 'Ниже лимита' }, { value: 'empty', label: 'Закончилось' }];
const SUPPLY_COLUMNS = ['Дата поставки', 'Склад', 'Поставщик', 'Количество', 'Цена за единицу', 'Сумма'] as const;

export function WarehouseBalances({ warehouseId, locations, onResetWarehouse }: {
  warehouseId?: string; locations: WarehouseLocation[]; onResetWarehouse: () => void;
}) {
  const t = useT();
  const { canAction } = usePermissions();
  const palette = useThemeColors();
  const screenWidth = useWindowDimensions().width;
  const wide = screenWidth >= 768;
  const phone = screenWidth < 640;
  const [search, setSearch] = useState('');
  // PWA balances: one or several warehouses; a single choice keeps the per-warehouse average cost.
  const [selectedWarehouses, setSelectedWarehouses] = useState<string[]>(warehouseId ? [warehouseId] : []);
  const [kinds, setKinds] = useState<string[]>([]);
  // PWA balance category filter: JSON keys ["id"|"text"|"legacy", value].
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [stockFilter, setStockFilter] = useState('');
  const [unit, setUnit] = useState<UnitCode | ''>('');
  const [ascending, setAscending] = useState(true);
  const [page, setPage] = useState(1);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [history, setHistory] = useState<Ingredient | null>(null);
  const [editing, setEditing] = useState<Ingredient | null>(null);
  const [purchase, setPurchase] = useState<string | null>(null);
  const [producing, setProducing] = useState<Ingredient | null>(null);
  const [batch, setBatch] = useState<string | null>(null);
  const policy = useWarehousePolicy();
  const canProduce = canAction('warehouseProduce') && !!(policy.data?.warehouseProductionEnabled || policy.data?.productionInUse);
  const costs = canAction('warehouseCosts');
  const vat = usePublicSettings().data?.vatEnabled === true;
  const [savedColumns, setSavedColumns] = useColumnPreference<string>('warehouse-balances', []);
  // The RN preference keeps the data columns without «name»; the PWA logic works on the full list.
  const choice = balanceColumnChoice(savedColumns.length ? ['name', ...savedColumns] : [], costs, vat);
  const spec = (key: BalanceColumn) => balanceColumnSpec(key, vat);
  const visibleColumns = choice.columns.slice(1).map((value) => ({ value, ...spec(value) }));
  const canExport = costs && canAction('exportReports');
  const canSeeHistory = costs && canAction('warehouseReports');
  const scopeIds = locations.filter(({ id }) => selectedWarehouses.includes(id)).map(({ id }) => id).sort();
  const scopeWarehouseId = scopeIds.length === 1 ? scopeIds[0] : undefined;
  const warehouse = locations.find((item) => item.id === scopeWarehouseId);
  const warehouseName = locations.filter(({ id }) => scopeIds.includes(id)).map(({ name }) => name).join(', ');
  const searchText = search.trim().toLocaleLowerCase();
  const filtered = !!(searchText || kinds.length || selectedCategories.length || stockFilter || unit || scopeIds.length);
  const changeFilter = <T,>(setter: (value: T) => void) => (value: T) => {
    setter(value);
    setPage(1);
    setExpandedId(null);
  };

  const params = new URLSearchParams({
    columns: ['name', ...visibleColumns.map(({ value }) => value)].join(','),
    sort: ascending ? 'asc' : 'desc',
  });
  if (scopeWarehouseId) params.set('warehouseId', scopeWarehouseId);
  else if (scopeIds.length) params.set('warehouseIds', scopeIds.join(','));
  if (searchText) params.set('search', search.trim());
  if (unit) params.set('unit', unit);
  if (stockFilter) params.set('stockFilter', stockFilter);
  kinds.forEach((kind) => params.append('kinds', kind));
  const chosenCategories = unpackBalanceCategoryKeys(selectedCategories);
  chosenCategories.categories.forEach((category) => params.append('categories', category));
  chosenCategories.categoryIds.forEach((id) => params.append('categoryIds', id));
  chosenCategories.uncataloguedCategories.forEach((name) => params.append('uncataloguedCategories', name));
  const query = useBalances(new URLSearchParams([...params, ['page', String(page)], ['pageSize', String(PAGE_SIZE)]]));
  const rows = query.data?.rows ?? [];
  const categoryOptions = balanceCategoryFilterOptions(query.data, chosenCategories.categories)
    .map((option) => ({ ...option, translate: option.label === 'Без категории' }));
  const categoryLabels = new Map(ingredientCategoryOptions(query.data?.categoryOptions ?? []).map((option) => [option.value, option.label]));
  const categoryLabel = (item: BalanceRow) => item.categoryId ? categoryLabels.get(item.categoryId) ?? item.category : item.category;
  const totalColumns = visibleColumns.filter(({ value }) => value === 'total' || value === 'totalWithVat');
  const totals = {
    total: balanceMoney(query.data?.stockValue ?? 0),
    totalWithVat: query.data?.stockValueWithVat == null ? 'Требует сверки' : balanceMoney(query.data.stockValueWithVat),
  };
  const showTotal = costs && rows.length > 0 && totalColumns.length > 0;
  const totalLabel = query.data?.incompleteStockValue ? 'Известная стоимость' : 'Всего';
  const pages = Math.max(1, Math.ceil((query.data?.totalRows ?? 0) / PAGE_SIZE));
  const currentPage = Math.min(query.data?.page ?? page, pages);

  const openBatch = (id: string) => { setProducing(null); setBatch(id); };
  // PWA table: the columns keep their widths and share the spare room; a narrower screen scrolls the table.
  const columnsWidth = visibleColumns.reduce((sum, { width }) => sum + width, NAME_WIDTH);
  const { stretch, onLayout } = useTableRoom(columnsWidth + 2 * spacing.lg);
  const columnWidth = (width: number) => width + stretch * width / columnsWidth;

  const body = <>
    {wide ? <View style={styles.tableHeader}>
      <FastPressable onPress={() => { setAscending(!ascending); setPage(1); }} style={[styles.cell, { width: columnWidth(NAME_WIDTH) }]} accessibilityRole="button">
        <Text style={surfaceStyles.head}>Название {ascending ? '↑' : '↓'}</Text>
      </FastPressable>
      {visibleColumns.map(({ value, label, width }) => (
        <Text key={value} numberOfLines={2} style={[surfaceStyles.head, styles.cell, spec(value).numeric && styles.alignRight, { width: columnWidth(width) }]} translate>{label}</Text>
      ))}
    </View> : null}
    {rows.map((item) => {
      const open = expandedId === item.id;
      const type = balanceKindLabel(item);
      const virtual = item.isPrepared && item.preparationMode === 'virtual';
      const separateUnit = visibleColumns.some(({ value }) => value === 'unit');
      const stock = virtual ? 'По рецепту' : stockQuantity(item.stock, item, !separateUnit);
      const threshold = virtual ? '—' : balanceQuantity(item.lowStockThreshold, separateUnit ? '' : item.unit, 'mass').trim();
      const unitCost = (virtual ? item.recipeUnitCost : item.avgCost) ?? (!virtual && item.stock === 0 ? 0 : null);
      const values: Record<BalanceColumn, string> = {
        name: item.name, warehouse: warehouseName || 'Все склады', kind: type, category: categoryLabel(item) || '—', stock, unit: item.unit,
        limit: threshold,
        cost: unitCost == null ? 'Не рассчитана' : balanceMoney(unitCost),
        costWithVat: virtual ? '—' : item.avgCostWithVat == null ? 'Требует сверки' : balanceMoney(item.avgCostWithVat),
        totalWithVat: virtual ? '—' : item.stockValueWithVat == null ? 'Требует сверки' : balanceMoney(item.stockValueWithVat),
        lastPurchasePrice: item.lastPurchasePrice == null ? '—' : balanceMoney(item.lastPurchasePrice),
        retailValue: item.retailValue == null ? '—' : balanceMoney(item.retailValue),
        total: virtual ? '—' : item.stockValue == null ? 'Не рассчитана' : balanceMoney(item.stockValue),
      };
      const translated = (column: BalanceColumn) => column === 'kind' || values[column] === 'Не рассчитана' || values[column] === 'Требует сверки'
        || column === 'stock' && virtual || column === 'warehouse' && !warehouseName;
      const canEdit = canAction('warehouseSettings');
      return <View style={styles.record} key={item.id}>
        <View style={wide ? undefined : styles.mobileSummary}>
          <FastPressable style={wide ? styles.tableRow : styles.rowTitle} accessibilityRole="button"
            accessibilityLabel={item.name} accessibilityState={{ expanded: open }}
            onPress={() => setExpandedId(open ? null : item.id)}>
            <View style={wide ? [styles.rowTitle, styles.cell, { width: columnWidth(NAME_WIDTH) }] : styles.rowTitle}>
              <PwaIcon name={open ? 'chevronDown' : 'chevronRight'} size={14} color={colors.textMuted} />
              <Text numberOfLines={wide ? 1 : undefined} style={styles.name}>{item.name}</Text>
            </View>
            {wide && visibleColumns.map(({ value: column, width }) => {
              const numeric = spec(column).numeric;
              return <Text key={column} numberOfLines={1} translate={translated(column)}
                style={[surfaceStyles.cell, styles.cell, numeric && styles.alignRight, column === 'limit' && styles.limit, { width: columnWidth(width) }]}>
                {values[column]}
              </Text>;
            })}
          </FastPressable>
          {/* PWA IngredientsTab compact card: every visible column after the name, in the chosen order. */}
          {!wide && visibleColumns.length > 0 && <View style={styles.metrics}>
            {visibleColumns.map(({ value, label }) => (
              <Metric key={value} label={label} value={values[value]} translateValue={translated(value)} />
            ))}
          </View>}
        </View>
        {open ? <View style={[styles.detail, { backgroundColor: palette.inset }]} accessibilityLabel={`Поставки: ${item.name}`}>
          <View style={styles.detailHeading}>
            {canSeeHistory ? <Text style={styles.detailTitle} accessibilityRole="header" translate>Поставки</Text> : null}
            {/* PWA IngredientsTab actions: the pencil (or the eye) and «⋯» with «История» and «Приготовить». */}
            <RowActions style={styles.actions}>
              <RowActionButton kind={canEdit ? 'edit' : 'view'} label={`${t(canEdit ? 'Редактировать' : 'Открыть')}: ${item.name}`} onPress={() => setEditing(item)} />
              <RowActionsMenu label={`${t('Другие действия')}: ${item.name}`} actions={[
                ...(canSeeHistory ? [{ label: 'История', onAction: () => setHistory(item) }] : []),
                ...(canProduce && item.isPrepared && !virtual ? [{ label: 'Приготовить', onAction: () => setProducing(item) }] : []),
              ]} />
            </RowActions>
          </View>
          {canSeeHistory ? <Supplies key={(scopeWarehouseId ?? scopeIds.join(',')) + item.id} item={item} warehouseId={scopeWarehouseId} wide={wide}
            warehouseIds={scopeIds.length > 1 ? scopeIds.join(',') : undefined} onOpen={setPurchase} /> : null}
        </View> : null}
      </View>;
    })}
  </>;

  return <View style={surfaceStyles.surface} onLayout={onLayout}>
    <WorkspaceHeaderCount count={query.data?.totalRows} />
    <WorkspaceHeaderActions>
      <WarehouseColumnButton columns={choice.columns} available={choice.options} resetColumns={choice.defaults}
        label={(key) => spec(key).label}
        onChange={(values) => setSavedColumns(values.join(',') === choice.defaults.join(',') ? [] : values.filter((value) => value !== 'name'))} />
      {canExport ? <WarehouseWorkbook iconOnly url={`/admin/warehouse/ingredients/export.xlsx?${params}`}
        filename="Остатки.xlsx" disabled={!query.isSuccess} /> : null}
    </WorkspaceHeaderActions>
    {/* PWA IngredientsTab poster-toolbar: the search, the filters, then «Сбросить всё» in one wrapping row. */}
    <View style={[surfaceStyles.toolbar, phone && surfaceStyles.toolbarPhone]}>
      <WorkspaceSearch label="Поиск позиции" value={search} maxLength={160} onChange={changeFilter(setSearch)} />
      <MultiChoiceFilter label="Склад" value={selectedWarehouses} options={locations.map(({ id, name }) => ({ value: id, label: name, translate: false }))}
        onChange={changeFilter((value: string[]) => { setSelectedWarehouses(value); if (warehouseId) onResetWarehouse(); })} />
      <MultiChoiceFilter label="Тип" value={kinds} options={KINDS} onChange={changeFilter(setKinds)} />
      <MultiChoiceFilter label="Категория" value={selectedCategories} options={categoryOptions} onChange={changeFilter(setSelectedCategories)} />
      <ChoiceFilter label="Единица измерения" value={unit} options={UNIT_OPTIONS} onChange={changeFilter(setUnit)} />
      <ChoiceFilter label="Остаток" value={stockFilter} options={STOCK} onChange={changeFilter(setStockFilter)} />
      {filtered ? <FastPressable accessibilityRole="button" style={surfaceStyles.reset} onPress={() => {
        setSearch(''); setKinds([]); setSelectedCategories([]); setStockFilter(''); setUnit(''); setSelectedWarehouses([]); onResetWarehouse(); setPage(1); setExpandedId(null);
      }}><Text style={surfaceStyles.resetText} translate>Сбросить всё</Text></FastPressable> : null}
    </View>
    {query.isPending ? <ActivityIndicator color={colors.primary} /> : query.isError ? <View style={styles.detail}>
      <Text style={styles.low} accessibilityRole="alert">{apiError(query.error)}</Text>
      <Button title="Повторить" size="md" variant="secondary" onPress={() => void query.refetch()} />
    </View> : <>
      {wide ? <ScrollView horizontal keyboardShouldPersistTaps="handled"><View>
        {body}
        {showTotal ? <View style={[styles.tableRow, surfaceStyles.foot, styles.record]}>
          <Text style={[surfaceStyles.cell, styles.cell, styles.strong, { width: columnWidth(NAME_WIDTH) }]} translate>{totalLabel}</Text>
          {visibleColumns.map(({ value, width }) => <Text key={value} numberOfLines={1} translate={value === 'totalWithVat' && totals.totalWithVat === 'Требует сверки'}
            style={[surfaceStyles.cell, styles.cell, styles.strong, styles.alignRight, { width: columnWidth(width) }]}>
            {value === 'total' || value === 'totalWithVat' ? totals[value] : ''}</Text>)}
        </View> : null}
      </View></ScrollView> : body}
      {!rows.length ? <View style={styles.emptyState}>
        <Text style={styles.detailTitle} translate>{filtered ? 'Ничего не найдено' : 'Здесь будут остатки на складе'}</Text>
        <Text style={styles.muted} translate>{filtered ? 'Измените поиск или выбранные фильтры.' : 'Добавьте позиции в каталог и оформите поставку.'}</Text>
      </View> : null}
      {showTotal ? <>
        {/* PWA phone: «Всего» with one line per visible total column («Сумма», «Сумма с НДС»). */}
        {!wide ? <View style={[styles.totals, styles.record]}>
          <Text style={styles.totalTitle} translate>{totalLabel}</Text>
          {totalColumns.map(({ value, label }) => <View key={value} style={styles.totalLine}>
            <Text style={styles.muted} translate>{label}</Text>
            <Text style={styles.value} translate={totals[value as 'total' | 'totalWithVat'] === 'Требует сверки'}>{totals[value as 'total' | 'totalWithVat']}</Text>
          </View>)}
        </View> : null}
        {query.data?.incompleteStockValue ? <Text style={[styles.muted, styles.note]} translate>Стоимость части остатков неизвестна. Итог неполный.</Text> : null}
      </> : null}
      <Pages page={currentPage} pages={pages} total={query.data?.totalRows ?? 0} onPage={(next) => { setPage(next); setExpandedId(null); }} />
    </>}
    {history && canSeeHistory ? <WarehouseMovementJournal ingredientId={history.id} ingredientName={history.name}
      warehouseId={scopeWarehouseId} warehouseIds={scopeIds.length > 1 ? scopeIds : undefined} locations={locations} onClose={() => setHistory(null)} /> : null}
    {producing ? <PreparationBatchSheet item={producing} warehouseId={scopeWarehouseId} locations={locations} onClose={() => setProducing(null)}
      onBatch={openBatch} onProduced={openBatch} /> : null}
    {batch ? <ProductionBatchPage key={batch} id={batch} locations={locations} onClose={() => setBatch(null)} /> : null}
    {editing ? <CatalogueIngredientEditor item={editing} warehouse={warehouse} onHistory={canSeeHistory ? () => { setEditing(null); setHistory(editing); } : undefined} onClose={() => setEditing(null)} /> : null}
    {purchase ? <PurchaseEditor purchaseId={purchase} warehouse={warehouse} warehouseLabel={(id) =>
      locations.find((location) => location.id === id)?.name ?? locations.find((location) => location.isDefault)?.name ?? '—'
    } onClose={() => setPurchase(null)} /> : null}
  </View>;
}

function Metric({ label, value, warning, translateValue }: { label: string; value: string; warning?: boolean; translateValue?: boolean }) {
  return <View style={styles.metric}>
    <Text style={styles.metricLabel} translate>{label}</Text>
    <Text style={[styles.metricValue, warning && styles.low]} translate={translateValue}>{value}</Text>
  </View>;
}

function DetailAction({ label, onPress, disabled = false }: { label: string; onPress: () => void; disabled?: boolean }) {
  return <FastPressable style={styles.detailAction} accessibilityRole="button" accessibilityState={{ disabled }}
    disabled={disabled} hitSlop={4} onPress={onPress}>
    <Text style={[styles.actionText, disabled && styles.muted]} translate>{label}</Text>
  </FastPressable>;
}

function Pages({ page, pages, total, onPage }: { page: number; pages: number; total: number; onPage: (page: number) => void }) {
  return pages > 1 ? <View style={styles.footer} accessibilityLabel="Страницы остатков">
    <Button title="Назад" size="md" variant="secondary" disabled={page <= 1} onPress={() => onPage(page - 1)} />
    <Text style={styles.muted}>{(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, total)} из {total}</Text>
    <Button title="Вперёд" size="md" variant="secondary" disabled={page >= pages} onPress={() => onPage(page + 1)} />
  </View> : null;
}

function Supplies({ item, warehouseId, warehouseIds, wide, onOpen }: {
  item: Ingredient; warehouseId?: string; warehouseIds?: string; wide: boolean; onOpen: (id: string) => void;
}) {
  const [page, setPage] = useState(1);
  const query = useIngredientSupplies(item.id, warehouseId, page, 20, true, warehouseIds);
  if (query.isPending) return <ActivityIndicator style={styles.supplyLoading} color={colors.primary} accessibilityLabel="Загрузка поставок" />;
  if (query.isError) return <>
    <Text style={styles.low} accessibilityRole="alert">{apiError(query.error)}</Text>
    <DetailAction label="Повторить загрузку" onPress={() => void query.refetch()} />
  </>;
  const { rows, pageSize, total } = query.data;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return <View>
    <View style={styles.supplyList}>
      {wide ? <View style={styles.supplyTableHeader}>
        {SUPPLY_COLUMNS.map((label, index) => <Text key={label} style={[styles.supplyColumn, styles.muted, index >= 3 && styles.alignRight]} translate>{label}</Text>)}
      </View> : null}
      {!rows.length ? <Text style={styles.empty} translate>Поставок пока нет</Text> : null}
      {rows.map((supply, index) => {
        const date = warehouseTimeDisplay(supply.date);
        const dateLabel = <Text style={[styles.supplyDate, styles.supplyLink]}>{date}{supply.number > 0 ? '  № ' + supply.number : ''}</Text>;
        const values = [
          supply.warehouseName,
          supply.supplier || '—',
          balanceQuantity(supply.quantity, supply.unit, item.unitType),
          supply.unitPrice == null ? '—' : balanceMoney(supply.unitPrice),
          supply.total == null ? '—' : balanceMoney(supply.total),
        ];
        return <View key={supply.purchaseId} style={[styles.supply, wide && styles.supplyTableRow, index < rows.length - 1 && styles.supplyDivider]}>
          <View style={wide ? styles.supplyColumn : styles.supplyDateBlock}>
            <FastPressable accessibilityRole="link" accessibilityLabel={'Поставка от ' + date} hitSlop={3}
              onPress={() => onOpen(supply.purchaseId)}>{dateLabel}</FastPressable>
          </View>
          {wide ? values.map((value, i) => <Text key={SUPPLY_COLUMNS[i + 1]}
            style={[styles.supplyColumn, styles.value, i >= 2 && styles.alignRight]}>{value}</Text>) :
            <View style={styles.supplyFields}>
              {values.map((value, i) => <View style={styles.supplyField} key={SUPPLY_COLUMNS[i + 1]}>
                <Text style={styles.supplyLabel} translate>{SUPPLY_COLUMNS[i + 1]}</Text>
                <Text style={styles.supplyValue}>{value}</Text>
              </View>)}
            </View>}
        </View>;
      })}
    </View>
    {pages > 1 ? <View style={styles.supplyPages} accessibilityLabel="Страницы поставок">
      <Text style={styles.muted}>{(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} из {total}</Text>
      <DetailAction label="Назад" disabled={page <= 1} onPress={() => setPage(page - 1)} />
      <Text style={styles.muted}>{page} / {pages}</Text>
      <DetailAction label="Далее" disabled={page >= pages} onPress={() => setPage(page + 1)} />
    </View> : null}
  </View>;
}

const styles = StyleSheet.create({
  record: { borderTopWidth: 1, borderTopColor: colors.border },
  mobileSummary: { paddingHorizontal: spacing.md, paddingVertical: 14 },
  rowTitle: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  name: { flexShrink: 1, color: '#334155', fontSize: 15, lineHeight: 21 },
  muted: { color: colors.textMuted, fontSize: 13 },
  value: { color: colors.textPrimary, fontSize: 14 },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing.sm, marginLeft: 26 },
  metric: { width: '50%', paddingRight: spacing.sm },
  metricLabel: { color: colors.textMuted, fontSize: 11, lineHeight: 16 },
  metricValue: { color: '#334155', fontSize: 14, lineHeight: 20, fontVariant: ['tabular-nums'] },
  low: { color: colors.danger },
  tableHeader: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.lg, minHeight: 48 },
  tableRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.lg, minHeight: 48 },
  cell: { paddingRight: spacing.md },
  strong: { fontWeight: '600' },
  limit: { color: colors.textMuted },
  detail: { paddingVertical: spacing.lg, paddingHorizontal: spacing.md, gap: spacing.sm },
  detailHeading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: spacing.md, rowGap: spacing.xs },
  detailTitle: { color: colors.textPrimary, fontSize: 18, lineHeight: 28, fontWeight: '500' },
  actions: { marginLeft: 'auto' },
  detailAction: { minHeight: 32, justifyContent: 'center' },
  actionText: { color: colors.primary, fontSize: 13, lineHeight: 18 },
  footer: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: spacing.md, gap: spacing.sm },
  totals: { padding: spacing.md, gap: spacing.xs },
  totalTitle: { color: colors.textPrimary, fontSize: 14, fontWeight: '500' },
  totalLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.md },
  empty: { padding: spacing.lg, color: colors.textMuted, textAlign: 'center' },
  emptyState: { padding: spacing.lg, gap: spacing.sm, alignItems: 'center' },
  supplyLoading: { marginVertical: spacing.lg },
  supplyList: { overflow: 'hidden', borderRadius: radius.sm, backgroundColor: colors.card },
  supply: { padding: spacing.md },
  supplyDivider: { borderBottomWidth: 1, borderBottomColor: colors.border },
  supplyDateBlock: { marginBottom: spacing.sm },
  supplyDate: { color: colors.textPrimary, fontSize: 14, lineHeight: 20, fontWeight: '500' },
  supplyLink: { color: colors.primary },
  supplyFields: { gap: 5 },
  supplyField: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  supplyLabel: { color: colors.textMuted, fontSize: 12, lineHeight: 16, flex: 1, minWidth: 0 },
  supplyValue: { color: colors.textPrimary, fontSize: 12, lineHeight: 16, flex: 1.3, minWidth: 0, textAlign: 'right', fontVariant: ['tabular-nums'] },
  supplyTableHeader: { flexDirection: 'row', alignItems: 'center', padding: spacing.md, minHeight: 48, borderBottomWidth: 1, borderBottomColor: colors.border },
  supplyTableRow: { flexDirection: 'row', alignItems: 'center', minHeight: 52 },
  supplyColumn: { flex: 1, minWidth: 0, paddingHorizontal: spacing.xs },
  alignRight: { textAlign: 'right', fontVariant: ['tabular-nums'] },
  note: { paddingHorizontal: spacing.md, paddingBottom: spacing.sm, fontSize: 12 },
  supplyPages: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: spacing.lg, paddingTop: spacing.md },
});
