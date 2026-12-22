import { ActivityIndicator, ScrollView, View } from '@/components/themed';
import React, { useMemo, useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { Text } from '@/components/typography';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { Button } from '@/components/ui';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import {
  useWaiterOrdersReport, type StaffMember, type StaffReportCheck, type StaffReportWaiter, type WaiterOrdersReportItem,
} from '@/services/api/admin';
import { usePrepStations } from '@/services/api/prepStations';
import { useColumnPreference } from '@/hooks/useColumnPreference';
import { usePermissions } from '@/hooks/usePermissions';
import { useNotifications } from '@/store/notifications';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { colors, spacing } from '@/theme';
import { AdminLoadingSkeleton } from './AdminLoadingSkeleton';
import { RecordCard, RecordMetric, RecordSort, useRecordCards } from './RecordCards';
import { displayOrderNumber, money } from '@/utils/format';
import { warehouseLocalTime } from '@/utils/warehouseTiming';
import { WarehouseDirectorySearch } from './WarehouseDirectoryTable';
import { ReorderableColumnMenu } from './ColumnPopover';
import { ReportPeriodFilter, reportPeriodRange, type ReportPeriodPreset } from './ReportPeriodFilter';
import { ToolButton, WorkspaceHeaderActions } from './WorkspaceHeader';
import { printTableReport } from './MenuWorkspaceUi';
import { shareCsvText } from './print';
import {
  activeReportSort, checkColumns, dayLabel, DEFAULT_REPORT_SORT, DISH_COLUMNS, dishCell, dishColumnLabel, dishesReportOutput, dishTotalCell,
  durationLabel, formatReportValue, REPORT_COLUMN_PREFERENCES, shownColumnKeys, shownColumns,
  itemColumns, PAYMENT_LABELS, REPORT_VIEWS, reportCsv, reportMatches, reportSum, reportTotalCell, resolveWaiterReportColumns,
  sortReportRows, summaryReportOutput, summarySections, tableReportOutput, tallyColumns, timeRows, WAITER_REPORT_COLUMNS,
  waiterColumns, waiterReportCategories,
  type CategoryTotal, type DishColumn, type ReportColumn, type ReportColumnView, type ReportOutput, type ReportSection, type ReportSort, type ReportTableView,
  type ReportView, type TimeRow, type WaiterReportColumn,
} from './waiter-orders-report';

const defaults = [...WAITER_REPORT_COLUMNS];
const views = REPORT_VIEWS.map(({ key, label }) => ({ key, label }));
const emptyItems: WaiterOrdersReportItem[] = [];
const emptyWaiters: StaffReportWaiter[] = [];
const emptyChecks: StaffReportCheck[] = [];
const NO_PAID_ORDERS = 'За выбранный период оплаченных заказов нет';
const NO_PERIOD_DATA = 'Нет данных за период';

/**
 * The detailed report on the staff (PWA pages/WaiterOrdersReport.tsx): the money of a period as the cashier's report
 * of the register shows it, every employee with their checks, every check, every sold line, and the same money by
 * dish, day and hour.
 */
export function WaiterOrdersReport({ staff, staffLoading = false }: { staff: Pick<StaffMember, 'id' | 'name' | 'role'>[]; staffLoading?: boolean }) {
  const t = useT();
  const { canAction } = usePermissions();
  const { stations } = usePrepStations();
  const push = useNotifications((s) => s.push);
  const today = warehouseLocalTime().date;
  const [period, setPeriod] = useState<ReportPeriodPreset>('today');
  const [custom, setCustom] = useState({ from: today, to: today });
  const { dateFrom: from = today, dateTo: to = today } = reportPeriodRange(period, today, custom.from, custom.to);
  const [view, setView] = useState<ReportView>('summary');
  const [search, setSearch] = useState('');
  const [payment, setPayment] = useState('');
  const [sorts, setSorts] = useState(DEFAULT_REPORT_SORT);
  const [closedCategories, setClosedCategories] = useState<string[]>([]);
  const [saved, saveColumns] = useColumnPreference<string>('waiter-orders-report', defaults);
  const itemColumnKeys = [...new Set<WaiterReportColumn>(['dishName', ...resolveWaiterReportColumns(saved)])];
  const [waiterId, setWaiterId] = useState('');
  const [outputting, setOutputting] = useState<'csv' | 'print' | null>(null);
  // «Все сотрудники» plus every employee except the owner.
  const options = useMemo(() => [
    { value: 'all', label: 'Все сотрудники' },
    ...staff.filter((member) => member.role !== 'OWNER').map((member) => ({ value: member.id, label: member.name, translate: false })),
  ], [staff]);
  const selectedId = staffLoading ? '' : options.some((option) => option.value === waiterId) ? waiterId : 'all';
  const q = useWaiterOrdersReport(selectedId, from, to);
  const data = q.data;
  const query = search.trim();
  // Phones: blocks instead of tables scrolled sideways.
  const cards = useRecordCards();
  const wide = useWindowDimensions().width >= 1100;

  const revenue = data?.totals.revenue ?? 0;
  const waiterCols = useMemo(() => waiterColumns(data?.waiters), [data?.waiters]);
  const checkCols = useMemo(() => checkColumns(t), [t]);
  const itemCols = itemColumns(itemColumnKeys);
  const dayCols = tallyColumns('День', revenue);
  const hourCols = tallyColumns('Час', revenue);
  // Every table keeps its own choice of columns («Позиции заказов» under the key it always had).
  const allColumns: Record<ReportColumnView, { key: string; label: string }[]> = {
    waiters: waiterCols, checks: checkCols, items: itemColumns(WAITER_REPORT_COLUMNS), dishes: [...DISH_COLUMNS], days: dayCols, hours: hourCols,
  };
  const keysOf = (name: ReportColumnView) => allColumns[name].map(({ key }) => key);
  const [savedWaiters, saveWaiters] = useColumnPreference<string>(REPORT_COLUMN_PREFERENCES.waiters, keysOf('waiters'));
  const [savedChecks, saveChecks] = useColumnPreference<string>(REPORT_COLUMN_PREFERENCES.checks, keysOf('checks'));
  const [savedDishes, saveDishes] = useColumnPreference<string>(REPORT_COLUMN_PREFERENCES.dishes, keysOf('dishes'));
  const [savedDays, saveDays] = useColumnPreference<string>(REPORT_COLUMN_PREFERENCES.days, keysOf('days'));
  const [savedHours, saveHours] = useColumnPreference<string>(REPORT_COLUMN_PREFERENCES.hours, keysOf('hours'));
  const dishKeys = shownColumnKeys<DishColumn>(savedDishes, DISH_COLUMNS.map(({ key }) => key));
  // What the columns button edits on the open tab.
  const columnChoice: Record<ReportColumnView, { shown: string[]; save: (keys: string[]) => void }> = {
    waiters: { shown: shownColumnKeys(savedWaiters, keysOf('waiters')), save: saveWaiters },
    checks: { shown: shownColumnKeys(savedChecks, keysOf('checks')), save: saveChecks },
    items: { shown: itemColumnKeys, save: saveColumns },
    dishes: { shown: dishKeys, save: saveDishes },
    days: { shown: shownColumnKeys(savedDays, keysOf('days')), save: saveDays },
    hours: { shown: shownColumnKeys(savedHours, keysOf('hours')), save: saveHours },
  };
  // One table per view: its columns and the rows that pass the search and the filters.
  const tables = {
    waiters: { columns: shownColumns(savedWaiters, waiterCols), rows: (data?.waiters ?? emptyWaiters).filter((row) => reportMatches(search, row.name)),
      id: (row: StaffReportWaiter) => row.id, empty: NO_PAID_ORDERS },
    checks: { columns: shownColumns(savedChecks, checkCols), id: (row: StaffReportCheck) => row.id, empty: NO_PAID_ORDERS,
      rows: (data?.orders ?? emptyChecks).filter((row) => (!payment || row.method === payment)
        && reportMatches(search, displayOrderNumber(row.orderNumber), row.waiterName, row.tableNumber)) },
    items: { columns: itemCols, id: (row: WaiterOrdersReportItem) => row.id, empty: NO_PAID_ORDERS,
      rows: (data?.items ?? emptyItems).filter((row) => reportMatches(search, row.dishName, row.categoryName, row.waiterName ?? '',
        displayOrderNumber(row.orderNumber), row.tableNumber)) },
    days: { columns: shownColumns(savedDays, dayCols), rows: timeRows(data?.days ?? [], revenue), id: (row: TimeRow) => row.id, empty: NO_PERIOD_DATA },
    hours: { columns: shownColumns(savedHours, hourCols), rows: timeRows(data?.hours ?? [], revenue), id: (row: TimeRow) => row.id, empty: NO_PERIOD_DATA },
  };
  const categories = useMemo(() => waiterReportCategories(data?.items ?? emptyItems, search), [data?.items, search]);
  const dishesQuantity = reportSum(categories, (row) => row.quantity);
  const dishesAmount = reportSum(categories, (row) => row.amount);

  const sections = data ? summarySections(data, t, stations) : [];
  const table = view === 'summary' || view === 'dishes' ? null : tables[view];
  const hasOutput = !!data && (view === 'summary' ? true : view === 'dishes' ? categories.length > 0 : !!table?.rows.length);
  const searchable = view === 'waiters' || view === 'checks' || view === 'items' || view === 'dishes';
  const viewLabel = t(REPORT_VIEWS.find(({ key }) => key === view)!.label);
  const selectable = new Set(options.map(({ value }) => value));
  const resettable = !!search || !!payment || selectedId !== 'all';

  async function output(target: 'csv' | 'print') {
    if (!data || !hasOutput || outputting) return;
    setOutputting(target);
    try {
      const csv = target === 'csv';
      let report: ReportOutput;
      if (view === 'summary') report = summaryReportOutput(data, t, stations, csv);
      else if (view === 'dishes') report = dishesReportOutput(categories, csv, t, dishKeys);
      else if (view === 'waiters') report = tableReportOutput(tables.waiters.columns, tables.waiters.rows, sorts.waiters, csv, t);
      else if (view === 'checks') report = tableReportOutput(tables.checks.columns, tables.checks.rows, sorts.checks, csv, t);
      else if (view === 'items') report = tableReportOutput(tables.items.columns, tables.items.rows, sorts.items, csv, t);
      else report = tableReportOutput(tables[view].columns, tables[view].rows, sorts[view], csv, t);
      const title = `${t('Отчёт по сотрудникам')} · ${viewLabel}`;
      const dates = from === to ? dayLabel(to) : `${dayLabel(from)} — ${dayLabel(to)}`;
      if (csv) await shareCsvText(`${title} ${from} — ${to}`, reportCsv(report.headings, report.rows));
      else await printTableReport(title, `${data.waiter.id === 'all' ? t(data.waiter.name) : data.waiter.name} · ${dates}`, report.headings, report.rows);
    } catch (error) { push({ message: apiError(error), type: 'error', at: new Date().toISOString() }); }
    finally { setOutputting(null); }
  }

  const setSort = (name: ReportTableView, key: string) => setSorts((current) => ({
    ...current, [name]: { key, descending: current[name].key === key && !current[name].descending },
  }));
  const tableProps = { label: viewLabel, cards };

  // The tab already names the report, so the heading is only announced.
  return <View accessibilityLabel={t('Отчёт по сотрудникам')}>
    <WorkspaceHeaderActions>
      {view !== 'summary' ? <ReorderableColumnMenu key={view} columns={columnChoice[view].shown} available={keysOf(view)} defaults={keysOf(view)}
        label={(key) => allColumns[view].find((column) => column.key === key)?.label ?? key} onChange={columnChoice[view].save} /> : null}
      {canAction('exportReports') ? <ToolButton icon={outputting === 'csv' ? <ActivityIndicator color={colors.primary} />
        : <PwaIcon name="export" size={20} color={colors.primary} />} label="Экспорт CSV" disabled={!hasOutput || !!outputting}
        onPress={() => void output('csv')} /> : null}
      <ToolButton icon={outputting === 'print' ? <ActivityIndicator color={colors.primary} />
        : <PwaIcon name="adminPrinter" size={20} color={colors.primary} />} label="Печать" disabled={!hasOutput || !!outputting}
        onPress={() => void output('print')} />
      <ReportPeriodFilter label="Период отчёта" includeAll={false} preset={period} today={today}
        range={{ dateFrom: from, dateTo: to }} onPreset={setPeriod}
        onRange={(dateFrom, dateTo) => { setCustom({ from: dateFrom, to: dateTo }); setPeriod('custom'); }} />
    </WorkspaceHeaderActions>

    <View style={styles.surface} accessibilityState={{ busy: q.isFetching || staffLoading }}>
      {data ? <View style={styles.figures}>
        {([
          ['Выручка', money(data.totals.revenue)],
          ['Чеков', String(data.totals.checks)],
          ['Средний чек', data.totals.checks ? money(data.totals.averageCheck) : '—'],
          ['Блюд', String(data.totals.dishes)],
          ['До оплаты', data.totals.checks ? durationLabel(data.totals.averagePaymentSeconds) : '—'],
          ['Возвраты', money(data.totals.refunded)],
          ['ЗП с заказов', money(data.totals.salary)],
          ['Сейчас открыто', data.open.orders ? `${data.open.orders} · ${money(data.open.amount)}` : '—'],
        ] as const).map(([label, value]) => <View key={label} style={[styles.figure, { width: cards ? '50%' : wide ? '12.5%' : '25%' }]}>
          <Text style={styles.figureLabel} numberOfLines={1} translate>{label}</Text>
          <Text style={styles.figureValue} numberOfLines={1}>{value}</Text>
        </View>)}
      </View> : null}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.views} accessibilityLabel={t('Раздел отчёта')}>
        {views.map(({ key, label }) => <FastPressable key={key} accessibilityRole="button" accessibilityState={{ selected: view === key }}
          onPress={() => setView(key)} style={[styles.view, view === key && styles.viewActive]}>
          <Text style={[styles.viewText, view === key && styles.viewTextActive]} translate>{label}</Text>
        </FastPressable>)}
      </ScrollView>

      <View style={styles.toolbar}>
        {searchable ? <View style={cards ? styles.searchPhone : styles.search}>
          <WarehouseDirectorySearch label="Быстрый поиск" placeholder={t('Быстрый поиск')} value={search} onChange={setSearch} />
        </View> : null}
        <AnchoredSelectScope>
          <Select title="Фильтр по сотруднику" placeholder={staffLoading ? 'Загрузка…' : 'Выберите сотрудника'} searchable disabled={staffLoading}
            value={selectedId} options={options} onChange={setWaiterId} style={styles.select} />
          {view === 'checks' ? <Select title="Оплаты" value={payment} onChange={setPayment} style={styles.paymentSelect}
            options={[{ value: '', label: 'Все оплаты' }, ...Object.entries(PAYMENT_LABELS).map(([value, label]) => ({ value, label }))]} /> : null}
        </AnchoredSelectScope>
        {resettable ? <FastPressable accessibilityRole="button" style={styles.reset}
          onPress={() => { setSearch(''); setPayment(''); setWaiterId('all'); }}>
          <Text style={styles.link} translate>Сбросить всё</Text>
        </FastPressable> : null}
      </View>

      {q.isLoading || staffLoading ? <AdminLoadingSkeleton />
        : !data ? <View style={styles.empty}>
          <Text accessibilityRole="alert" style={{ color: colors.danger }} translate={!q.isError}>
            {q.isError ? apiError(q.error) : 'Не удалось загрузить отчёт'}
          </Text>
          <Button title="Повторить" variant="secondary" size="md" onPress={() => void q.refetch()} />
        </View>
        : view === 'summary' ? <View style={wide ? styles.summaryWide : undefined}>
          {(wide ? [sections.slice(0, 2), sections.slice(2, 4), sections.slice(4)] : [sections]).map((column, index) => (
            <View key={index} style={wide ? [styles.summaryColumn, index > 0 && styles.summaryDivider] : undefined}>
              {column.map((section) => <SummaryTable key={section.title} section={section} cards={cards} />)}
            </View>
          ))}
        </View>
        : view === 'dishes' ? <DishesTable label={viewLabel} cards={cards} columns={dishKeys} categories={categories} quantity={dishesQuantity} amount={dishesAmount}
          filtered={!!query} closed={closedCategories}
          onToggle={(name, open) => setClosedCategories((current) => open ? [...current, name] : current.filter((item) => item !== name))} />
        : view === 'waiters' ? <ReportTable {...tableProps} {...tables.waiters} sort={sorts.waiters} onSort={(key) => setSort('waiters', key)} filtered={!!query}
          onTitle={selectedId === 'all' ? (row) => selectable.has(row.id) ? () => setWaiterId(row.id) : undefined : undefined} />
        : view === 'checks' ? <ReportTable {...tableProps} {...tables.checks} sort={sorts.checks} onSort={(key) => setSort('checks', key)} filtered={!!query || !!payment} />
        : view === 'items' ? <ReportTable {...tableProps} {...tables.items} sort={sorts.items} onSort={(key) => setSort('items', key)} filtered={!!query} />
        : <ReportTable {...tableProps} {...tables[view]} sort={sorts[view]} onSort={(key) => setSort(view, key)} filtered={false} />}
    </View>
  </View>;
}

/** A block of «Сводка»: a small table on tablets; on phones the name with its labelled values under it. */
function SummaryTable({ section: { title, headings, rows, footer }, cards }: { section: ReportSection; cards: boolean }) {
  const pair = headings.length === 2;
  const cell = (index: number) => [styles.summaryCell, index ? styles.right : styles.summaryName];
  return <View>
    <Text style={styles.sectionTitle}>{title}</Text>
    {!rows.length ? <Text style={styles.sectionEmpty} translate>Нет данных</Text>
      : cards && !pair ? <View>
        {rows.map((row, index) => <RecordCard key={row[0]} title={row[0]} first={index === 0}>
          {row.slice(1).map((value, at) => <RecordMetric key={at} label={headings[at + 1]} translateLabel={false} value={value} />)}
        </RecordCard>)}
        {footer ? <RecordCard title={footer[0]}>
          {footer.slice(1).map((value, at) => value ? <RecordMetric key={at} label={headings[at + 1]} translateLabel={false} value={value} /> : null)}
        </RecordCard> : null}
      </View>
      : <View>
        <View style={styles.summaryRow}>{headings.map((heading, index) => (
          <Text key={heading} style={[cell(index), styles.heading]}>{heading}</Text>
        ))}</View>
        {rows.map((row) => <View key={row[0]} style={styles.summaryRow}>
          {row.map((value, index) => <Text key={index} style={cell(index)}>{value}</Text>)}
        </View>)}
        {footer ? <View style={[styles.summaryRow, styles.footerRow]}>
          {footer.map((value, index) => <Text key={index} style={[cell(index), styles.strong]}>{value}</Text>)}
        </View> : null}
      </View>}
  </View>;
}

/** «По блюдам»: categories that open into their dishes, with the quantity, the money and the share of each. */
function DishesTable({ label, cards, columns, categories, quantity, amount, filtered, closed, onToggle }: {
  label: string;
  cards: boolean;
  /** The columns left on screen; the first one is the name. */
  columns: DishColumn[];
  categories: CategoryTotal[];
  quantity: number;
  amount: number;
  filtered: boolean;
  closed: string[];
  onToggle: (name: string, open: boolean) => void;
}) {
  const t = useT();
  if (!categories.length) return <Text style={styles.emptyText} translate>{filtered ? 'Ничего не найдено' : NO_PAID_ORDERS}</Text>;
  const values = columns.slice(1);
  const chevron = (open: boolean) => <PwaIcon name={open ? 'chevronDown' : 'chevronRight'} color={colors.textLight} size={18} />;
  if (cards) return <View accessibilityLabel={label}>
    {categories.map((category, index) => {
      const open = !closed.includes(category.name);
      return <View key={category.name}>
        <RecordCard first={index === 0} onPress={() => onToggle(category.name, open)} accessibilityLabel={category.name}
          title={<View style={styles.categoryTitle}>{chevron(open)}<Text style={styles.cardTitle}>{category.name}</Text></View>}>
          {values.map((key) => <RecordMetric key={key} label={dishColumnLabel(key)} value={dishCell(key, category, amount)} />)}
        </RecordCard>
        {open ? category.dishes.map((dish) => <View key={dish.name} style={styles.dishCard}>
          <Text style={styles.secondary}>{dish.name}</Text>
          <View style={styles.dishMetrics}>
            {values.map((key) => <RecordMetric key={key} label={dishColumnLabel(key)} value={dishCell(key, dish, amount)} />)}
          </View>
        </View>) : null}
      </View>;
    })}
    <RecordCard title={t('Итого')}>
      {values.map((key) => {
        const total = dishTotalCell(key, quantity, amount);
        return total ? <RecordMetric key={key} label={dishColumnLabel(key)} value={total} /> : null;
      })}
    </RecordCard>
  </View>;
  return <View accessibilityLabel={label}>
    <View style={styles.summaryRow}>
      <Text style={[styles.dishName, styles.heading]} translate>Категория и блюдо</Text>
      {values.map((key) => <Text key={key} style={[styles.dishValue, styles.heading]} translate>{dishColumnLabel(key)}</Text>)}
    </View>
    {categories.map((category) => {
      const open = !closed.includes(category.name);
      return <View key={category.name}>
        <FastPressable style={styles.summaryRow} accessibilityRole="button" accessibilityState={{ expanded: open }}
          onPress={() => onToggle(category.name, open)}>
          <View style={styles.categoryCell}>{chevron(open)}<Text style={[styles.cellText, styles.strong]}>{category.name}</Text></View>
          {values.map((key) => <Text key={key} style={[styles.dishValue, styles.strong]}>{dishCell(key, category, amount)}</Text>)}
        </FastPressable>
        {open ? category.dishes.map((dish) => <View key={dish.name} style={styles.summaryRow}>
          <Text style={[styles.dishName, styles.dishIndent]}>{dish.name}</Text>
          {values.map((key) => <Text key={key} style={styles.dishValue}>{dishCell(key, dish, amount)}</Text>)}
        </View>) : null}
      </View>;
    })}
    <View style={[styles.summaryRow, styles.footerRow]}>
      <Text style={[styles.dishName, styles.strong]} translate>Итого</Text>
      {values.map((key) => <Text key={key} style={[styles.dishValue, styles.strong]}>{dishTotalCell(key, quantity, amount)}</Text>)}
    </View>
  </View>;
}

const columnWidth = <Row,>({ kind }: ReportColumn<Row>, index: number) => !index ? 200 : kind === 'time' ? 158 : kind === 'text' ? 130 : 124;
const alignRight = <Row,>({ kind }: ReportColumn<Row>, index: number) => !!index && kind !== 'text' && kind !== 'time';

/** A sortable table with the «Итого» row; on phones every row is a block: the first column on top, the rest under it. */
function ReportTable<Row>({ label, cards, columns, rows, id, sort, onSort, empty, filtered, onTitle }: {
  label: string;
  cards: boolean;
  columns: ReportColumn<Row>[];
  rows: Row[];
  id: (row: Row) => string;
  sort: ReportSort;
  onSort: (key: string) => void;
  empty: string;
  filtered: boolean;
  /** What a press on the row's name does, when it does anything. */
  onTitle?: (row: Row) => (() => void) | undefined;
}) {
  const t = useT();
  const active = activeReportSort(columns, sort);
  const ordered = sortReportRows(rows, columns, active);
  if (!ordered.length) return <Text style={styles.emptyText} translate>{filtered ? 'Ничего не найдено' : empty}</Text>;
  const text = (column: ReportColumn<Row>, row: Row) => formatReportValue(column.kind, column.get(row));
  const name = (row: Row, style: object) => {
    const press = onTitle?.(row);
    const value = text(columns[0], row);
    return press ? <FastPressable accessibilityRole="button" onPress={press}><Text style={[style, styles.link]}>{value}</Text></FastPressable>
      : <Text style={style}>{value}</Text>;
  };
  if (cards) return <View accessibilityLabel={label}>
    <RecordSort columns={columns.map(({ key, label: heading }) => ({ key, label: heading }))} active={active.key}
      descending={active.descending} onSort={onSort} />
    {ordered.map((row) => <RecordCard key={id(row)} title={name(row, styles.cardTitle)}>
      {columns.slice(1).map((column) => <RecordMetric key={column.key} label={column.label} value={text(column, row)} />)}
    </RecordCard>)}
    <RecordCard title={t('Итого')}>
      {columns.map((column, index) => {
        const value = index ? reportTotalCell(column, index, ordered) : '';
        return value ? <RecordMetric key={column.key} label={column.label} value={value} /> : null;
      })}
    </RecordCard>
  </View>;
  return <ScrollView horizontal showsHorizontalScrollIndicator accessibilityLabel={label}><View>
    <View style={styles.tableRow}>{columns.map((column, index) => (
      <FastPressable key={column.key} style={{ width: columnWidth(column, index) }} accessibilityRole="button"
        accessibilityState={{ selected: active.key === column.key }} onPress={() => onSort(column.key)}>
        <Text style={[styles.cell, styles.heading, alignRight(column, index) && styles.right]}>
          {t(column.label)}{active.key === column.key ? active.descending ? ' ↓' : ' ↑' : ''}
        </Text>
      </FastPressable>
    ))}</View>
    {ordered.map((row) => <View key={id(row)} style={styles.tableRow}>
      {columns.map((column, index) => index
        ? <Text key={column.key} style={[styles.cell, { width: columnWidth(column, index) }, alignRight(column, index) && styles.right]}>{text(column, row)}</Text>
        : <View key={column.key} style={{ width: columnWidth(column, index) }}>{name(row, [styles.cell, styles.medium])}</View>)}
    </View>)}
    <View style={[styles.tableRow, styles.footerRow]}>
      {columns.map((column, index) => <Text key={column.key} style={[styles.cell, styles.strong, { width: columnWidth(column, index) },
        alignRight(column, index) && styles.right]}>{index ? reportTotalCell(column, index, ordered) : t('Итого')}</Text>)}
    </View>
  </View></ScrollView>;
}

const styles = StyleSheet.create({
  // PWA .poster-report-surface: one white sheet, rounded at the top, without a frame.
  surface: { borderTopLeftRadius: 16, borderTopRightRadius: 16, overflow: 'hidden', backgroundColor: colors.card },
  figures: { flexDirection: 'row', flexWrap: 'wrap', borderBottomWidth: 1, borderBottomColor: colors.border },
  figure: { gap: 4, paddingHorizontal: 16, paddingVertical: 12, borderColor: colors.border,
    borderLeftWidth: StyleSheet.hairlineWidth, borderTopWidth: StyleSheet.hairlineWidth },
  figureLabel: { color: colors.textMuted, fontSize: 13 },
  figureValue: { color: colors.textPrimary, fontSize: 18, fontWeight: '600', fontVariant: ['tabular-nums'] },
  views: { paddingHorizontal: 12, paddingTop: 12, gap: 4 },
  view: { height: 40, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 12 },
  viewActive: { backgroundColor: colors.primarySoft },
  viewText: { fontSize: 14, fontWeight: '500', color: colors.textSecondary },
  viewTextActive: { color: colors.primary },
  search: { width: 220 },
  searchPhone: { width: '100%' },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, paddingHorizontal: 12, paddingVertical: 8,
    borderBottomWidth: 1, borderBottomColor: colors.border },
  select: { width: 224, maxWidth: '100%', height: 36 },
  paymentSelect: { width: 160, maxWidth: '100%', height: 36 },
  reset: { paddingHorizontal: 8, paddingVertical: 8 },
  link: { color: colors.primary, fontSize: 14, fontWeight: '500' },
  secondary: { color: colors.textSecondary, fontSize: 14 },
  summaryWide: { flexDirection: 'row', alignItems: 'flex-start', paddingBottom: 8 },
  summaryColumn: { flex: 1, minWidth: 0 },
  summaryDivider: { borderLeftWidth: 1, borderLeftColor: colors.border },
  sectionTitle: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 4, color: colors.textPrimary, fontSize: 16, fontWeight: '600' },
  sectionEmpty: { textAlign: 'center', padding: 24, color: colors.textMuted, fontSize: 14 },
  summaryRow: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderColor: colors.border },
  summaryCell: { flex: 1, paddingHorizontal: 16, paddingVertical: 10, fontSize: 14, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  summaryName: { flex: 1.6 },
  tableRow: { flexDirection: 'row', alignItems: 'stretch', borderBottomWidth: 1, borderColor: colors.border },
  footerRow: { backgroundColor: colors.background, borderBottomWidth: 0 },
  cell: { textAlign: 'left', paddingHorizontal: 16, paddingVertical: 12, fontSize: 14, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  cellText: { flexShrink: 1, fontSize: 14, color: colors.textPrimary },
  cardTitle: { flexShrink: 1, color: colors.textPrimary, fontSize: 15, lineHeight: 21, fontWeight: '600' },
  heading: { color: colors.textMuted, fontWeight: '500' },
  right: { textAlign: 'right' },
  medium: { fontWeight: '500' },
  strong: { fontWeight: '600' },
  empty: { padding: 40, alignItems: 'center', gap: spacing.md },
  emptyText: { textAlign: 'center', paddingHorizontal: 16, paddingVertical: 48, color: colors.textMuted, fontSize: 14 },
  categoryCell: { flex: 2.4, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 10 },
  categoryTitle: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dishCard: { paddingLeft: 42, paddingRight: spacing.md, paddingVertical: 10, gap: 6, borderTopWidth: 1, borderTopColor: colors.border },
  dishMetrics: { flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing.sm },
  dishName: { flex: 2.4, paddingHorizontal: 16, paddingVertical: 10, fontSize: 14, color: colors.textSecondary },
  dishIndent: { paddingLeft: 42 },
  dishValue: { flex: 1, paddingHorizontal: 16, paddingVertical: 10, fontSize: 14, color: colors.textPrimary, textAlign: 'right', fontVariant: ['tabular-nums'] },
});
