import React, { useState, type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { ActivityIndicator, ScrollView, View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { Select } from '@/components/Select';
import { Button } from '@/components/ui';
import { useColumnPreference } from '@/hooks/useColumnPreference';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { useIngredientSupplies, useWarehousePolicy, type Ingredient, type WarehouseLocation } from '@/services/api/warehouse';
import { useBalances } from '@/services/api/warehousePurchasing';
import { UNIT_OPTIONS } from '@/services/api/warehouseUnits';
import { colors, radius, spacing, useThemeColors } from '@/theme';
import { balanceMoney, balanceQuantity, balanceValue } from '@/utils/warehouseBalance';
import { warehouseTimeDisplay } from '@/utils/warehouseTiming';
import { PurchaseEditor } from './WarehousePurchaseEditor';
import { CatalogueIngredientEditor } from './MenuStockCatalogue';
import { WarehouseMovementJournal } from './WarehouseMovementJournal';
import { WarehouseWorkbook } from './WarehouseWorkbook';
import { WarehouseMultiSelect } from './WarehouseMultiSelect';
import { WarehouseColumnButton, WarehouseFilters } from './WarehouseFilters';
import { WorkspaceHeaderActions } from './WorkspaceHeader';
import { PreparationBatchSheet } from './PreparationBatchEditor';

const PAGE_SIZE = 50;
const KINDS = [
  { value: 'raw', label: 'Ингредиент' },
  { value: 'goods', label: 'Товар' }, { value: 'preparation', label: 'Полуфабрикат' },
  { value: 'prepared_dish', label: 'Готовое блюдо' },
];
const STOCK = [
  { value: '', label: 'Все остатки' }, { value: 'low', label: 'Ниже лимита' },
  { value: 'empty', label: 'Закончилось' },
];
const SUPPLY_COLUMNS = ['Дата поставки', 'Склад', 'Поставщик', 'Количество', 'Цена за единицу', 'Сумма'] as const;

const columns = [
  { value: 'warehouse', label: 'Склад', width: 155 }, { value: 'kind', label: 'Тип', width: 130 },
  { value: 'category', label: 'Категория', width: 130 }, { value: 'stock', label: 'Остатки', width: 125 },
  { value: 'unit', label: 'Ед. измерения', width: 130 }, { value: 'cost', label: 'Себестоимость', width: 150 },
  { value: 'lastPurchasePrice', label: 'Себестоимость последней поставки', width: 180 },
  { value: 'retailValue', label: 'Сумма по ценам реализации', width: 175 },
  { value: 'total', label: 'Сумма', width: 120 }, { value: 'limit', label: 'Лимит', width: 125 },
] as const;
type BalanceColumn = typeof columns[number]['value'];
const defaults: BalanceColumn[] = ['kind', 'category', 'stock', 'cost', 'total', 'limit'];
const moneyColumns: BalanceColumn[] = ['cost', 'lastPurchasePrice', 'retailValue', 'total'];
const valueColumns: BalanceColumn[] = [...moneyColumns, 'stock', 'limit'];

function itemKind(item: Ingredient) {
  if (item.kind === 'prepared_dish') return 'prepared_dish';
  if (item.isPrepared) return 'preparation';
  return item.kind === 'goods' || item.kind === 'beverage' ? 'goods' : 'raw';
}

export function WarehouseBalances({ warehouseId, warehouseFilter, locations, onResetWarehouse }: {
  warehouseId?: string; warehouseFilter?: ReactNode; locations: WarehouseLocation[]; onResetWarehouse: () => void;
}) {
  const { canAction } = usePermissions();
  const palette = useThemeColors();
  const wide = useWindowDimensions().width >= 768;
  const [search, setSearch] = useState('');
  // PWA balances: one or several warehouses; a single choice keeps the per-warehouse average cost.
  const [selectedWarehouses, setSelectedWarehouses] = useState<string[]>(warehouseId ? [warehouseId] : []);
  const [kinds, setKinds] = useState<string[]>([]);
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [stockFilter, setStockFilter] = useState('');
  const [unit, setUnit] = useState('');
  const [ascending, setAscending] = useState(true);
  const [page, setPage] = useState(1);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [history, setHistory] = useState<Ingredient | null>(null);
  const [editing, setEditing] = useState<Ingredient | null>(null);
  const [purchase, setPurchase] = useState<string | null>(null);
  const [producing, setProducing] = useState<Ingredient | null>(null);
  const policy = useWarehousePolicy();
  const canProduce = canAction('warehouseProduce') && !!(policy.data?.warehouseProductionEnabled || policy.data?.productionInUse);
  const costs = canAction('warehouseCosts');
  const [selectedColumns, setSelectedColumns] = useColumnPreference('warehouse-balances', defaults);
  const availableColumns = columns.filter(({ value }) => costs || !moneyColumns.includes(value));
  const availableKeys = availableColumns.map(({ value }) => value);
  const visibleColumns = selectedColumns.flatMap((selected) => availableColumns.filter(({ value }) => value === selected));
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
  kinds.forEach((kind) => params.append('kinds', kind === 'raw' ? 'ingredient' : kind));
  selectedCategories.forEach((category) => params.append('categories', category));
  const query = useBalances(new URLSearchParams([...params, ['page', String(page)], ['pageSize', String(PAGE_SIZE)]]));
  const rows = query.data?.rows ?? [];
  const categories = [...new Set([...selectedCategories.filter(Boolean), ...(query.data?.categories ?? [])])].sort((a, b) => a.localeCompare(b, 'ru'));
  const pages = Math.max(1, Math.ceil((query.data?.totalRows ?? 0) / PAGE_SIZE));
  const currentPage = Math.min(query.data?.page ?? page, pages);

  const body = <>
    {wide ? <View style={styles.tableHeader}>
      <FastPressable onPress={() => { setAscending(!ascending); setPage(1); }} style={styles.nameCell} accessibilityRole="button">
        <Text style={styles.muted}>Название {ascending ? '↑' : '↓'}</Text>
      </FastPressable>
      {visibleColumns.map(({ value, label, width }) => (
        <Text key={value} numberOfLines={2} style={[styles.muted, valueColumns.includes(value) ? styles.valueCell : styles.cell, { width }]} translate>{label}</Text>
      ))}
    </View> : null}
    {rows.map((item) => {
      const open = expandedId === item.id;
      const type = KINDS.find((option) => option.value === itemKind(item))?.label ?? '';
      const virtual = item.isPrepared && item.preparationMode === 'virtual';
      const separateUnit = visibleColumns.some(({ value }) => value === 'unit');
      const stock = virtual ? 'По рецепту' : separateUnit ? balanceQuantity(item.stock, '', item.unitType).trim() : balanceQuantity(item.stock, item.unit, item.unitType);
      const threshold = virtual ? '—' : balanceQuantity(item.lowStockThreshold, separateUnit ? '' : item.unit, 'mass').trim();
      const value = virtual ? null : balanceValue(item);
      const unitCost = (virtual ? item.recipeUnitCost : item.avgCost) ?? (!virtual && item.stock === 0 ? 0 : null);
      const values: Record<BalanceColumn, string> = {
        warehouse: warehouseName || 'Все склады', kind: type, category: item.category || '—', stock, unit: item.unit,
        limit: threshold,
        cost: unitCost == null ? 'Не рассчитана' : balanceMoney(unitCost),
        lastPurchasePrice: item.lastPurchasePrice == null ? '—' : balanceMoney(item.lastPurchasePrice),
        retailValue: item.retailValue == null ? '—' : balanceMoney(item.retailValue),
        total: virtual ? '—' : value == null ? 'Не рассчитана' : balanceMoney(value),
      };
      const canEdit = canAction('warehouseSettings');
      return <View style={styles.record} key={item.id}>
        <View style={wide ? undefined : styles.mobileSummary}>
          <FastPressable style={wide ? styles.tableRow : styles.rowTitle} accessibilityRole="button"
            accessibilityLabel={item.name} accessibilityState={{ expanded: open }}
            onPress={() => setExpandedId(open ? null : item.id)}>
            <View style={wide ? [styles.rowTitle, styles.nameCell] : styles.rowTitle}>
              <PwaIcon name={open ? 'chevronDown' : 'chevronRight'} size={14} color={colors.textMuted} />
              <Text numberOfLines={wide ? 1 : undefined} style={styles.name}>{item.name}</Text>
            </View>
            {wide && visibleColumns.map(({ value: column, width }) => {
              const numeric = valueColumns.includes(column);
              return <Text key={column} numberOfLines={1} translate={column === 'kind' || values[column] === 'Не рассчитана' || column === 'stock' && virtual}
                style={[numeric ? [styles.value, styles.valueCell] : [styles.muted, styles.cell], { width }, column === 'stock' && item.isLow && styles.low]}>
                {values[column]}
              </Text>;
            })}
          </FastPressable>
          {!wide && visibleColumns.some(({ value }) => value === 'kind' || value === 'category') ? (
            <Text style={styles.mobileMeta}>
              {visibleColumns.some(({ value }) => value === 'kind') ? <Text translate>{type}</Text> : null}
              {visibleColumns.some(({ value }) => value === 'category') && item.category
                ? (visibleColumns.some(({ value }) => value === 'kind') ? ' · ' : '') + item.category : null}
            </Text>
          ) : null}
          {!wide && <View style={styles.metrics}>
            {visibleColumns.filter(({ value }) => value !== 'kind' && value !== 'category').map(({ value, label }) => (
              <Metric key={value} label={label} value={values[value]} warning={value === 'stock' && item.isLow}
                translateValue={values[value] === 'Не рассчитана' || value === 'stock' && virtual || value === 'warehouse' && !warehouse} />
            ))}
          </View>}
        </View>
        {open ? <View style={[styles.detail, { backgroundColor: palette.inset }]} accessibilityLabel={`Поставки: ${item.name}`}>
          <View style={styles.detailHeading}>
            {canSeeHistory ? <Text style={styles.detailTitle} accessibilityRole="header" translate>Поставки</Text> : null}
            <View style={styles.actions}>
              {canSeeHistory ? <DetailAction label="История" onPress={() => setHistory(item)} /> : null}
              <DetailAction label={canEdit ? 'Изменить' : 'Открыть'} onPress={() => setEditing(item)} />
              {canProduce && item.isPrepared && !virtual ? <DetailAction label="Приготовить" onPress={() => setProducing(item)} /> : null}
            </View>
          </View>
          {canSeeHistory ? <Supplies key={(scopeWarehouseId ?? scopeIds.join(',')) + item.id} item={item} warehouseId={scopeWarehouseId} wide={wide}
            warehouseIds={scopeIds.length > 1 ? scopeIds.join(',') : undefined} onOpen={setPurchase} /> : null}
        </View> : null}
      </View>;
    })}
  </>;

  return <View style={styles.surface}>
    <WorkspaceHeaderActions>
      <WarehouseColumnButton columns={['name', ...visibleColumns.map(({ value }) => value)]} available={['name', ...availableKeys]}
        resetColumns={['name', ...defaults.filter((value) => availableKeys.includes(value))]}
        label={(key) => columns.find(({ value }) => value === key)?.label ?? 'Название'}
        onChange={(values) => setSelectedColumns([...values.filter((value) => value !== 'name'),
          ...selectedColumns.filter((value) => !availableKeys.includes(value))])} />
      {canExport ? <WarehouseWorkbook iconOnly url={`/admin/warehouse/ingredients/export.xlsx?${params}`}
        filename="Остатки.xlsx" disabled={!query.isSuccess} /> : null}
    </WorkspaceHeaderActions>
    <View style={styles.toolbar}>
      <View style={styles.search}>
        <PwaIcon name="search" size={15} color={colors.textMuted} />
        <TextInput accessibilityLabel="Поиск позиции" placeholder="Поиск..." style={styles.searchInput}
          value={search} maxLength={160} onChangeText={changeFilter(setSearch)} />
      </View>
      <View style={styles.filters}>
        <WarehouseFilters view="balances" filters={[
          { key: 'warehouse', label: 'Склад', defaultVisible: true,
            clear: selectedWarehouses.length ? () => { changeFilter(setSelectedWarehouses)([]); onResetWarehouse(); } : undefined,
            control: <WarehouseMultiSelect label="Склад" value={selectedWarehouses} style={styles.filter}
              options={locations.map(({ id, name }) => ({ value: id, label: name, translate: false }))}
              onChange={changeFilter((value: string[]) => { setSelectedWarehouses(value); if (warehouseId) onResetWarehouse(); })} /> },
          { key: 'kind', label: 'Тип', defaultVisible: true, clear: kinds.length ? () => changeFilter(setKinds)([]) : undefined,
            control: <WarehouseMultiSelect label="Тип" value={kinds} options={KINDS} onChange={changeFilter(setKinds)} style={styles.filter} /> },
          { key: 'category', label: 'Категория', defaultVisible: true,
            clear: selectedCategories.length ? () => changeFilter(setSelectedCategories)([]) : undefined,
            control: <WarehouseMultiSelect label="Категория" value={selectedCategories}
              options={[{ value: '', label: 'Без категории' }, ...categories.map((name) => ({ value: name, label: name, translate: false }))]}
              onChange={changeFilter(setSelectedCategories)} style={styles.filter} /> },
          { key: 'unit', label: 'Единица измерения', clear: unit ? () => changeFilter(setUnit)('') : undefined,
            control: <Select title="Единица измерения" value={unit} options={[{ value: '', label: 'Ед. измерения' }, ...UNIT_OPTIONS]}
              onChange={changeFilter(setUnit)} style={styles.filter} /> },
          { key: 'stock', label: 'Остаток', clear: stockFilter ? () => changeFilter(setStockFilter)('') : undefined,
            control: <Select title="Остатки" value={stockFilter} options={STOCK} onChange={changeFilter(setStockFilter)} style={styles.filter} /> },
        ]} />
      </View>
      {filtered ? <FastPressable accessibilityRole="button" style={styles.reset} onPress={() => {
        setSearch(''); setKinds([]); setSelectedCategories([]); setStockFilter(''); setUnit(''); setSelectedWarehouses([]); onResetWarehouse(); setPage(1); setExpandedId(null);
      }}><Text style={styles.resetText} translate>Сбросить всё</Text></FastPressable> : null}
    </View>
    {query.isPending ? <ActivityIndicator color={colors.primary} /> : query.isError ? <View style={styles.detail}>
      <Text style={styles.low} accessibilityRole="alert">{apiError(query.error)}</Text>
      <Button title="Повторить" size="md" variant="secondary" onPress={() => void query.refetch()} />
    </View> : <>
      {wide ? <ScrollView horizontal keyboardShouldPersistTaps="handled"><View style={styles.table}>{body}</View></ScrollView> : body}
      {!rows.length ? <View style={styles.emptyState}>
        <Text style={styles.detailTitle} translate>{filtered ? 'Ничего не найдено' : 'Здесь будут остатки на складе'}</Text>
        <Text style={styles.muted} translate>{filtered ? 'Измените поиск или выбранные фильтры.' : 'Добавьте позиции в каталог и оформите поставку.'}</Text>
      </View> : null}
      {costs && rows.length > 0 && query.data && visibleColumns.some(({ value }) => value === 'total') ? <>
        <View style={styles.footer}>
          <Text style={styles.muted} translate>{query.data.incompleteStockValue ? 'Известная стоимость' : 'Всего'}</Text>
          <Text style={styles.value}>{balanceMoney(query.data.stockValue ?? 0)}</Text>
        </View>
        {query.data.incompleteStockValue ? <Text style={[styles.muted, styles.note]} translate>Стоимость части остатков неизвестна. Итог неполный.</Text> : null}
      </> : null}
      <Pages page={currentPage} pages={pages} total={query.data?.totalRows ?? 0} onPage={(next) => { setPage(next); setExpandedId(null); }} />
    </>}
    {history && canSeeHistory ? <WarehouseMovementJournal ingredientId={history.id} ingredientName={history.name}
      warehouseId={scopeWarehouseId} warehouseIds={scopeIds.length > 1 ? scopeIds : undefined} locations={locations} onClose={() => setHistory(null)} /> : null}
    {producing ? <PreparationBatchSheet item={producing} warehouseId={scopeWarehouseId} locations={locations} onClose={() => setProducing(null)} /> : null}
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
  surface: { padding: 0, borderRadius: radius.lg, backgroundColor: colors.card, overflow: 'hidden' },
  toolbar: { padding: spacing.md, gap: spacing.sm },
  search: { minHeight: 36, borderWidth: 1, borderColor: colors.border, borderRadius: 20, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 6 },
  searchInput: { flex: 1, fontSize: 14, color: colors.textPrimary, paddingVertical: 4 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  filter: { height: 36, borderRadius: radius.sm, paddingHorizontal: 9 },
  reset: { minHeight: 32, alignSelf: 'flex-start', justifyContent: 'center' },
  resetText: { color: colors.primary, fontSize: 13 },
  record: { borderTopWidth: 1, borderTopColor: colors.border },
  mobileSummary: { paddingHorizontal: spacing.md, paddingVertical: 14 },
  rowTitle: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  name: { flexShrink: 1, color: '#334155', fontSize: 15, lineHeight: 21 },
  mobileMeta: { color: colors.textMuted, fontSize: 12, lineHeight: 16, marginLeft: 26, marginTop: spacing.xs, marginBottom: 10 },
  muted: { color: colors.textMuted, fontSize: 13 },
  value: { color: colors.textPrimary, fontSize: 14 },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing.sm, marginLeft: 26 },
  metric: { width: '50%', paddingRight: spacing.sm },
  metricLabel: { color: colors.textMuted, fontSize: 11, lineHeight: 16 },
  metricValue: { color: '#334155', fontSize: 14, lineHeight: 20, fontVariant: ['tabular-nums'] },
  low: { color: colors.danger },
  table: { minWidth: 760 },
  tableHeader: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.md, minHeight: 48 },
  tableRow: { flexDirection: 'row', alignItems: 'center', padding: spacing.md, minHeight: 48 },
  nameCell: { width: 210, paddingRight: spacing.sm },
  cell: { width: 135, paddingRight: spacing.sm },
  valueCell: { width: 115, textAlign: 'right' },
  detail: { paddingVertical: spacing.lg, paddingHorizontal: spacing.md, gap: spacing.sm },
  detailHeading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: spacing.md, rowGap: spacing.xs },
  detailTitle: { color: colors.textPrimary, fontSize: 18, lineHeight: 28, fontWeight: '500' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', alignItems: 'center', columnGap: spacing.lg, marginLeft: 'auto' },
  detailAction: { minHeight: 32, justifyContent: 'center' },
  actionText: { color: colors.primary, fontSize: 13, lineHeight: 18 },
  footer: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: spacing.md, gap: spacing.sm },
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
