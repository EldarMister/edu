import { useColumnPreference } from '@/hooks/useColumnPreference';
import React, { Fragment, useRef, useState } from 'react';
import { PanResponder, StyleSheet, useWindowDimensions } from 'react-native';
import { ActivityIndicator, ScrollView, View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { Select, type SelectOption } from '@/components/Select';
import { Card } from '@/components/ui';
import { apiError } from '@/lib/api';
import { movementWorkbookUrl, useIngredients, useWarehouseReport, type WarehouseItemKind, type WarehouseLocation, type WarehouseMovementSummaryRow, type WarehouseReportFilter, type WarehouseReportMovementRow } from '@/services/api/warehouse';
import { usePermissions } from '@/hooks/usePermissions';
import { colors, radius, spacing } from '@/theme';
import { RecordCard, RecordMetric, useRecordCards } from './RecordCards';
import { isAllowedDate } from '@/utils/calendarDate';
import { balanceMoney, balanceQuantity } from '@/utils/warehouseBalance';
import { warehouseLocalTime, warehouseReportRange, warehouseTimeDisplay, type WarehousePeriod } from '@/utils/warehouseTiming';
import { WarehouseMovementJournal } from './WarehouseMovementJournal';
import { ReportPeriodFilter } from './ReportPeriodFilter';
import { WarehouseColumnButton, WarehouseFilters } from './WarehouseFilters';
import { WorkspaceHeaderActions } from './WorkspaceHeader';
import { MovementSourceLink, MovementSourcePage } from './WarehouseMovementSource';
import { WarehouseMultiSelect } from './WarehouseMultiSelect';
import { WarehouseWorkbook } from './WarehouseWorkbook';

const summaryPageSize = 50;
const detailPageSize = 20;
const kindLabels: Record<WarehouseItemKind, string> = {
  raw: 'Ингредиент', beverage: 'Напиток', goods: 'Товар',
  preparation: 'Полуфабрикат', prepared_dish: 'Готовое блюдо', consumable: 'Расходник', packaging: 'Упаковка',
};
const kindOptions: SelectOption<WarehouseItemKind>[] = [
  { value: 'raw', label: 'Ингредиент' },
  { value: 'goods', label: 'Товар' },
  { value: 'beverage', label: 'Напиток' },
  { value: 'preparation', label: 'Полуфабрикат' },
  { value: 'prepared_dish', label: 'Готовое блюдо' },
  { value: 'consumable', label: 'Расходник' },
];
const price = (value: number | null | undefined) => value == null ? '—' : balanceMoney(value);
const qty = (value: number, unit: string) => balanceQuantity(value, unit, ['шт', 'шт.', 'pcs'].includes(unit) ? 'count' : 'mass');
const boundaryCost = (cost: number | null, quantity: number, value: number | null) =>
  price(quantity === 0 && value === 0 ? 0 : cost);
const taxed = (value: number | null | undefined) => value == null ? 'Требует сверки' : balanceMoney(value);
const metrics = [
  { value: 'openingQuantity', label: 'Нач. остаток', get: (row: WarehouseMovementSummaryRow) => qty(row.openingQuantity, row.unit) },
  { value: 'openingAvgCost', label: 'Средняя себест. на начало', get: (row: WarehouseMovementSummaryRow) => boundaryCost(row.openingAvgCost, row.openingQuantity, row.openingValue) },
  { value: 'openingValue', label: 'Нач. сумма', get: (row: WarehouseMovementSummaryRow) => price(row.openingValue) },
  { value: 'openingValueWithVat', label: 'Начальная сумма с НДС', get: (row: WarehouseMovementSummaryRow) => taxed(row.openingValueWithVat) },
  { value: 'openingValueWithoutVat', label: 'Начальная сумма без НДС', get: (row: WarehouseMovementSummaryRow) => taxed(row.openingValueWithoutVat) },
  { value: 'incomingQuantity', label: 'Поступления', get: (row: WarehouseMovementSummaryRow) => qty(row.incomingQuantity, row.unit) },
  { value: 'outgoingQuantity', label: 'Расход', get: (row: WarehouseMovementSummaryRow) => qty(row.outgoingQuantity, row.unit) },
  { value: 'closingQuantity', label: 'Итог. остаток', get: (row: WarehouseMovementSummaryRow) => qty(row.closingQuantity, row.unit) },
  { value: 'closingAvgCost', label: 'Средняя себест. на конец', get: (row: WarehouseMovementSummaryRow) => boundaryCost(row.closingAvgCost, row.closingQuantity, row.closingValue) },
  { value: 'closingValue', label: 'Итог. сумма', get: (row: WarehouseMovementSummaryRow) => price(row.closingValue) },
  { value: 'closingValueWithVat', label: 'Итоговая сумма с НДС', get: (row: WarehouseMovementSummaryRow) => taxed(row.closingValueWithVat) },
  { value: 'closingValueWithoutVat', label: 'Итоговая сумма без НДС', get: (row: WarehouseMovementSummaryRow) => taxed(row.closingValueWithoutVat) },
];
const columnOptions = [{ value: 'kind', label: 'Тип' }, ...metrics];
const availableColumns = columnOptions.map(({ value }) => value);
// PWA WarehouseMovementSummary defaults: amounts with and without VAT instead of the accounting ones.
const defaultColumns = ['kind', 'openingQuantity', 'openingValueWithVat', 'incomingQuantity', 'outgoingQuantity', 'closingQuantity',
  'closingValueWithVat', 'closingValueWithoutVat'];
type TotalKey = 'openingValue' | 'closingValue' | 'openingValueWithVat' | 'openingValueWithoutVat' | 'closingValueWithVat' | 'closingValueWithoutVat';
const totalColumn = (key: string): key is TotalKey => key.startsWith('openingValue') || key.startsWith('closingValue');
const defaultWidths: string[] = [];
const minWidth = (column: string) => column === 'name' ? 160 : 76;
const maxWidth = 640;
const clampWidth = (width: number, column: string) => Math.max(minWidth(column), Math.min(maxWidth, Math.round(width)));

function MovementColumnHandle(props: {
  column: string; label: string; width: number;
  onResize: (next: number) => void; onSave: (next: number) => void; onCancel: () => void;
}) {
  const current = useRef(props);
  current.current = props;
  const start = useRef(props.width);
  const [responder] = useState(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderGrant: () => {
      start.current = current.current.width;
      current.current.onResize(start.current);
    },
    onPanResponderMove: (_, { dx }) => current.current.onResize(clampWidth(start.current + dx, current.current.column)),
    onPanResponderRelease: (_, { dx }) => {
      if (dx === 0) current.current.onCancel();
      else current.current.onSave(clampWidth(start.current + dx, current.current.column));
    },
    onPanResponderTerminationRequest: () => false,
    onPanResponderTerminate: () => current.current.onCancel(),
  }));
  return <View {...responder.panHandlers} style={styles.resizeHandle} accessible accessibilityRole="adjustable"
    accessibilityLabel={'Ширина столбца «' + props.label + '»'}
    accessibilityValue={{ min: minWidth(props.column), max: maxWidth, now: props.width }}
    accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
    onAccessibilityAction={({ nativeEvent: { actionName } }) => {
      if (actionName === 'increment' || actionName === 'decrement') {
        props.onSave(clampWidth(props.width + (actionName === 'increment' ? 16 : -16), props.column));
      }
    }}>
    <View style={styles.resizeLine} />
  </View>;
}
type NameCondition = NonNullable<WarehouseReportFilter<'movement_summary'>['nameCondition']>;
const nameConditions: SelectOption<NameCondition>[] = [
  { value: 'equals', label: 'Равно' }, { value: 'notEquals', label: 'Не равно' },
  { value: 'contains', label: 'Содержит' }, { value: 'empty', label: 'Пусто' },
  { value: 'notEmpty', label: 'Не пусто' },
];
const movementOptions: SelectOption<'' | 'true' | 'false'>[] = [
  { value: 'true', label: 'Только продукты с движением' },
  { value: 'false', label: 'Все продукты, в т.ч. без движения' },
];

function Pages({ page, total, pageSize, onChange }: { page: number; total: number; pageSize: number; onChange: (page: number) => void }) {
  const lastPage = Math.max(1, Math.ceil(total / pageSize));
  return <View style={styles.pagination} accessibilityLabel="Страницы отчёта">
    <Text style={styles.muted} translate={!total}>{total ? `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, total)} из ${total}` : '0 строк'}</Text>
    <PageControl glyph="«" label="Первая страница" disabled={page <= 1} onPress={() => onChange(1)} />
    <PageControl glyph="‹" label="Предыдущая страница" disabled={page <= 1} onPress={() => onChange(page - 1)} />
    <Text style={styles.muted}>Страница {page} из {lastPage}</Text>
    <PageControl glyph="›" label="Следующая страница" disabled={page >= lastPage} onPress={() => onChange(page + 1)} />
    <PageControl glyph="»" label="Последняя страница" disabled={page >= lastPage} onPress={() => onChange(lastPage)} />
  </View>;
}

function PageControl({ glyph, label, disabled, onPress }: { glyph: string; label: string; disabled: boolean; onPress: () => void }) {
  return <FastPressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled}
    onPress={onPress} style={[styles.pageControl, disabled && styles.disabledControl]}>
    <Text style={styles.pageGlyph}>{glyph}</Text>
  </FastPressable>;
}

const movementSections = [
  { direction: 'incoming', title: 'Поставки', types: [
    ['purchase', 'Поставка'], ['inventory', 'Инвентаризация'], ['processing', 'Переработка'],
  ] },
  { direction: 'outgoing', title: 'Расход', types: [
    ['order', 'Продажи'], ['writeoff', 'Ручное списание'], ['production', 'Производство'],
    ['inventory', 'Инвентаризация'], ['processing', 'Переработка'],
  ] },
] as const;

function Detail({ row, warehouseId, warehouseIds, from, to, onOpenJournal, onOpenSource }: {
  row: WarehouseMovementSummaryRow; warehouseId?: string; warehouseIds?: string[]; from?: string; to?: string;
  onOpenJournal: () => void;
  onOpenSource: (row: WarehouseReportMovementRow) => void;
}) {
  const [open, setOpen] = useState({ incoming: true, outgoing: true });
  const [documents, setDocuments] = useState(false);
  // Phones: blocks instead of the table scrolled sideways.
  const cards = useRecordCards();
  const report = useWarehouseReport({ view: 'movements', warehouseId, warehouseIds, ingredientId: row.ingredientId, from, to, page: 1, pageSize: detailPageSize });
  if (report.isPending) return <View style={styles.detail} accessibilityLabel="Загрузка движений"><ActivityIndicator /></View>;
  if (report.isError) return <View style={styles.detail} accessibilityRole="alert">
    <Text style={styles.error}>{apiError(report.error)}</Text>
    <FastPressable accessibilityRole="button" style={styles.linkControl} onPress={() => void report.refetch()}>
      <Text style={styles.linkText} translate>Повторить загрузку</Text>
    </FastPressable>
  </View>;
  const groupsKnown = !!report.data.movementGroups;
  return <View style={styles.detail}>
    {groupsKnown ? <View style={styles.detailTable} accessibilityLabel={`Сводка движения: ${row.name}`}>
    <View style={styles.detailRow}>
      <Text style={[styles.tableHeading, styles.documentName]} translate>Тип</Text>
      <Text style={[styles.tableHeading, styles.groupQuantity]} translate>Количество</Text>
      <Text style={[styles.tableHeading, styles.groupCost]} translate accessibilityHint="Средняя себестоимость за единицу">Себестоимость</Text>
    </View>
    {movementSections.map(({ direction, title, types }) => {
      const groups = (report.data.movementGroups ?? []).filter((group) => group.direction === direction);
      const known = new Set<string>(types.map(([type]) => type));
      const rows = [
        ...types.map(([type, label]) => ({ type, label, group: groups.find((group) => group.sourceType === type) })),
        ...groups.filter((group) => !known.has(group.sourceType)).map((group) => ({
          type: group.sourceType, group,
          label: direction === 'incoming' && group.sourceType === 'order' ? 'Возврат продажи'
            : direction === 'outgoing' && group.sourceType === 'purchase' ? 'Отмена поставки' : group.label,
        })),
      ];
      return <Fragment key={direction}>
        <FastPressable accessibilityRole="button" accessibilityState={{ expanded: open[direction] }}
          onPress={() => setOpen((current) => ({ ...current, [direction]: !current[direction] }))} style={styles.groupHeading}>
          <PwaIcon name={open[direction] ? 'chevronDown' : 'chevronRight'} size={16} color={colors.textMuted} />
          <Text translate style={styles.label}>{title}</Text>
        </FastPressable>
        {open[direction] && rows.map(({ type, label, group }) => (
          <View key={type} style={styles.detailRow}>
            <Text translate style={[styles.body, styles.documentName]}>{label}</Text>
            <Text style={[styles.body, styles.groupQuantity]}>{group ? qty(group.quantity, group.unit) : '—'}</Text>
            <Text style={[styles.body, styles.groupCost]}>{group ? price(group.averageCost) : '—'}</Text>
          </View>
        ))}
      </Fragment>;
    })}
    </View> : null}
    <View style={styles.journalActions}>
      <FastPressable accessibilityRole="button" accessibilityState={{ expanded: documents }}
        style={styles.linkControl} onPress={() => setDocuments(!documents)}>
        <PwaIcon name={documents ? 'chevronDown' : 'chevronRight'} size={14} color={colors.primary} />
        <Text style={styles.linkText}><Text translate>Документы</Text>{` · ${report.data.totalRows}`}</Text>
      </FastPressable>
      <FastPressable accessibilityRole="button" style={styles.linkControl} onPress={onOpenJournal}>
        <Text style={styles.linkText} translate>Открыть журнал</Text>
      </FastPressable>
    </View>
    {(documents || !groupsKnown) && <>
      {report.data.rows.length > 0 && cards ? <View accessibilityLabel={`Документы движения: ${row.name}`}>
        {report.data.rows.map((movement, index) => <RecordCard key={movement.id} first={index === 0}
          title={<MovementSourceLink movement={movement} fallback="" onOpen={() => onOpenSource(movement)} />}>
          <RecordMetric label="Дата" value={movement.createdAt ? warehouseTimeDisplay(movement.createdAt) : '—'} wide />
          <RecordMetric label="Количество" value={qty(movement.quantity, movement.unit)} />
          <RecordMetric label="Сумма" value={price(movement.totalCost)} />
        </RecordCard>)}
      </View> : report.data.rows.length > 0 ? <ScrollView horizontal keyboardShouldPersistTaps="handled">
        <View style={styles.documentTable} accessibilityLabel={`Документы движения: ${row.name}`}>
          <View style={styles.detailRow}>
            <Text style={[styles.tableHeading, styles.documentDate]} translate>Дата</Text>
            <Text style={[styles.tableHeading, styles.documentName]} translate>Документ</Text>
            <Text style={[styles.tableHeading, styles.groupQuantity]} translate>Количество</Text>
            <Text style={[styles.tableHeading, styles.groupCost]} translate>Сумма</Text>
          </View>
          {report.data.rows.map((movement) => <View key={movement.id} style={styles.detailRow}>
            <Text style={[styles.body, styles.documentDate]}>{movement.createdAt ? warehouseTimeDisplay(movement.createdAt) : '—'}</Text>
            <View style={styles.documentName}>
              <MovementSourceLink movement={movement} fallback="" onOpen={() => onOpenSource(movement)} />
            </View>
            <Text style={[styles.body, styles.groupQuantity]}>{qty(movement.quantity, movement.unit)}</Text>
            <Text style={[styles.body, styles.groupCost]}>{price(movement.totalCost)}</Text>
          </View>)}
        </View>
      </ScrollView> : <Text style={styles.muted} translate>За этот период движений нет.</Text>}
    </>}
    {documents && report.data.totalRows > detailPageSize ? <Text style={styles.muted}>
      <Text translate>Показаны последние</Text> {detailPageSize} <Text translate>из</Text> {report.data.totalRows}. <Text translate>Полный список — по ссылке выше.</Text>
    </Text> : null}
  </View>;
}

export function WarehouseMovementReport({ warehouseId, locations = [] }: {
  warehouseId?: string; locations?: WarehouseLocation[];
}) {
  const { width } = useWindowDimensions();
  const wide = width >= 1024;
  const { canAction } = usePermissions();
  const [search, setSearch] = useState('');
  const [period, setPeriod] = useState<WarehousePeriod>('week');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const [kinds, setKinds] = useState<WarehouseItemKind[]>([]);
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [warehouses, setWarehouses] = useState<string[]>(() => warehouseId ? [warehouseId] : []);
  const [columns, setColumns] = useColumnPreference('warehouse-movements', defaultColumns);
  const [savedWidths, saveWidths] = useColumnPreference('warehouse-movement-widths', defaultWidths);
  const [resizing, setResizing] = useState<{ column: string; width: number }>();
  const [movement, setMovement] = useState<'' | 'true' | 'false'>('');
  const [nameCondition, setNameCondition] = useState<NameCondition | ''>('');
  const [nameValue, setNameValue] = useState('');
  const [sort, setSort] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState<string[]>([]);
  const [journal, setJournal] = useState<WarehouseMovementSummaryRow | null>(null);
  const [source, setSource] = useState<WarehouseReportMovementRow | null>(null);
  const now = new Date();
  const today = warehouseLocalTime(now).date;
  const range = warehouseReportRange(period, now, custom);
  const rangeReady = period !== 'custom' || (isAllowedDate(custom.from, undefined, custom.to) && isAllowedDate(custom.to, custom.from, today));
  const catalogue = useIngredients('', warehouseId);
  const categories = [...new Set((catalogue.data ?? []).map((item) => item.category).filter((name): name is string => !!name))].sort((a, b) => a.localeCompare(b, 'ru'));
  const scope = { warehouseId: warehouses.length === 1 ? warehouses[0] : undefined,
    warehouseIds: warehouses.length > 1 ? warehouses : undefined };
  const filters: WarehouseReportFilter<'movement_summary'> = {
    view: 'movement_summary', ...scope, ...range, search: search.trim() || undefined,
    kinds,
    categories: selectedCategories, onlyWithMovement: movement === 'true', nameSort: sort,
    nameCondition: nameCondition || undefined,
    nameValue: nameCondition && nameCondition !== 'empty' && nameCondition !== 'notEmpty' ? nameValue.trim() || undefined : undefined,
  };
  const report = useWarehouseReport({ ...filters, page, pageSize: summaryPageSize }, rangeReady);
  // PWA WarehouseMovementSummary renders the chosen columns in the saved order, «Тип» included.
  const visibleMetrics = columns.flatMap((key) => key === 'kind'
    ? [{ value: 'kind', label: 'Тип', kind: true, get: (row: WarehouseMovementSummaryRow) => kindLabels[row.kind] ?? row.kind }]
    : metrics.filter(({ value }) => value === key).map((metric) => ({ ...metric, kind: false })));
  const storedWidths = new Map(savedWidths.map((entry) => { const [column, value] = entry.split(':'); return [column, Number(value)]; }));
  function widthFor(column: string) {
    if (resizing?.column === column) return resizing.width;
    const saved = storedWidths.get(column);
    if (saved != null && Number.isFinite(saved) && saved >= minWidth(column) && saved <= maxWidth) return saved;
    return column === 'name' ? 205 : column === 'kind' ? 105 : 110;
  }
  function resizeHandle(column: string, label: string) {
    if (!columns.length) return null;
    return <MovementColumnHandle column={column} label={label} width={widthFor(column)}
      onResize={(width) => setResizing({ column, width })} onCancel={() => setResizing(undefined)}
      onSave={(width) => { saveWidths([...savedWidths.filter((entry) => !entry.startsWith(column + ':')), column + ':' + width]); setResizing(undefined); }} />;
  }
  function refreshFilters() { setPage(1); setExpanded([]); }
  function changePeriod(preset: WarehousePeriod, from = '', to = '') {
    setPeriod(preset);
    setCustom({ from, to });
    refreshFilters();
  }
  const periodFilter = <ReportPeriodFilter preset={period} today={today} range={{ dateFrom: range.from, dateTo: range.to }}
    onPreset={changePeriod} onRange={(from, to) => changePeriod('custom', from, to)} />;
  const nameFilter = <View style={styles.filters}>
    <Select title="Условие по названию" placeholder="По названию" value={nameCondition}
      options={[{ value: '', label: 'По названию' }, ...nameConditions]} style={styles.compactControl}
      onChange={(value) => { setNameCondition(value); if (!value) setNameValue(''); refreshFilters(); }} />
    {nameCondition && nameCondition !== 'empty' && nameCondition !== 'notEmpty' ? <TextInput accessibilityLabel="Значение названия"
      placeholder="Введите название" value={nameValue} maxLength={160} style={styles.conditionInput}
      onChangeText={(value) => { setNameValue(value); refreshFilters(); }} /> : null}
  </View>;

  return <View accessibilityLabel="Отчёт по движению продуктов"><Card style={styles.report}>
    <WorkspaceHeaderActions>
      <WarehouseColumnButton columns={['name', ...columns]} available={['name', ...availableColumns]} resetColumns={['name', ...defaultColumns]}
        label={(key) => columnOptions.find(({ value }) => value === key)?.label ?? 'Название'}
        onChange={(keys) => setColumns(keys.filter((key) => key !== 'name'))} onReset={() => saveWidths([])} />
      {canAction('exportReports') ? <WarehouseWorkbook iconOnly label="Экспорт в Excel"
        url={movementWorkbookUrl(filters, ['name', ...columns])}
        filename={range.from && range.to ? `Движение-продуктов-${range.from}-${range.to}.xlsx` : 'Движение-продуктов.xlsx'}
        disabled={!rangeReady} /> : null}
    </WorkspaceHeaderActions>
    <View style={styles.toolbar}>
      <View style={styles.filters}>
        <WarehouseFilters view="movement" filters={[
          { key: 'period', label: 'Период', defaultVisible: true, control: periodFilter,
            clear: period === 'week' ? undefined : () => changePeriod('week') },
          { key: 'warehouse', label: 'Склад', defaultVisible: true, clear: warehouses.length ? () => { setWarehouses([]); refreshFilters(); } : undefined,
            control: <WarehouseMultiSelect label="Склад" value={warehouses} style={styles.compactControl}
              options={locations.map(({ id, name }) => ({ value: id, label: name, translate: false }))}
              onChange={(value) => { setWarehouses(value); refreshFilters(); }} /> },
          { key: 'kind', label: 'Тип', clear: kinds.length ? () => { setKinds([]); refreshFilters(); } : undefined,
            control: <WarehouseMultiSelect label="Тип" value={kinds} options={kindOptions} style={styles.compactControl}
              onChange={(value) => { setKinds(value); refreshFilters(); }} /> },
          { key: 'category', label: 'Категория', clear: selectedCategories.length ? () => { setSelectedCategories([]); refreshFilters(); } : undefined,
            control: <WarehouseMultiSelect label="Категория" value={selectedCategories} style={styles.compactControl}
              options={categories.map((value) => ({ value, label: value, translate: false }))}
              onChange={(value) => { setSelectedCategories(value); refreshFilters(); }} /> },
          { key: 'movement', label: 'Движение продуктов', clear: movement ? () => { setMovement(''); refreshFilters(); } : undefined,
            control: <Select title="Движение продуктов" placeholder="Движение продуктов" value={movement} options={movementOptions}
              style={{ ...styles.compactControl, width: movement ? 254 : 167 }}
              onChange={(value) => { setMovement(value); refreshFilters(); }} /> },
          { key: 'name', label: 'По названию', clear: nameCondition ? () => { setNameCondition(''); setNameValue(''); refreshFilters(); } : undefined,
            control: nameFilter },
        ]} />
      </View>
      <View style={styles.searchRow}>
        <View style={styles.search}>
          <PwaIcon name="search" size={16} color={colors.textMuted} />
          <TextInput accessibilityLabel="Поиск продукта в движении" placeholder="Поиск…" value={search} maxLength={160}
            style={styles.searchInput} onChangeText={(value) => { setSearch(value); refreshFilters(); }} />
          {search ? <FastPressable accessibilityRole="button" accessibilityLabel="Очистить поиск" onPress={() => { setSearch(''); refreshFilters(); }} style={styles.clearSearch}>
            <PwaIcon name="close" size={14} color={colors.textMuted} />
          </FastPressable> : null}
        </View>
        {!wide ? <FastPressable accessibilityRole="button" style={styles.linkControl}
          onPress={() => { setSort(sort === 'asc' ? 'desc' : 'asc'); refreshFilters(); }}>
          <Text style={styles.linkText}>Название {sort === 'asc' ? '↑' : '↓'}</Text>
        </FastPressable> : null}
      </View>
      {(search || period !== 'week' || kinds.length > 0 || selectedCategories.length > 0 || warehouses.length > 0 || movement || nameCondition || sort !== 'asc' || columns.join(',') !== defaultColumns.join(',') || savedWidths.length > 0) && (
        <FastPressable accessibilityRole="button" style={[styles.linkControl, styles.reset]} onPress={() => {
          setSearch(''); setPeriod('week'); setCustom({ from: '', to: '' }); setKinds([]); setSelectedCategories([]); setWarehouses([]);
          setMovement(''); setNameCondition(''); setNameValue(''); setSort('asc'); setColumns(defaultColumns); saveWidths([]); refreshFilters();
        }}>
          <Text style={styles.linkText} translate>Сбросить всё</Text>
        </FastPressable>
      )}
    </View>
    {!rangeReady ? <Text style={[styles.muted, styles.empty]} translate>Укажите начало и конец периода.</Text>
      : report.isPending ? <View style={styles.empty}><ActivityIndicator color={colors.primary} /></View>
      : report.isError ? <View style={styles.detail} accessibilityRole="alert">
        <Text style={styles.error}>{apiError(report.error)}</Text>
        <FastPressable accessibilityRole="button" style={styles.linkControl} onPress={() => void report.refetch()}>
          <Text style={styles.linkText} translate>Повторить загрузку</Text>
        </FastPressable>
      </View> : <>
        <ScrollView horizontal={wide} scrollEnabled={wide && !resizing}>
          <View style={wide ? [styles.wideTable, { width: ['name', ...columns].reduce((total, column) => total + widthFor(column), 0) }] : styles.narrowTable}>
            {wide && <View style={[styles.headers, styles.tableHeader]}>
              <View style={[styles.headerCell, { width: widthFor('name') }]}>
                <FastPressable accessibilityRole="button" style={styles.name}
                  accessibilityLabel={sort === 'asc' ? 'Сортировать по названию по убыванию' : 'Сортировать по названию по возрастанию'}
                  onPress={() => { setSort(sort === 'asc' ? 'desc' : 'asc'); refreshFilters(); }}>
                  <Text style={styles.tableHeading}>Название {sort === 'asc' ? '↑' : '↓'}</Text>
                </FastPressable>
                {resizeHandle('name', 'Название')}
              </View>
              {visibleMetrics.map(({ value, label, kind }) => <View key={value} style={[styles.headerCell, { width: widthFor(value) }]}>
                <Text numberOfLines={2} style={[!kind && styles.metric, styles.tableHeading]} translate>{label}</Text>
                {resizeHandle(value, label)}
              </View>)}
            </View>}
            {report.data.rows.map((row) => <View key={row.id} style={wide ? undefined : styles.article}>
              <FastPressable accessibilityRole="button" accessibilityState={{ expanded: expanded.includes(row.id) }} accessibilityLabel={row.name}
                onPress={() => setExpanded((current) => current.includes(row.id) ? current.filter((id) => id !== row.id) : [...current, row.id])} style={wide ? styles.record : styles.articleTitle}>
                <View style={wide ? styles.headers : styles.group}>
                  <View style={[styles.group, wide ? [styles.name, { width: widthFor('name') }] : styles.documentName,
                    wide && expanded.includes(row.id) && styles.expandedName]}>
                    <PwaIcon name={expanded.includes(row.id) ? 'chevronDown' : 'chevronRight'} size={16} color={colors.textMuted} />
                    <Text numberOfLines={1} style={[styles.label, styles.documentName]}>{row.name}</Text>
                  </View>
                  {wide && visibleMetrics.map(({ value, get, kind }) => <Text key={value} style={[!kind && styles.metric, styles.body, { width: widthFor(value) }]}
                    translate={kind || get(row) === 'Требует сверки'}>{get(row)}</Text>)}
                </View>
              </FastPressable>
              {!wide && visibleMetrics.length > 0 ? <View style={styles.cardMetrics}>
                {visibleMetrics.map(({ label, get, kind }) => <View key={label} style={styles.pair}>
                  <Text style={styles.muted} translate>{label}</Text>
                  <Text style={styles.figure} translate={kind || get(row) === 'Требует сверки'}>{get(row)}</Text>
                </View>)}
              </View> : null}
              {expanded.includes(row.id) && <Detail key={`${row.id}:${range.from}:${range.to}`} row={row} {...scope} {...range}
                onOpenJournal={() => setJournal(row)} onOpenSource={setSource} />}
            </View>)}
            {wide ? <View style={[styles.headers, styles.tableFooter]}>
              <Text style={[styles.figure, styles.name, { width: widthFor('name') }]} translate>Всего</Text>
              {visibleMetrics.map(({ value }) => <Text key={value} style={[styles.figure, styles.metric, { width: widthFor(value) }]}>
                {totalColumn(value) ? price(report.data[value]) : ''}
              </Text>)}
            </View> : null}
            {!report.data.rows.length && <Text style={[styles.muted, styles.empty]} translate>По выбранным условиям продуктов нет.</Text>}
          </View>
        </ScrollView>
        {/* PWA WarehouseMovementSummary: the compact totals follow the chosen column order. */}
        {!wide && columns.filter(totalColumn).map((key) => <View key={key} style={styles.total}>
          <Text style={styles.figure} translate>{columnOptions.find(({ value }) => value === key)?.label}</Text>
          <Text style={styles.figure}>{price(report.data[key])}</Text>
        </View>)}
        {report.data.totalValuationAdjustment !== 0 && <Text style={[styles.muted, styles.adjustment]}>Корректировка оценки: {price(report.data.totalValuationAdjustment)}</Text>}
        <Pages page={page} total={report.data.totalRows} pageSize={summaryPageSize} onChange={(value) => { setPage(value); setExpanded([]); }} />
      </>}
    {journal && <WarehouseMovementJournal ingredientId={journal.ingredientId} ingredientName={journal.name}
      {...scope} locations={locations} initialPeriod={period} initialCustom={custom} onClose={() => setJournal(null)} />}
    {source && <MovementSourcePage movement={source} locations={locations} onClose={() => setSource(null)} />}
  </Card></View>;
}

const styles = StyleSheet.create({
  report: { padding: 0, overflow: 'hidden', elevation: 0, shadowOpacity: 0 },
  toolbar: { padding: spacing.md, gap: spacing.sm },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  search: { flex: 1, height: 34, borderWidth: 1, borderColor: colors.border, borderRadius: radius.pill, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 6 },
  searchInput: { flex: 1, minWidth: 0, height: '100%', padding: 0, fontSize: 14 },
  clearSearch: { width: 22, height: 28, alignItems: 'center', justifyContent: 'center' },
  filters: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  compactControl: { height: 34, maxWidth: '100%', borderRadius: 4, paddingHorizontal: 8, gap: 6 },
  conditionInput: { flex: 1, minWidth: 110, height: 34, borderColor: colors.border, borderWidth: 1, borderRadius: 4, paddingHorizontal: 8, paddingVertical: 0, fontSize: 14 },
  group: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  groupQuantity: { width: '25%', textAlign: 'right', fontVariant: ['tabular-nums'] },
  groupCost: { width: '31%', textAlign: 'right', fontVariant: ['tabular-nums'] },
  groupHeading: { minHeight: 42, paddingHorizontal: spacing.sm, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.background, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  detailTable: { backgroundColor: colors.card, borderColor: colors.border, borderWidth: StyleSheet.hairlineWidth },
  detailRow: { flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: 5, paddingHorizontal: 8, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  tableHeading: { color: colors.textMuted, fontSize: 12, fontWeight: '500' },
  documentTable: { width: 640, borderRadius: radius.sm, overflow: 'hidden', backgroundColor: colors.card },
  documentDate: { width: 142 },
  headers: { flexDirection: 'row', alignItems: 'center' },
  tableHeader: { minHeight: 48, backgroundColor: colors.background },
  tableFooter: { minHeight: 48, backgroundColor: colors.background, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  wideTable: { width: 1190 },
  narrowTable: { flex: 1, width: '100%' },
  name: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  expandedName: { backgroundColor: '#F1F6FF' },
  metric: { textAlign: 'right', paddingHorizontal: spacing.sm, fontVariant: ['tabular-nums'] },
  headerCell: { minHeight: 48, justifyContent: 'center', paddingRight: spacing.sm },
  resizeHandle: { position: 'absolute', right: 0, top: 0, bottom: 0, width: 18, alignItems: 'flex-end', justifyContent: 'center' },
  resizeLine: { height: 24, width: 1, backgroundColor: colors.border },
  record: { minHeight: 48, justifyContent: 'center', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  article: { padding: spacing.lg, gap: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  articleTitle: { minHeight: 24, justifyContent: 'center' },
  label: { color: colors.textPrimary, fontSize: 14, fontWeight: '500' },
  body: { color: colors.textPrimary, fontSize: 13 },
  figure: { color: colors.textPrimary, fontSize: 14, fontWeight: '500', fontVariant: ['tabular-nums'] },
  muted: { color: colors.textMuted, fontSize: 12 },
  error: { color: colors.danger, fontSize: 13 },
  cardMetrics: { flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing.md },
  pair: { width: '50%', paddingRight: spacing.sm },
  detail: { gap: spacing.sm, backgroundColor: colors.slate100, padding: spacing.sm },
  documentName: { flex: 1, minWidth: 0 },
  journalActions: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
  linkControl: { minHeight: 32, flexDirection: 'row', alignItems: 'center', gap: 4 },
  linkText: { color: colors.primary, fontSize: 13 },
  reset: { alignSelf: 'flex-start', minHeight: 28 },
  total: { padding: spacing.lg, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  adjustment: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  empty: { padding: spacing.xl, textAlign: 'center', alignItems: 'center' },
  pagination: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', alignItems: 'center', gap: 6, paddingVertical: spacing.sm, paddingHorizontal: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  pageControl: { minWidth: 32, minHeight: 34, alignItems: 'center', justifyContent: 'center' },
  disabledControl: { opacity: 0.4 },
  pageGlyph: { color: colors.textSecondary, fontSize: 18 },
});
