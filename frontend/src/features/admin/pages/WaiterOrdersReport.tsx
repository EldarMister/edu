import { useMemo, useState, type ReactNode } from 'react';
import { Select } from '@/components/Select';
import { usePreparationStations } from '@/features/kitchen/stations';
import { kindLabel, stationLabel } from '@/features/waiter/reportData';
import { useColumnPreference } from '@/hooks/useColumnPreference';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { displayOrderNumber, money } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { exportCsv, printReport } from '@/lib/report-output';
import { ColumnButton } from '../components/ColumnControl';
import { IconExport, IconPrinter } from '../components/icons';
import { ToolButton } from '../components/ToolButton';
import { WorkspacePending } from '../components/WorkspacePending';
import {
  useWaiterOrdersReport, type StaffMember, type StaffReportCheck, type StaffReportTally, type StaffReportWaiter,
  type WaiterOrdersReportItem, type WaiterOrdersReportResponse,
} from '../api';
import { WorkspaceHeaderActions } from './WorkspaceHeader';
import { WorkspaceSearch } from './WorkspaceSearch';
import { ReportPeriodFilter, type PeriodPreset } from './warehouse/ReportPeriodFilter';
import { calendarDate, warehouseDay, warehousePeriodRange } from './warehouse/warehouse-period';
import { visibleWarehouseColumns, WarehouseColumnSettings } from './warehouse/WarehouseColumnSettings';

const VIEWS = [
  { key: 'summary', label: 'Сводка' },
  { key: 'waiters', label: 'По сотрудникам' },
  { key: 'checks', label: 'Чеки' },
  { key: 'items', label: 'Позиции заказов' },
  { key: 'dishes', label: 'По блюдам' },
  { key: 'days', label: 'По дням' },
  { key: 'hours', label: 'По часам' },
] as const;
type View = (typeof VIEWS)[number]['key'];
/** The views that are one sortable table with a totals row. */
type TableView = Exclude<View, 'summary' | 'dishes'>;
type ColumnView = Exclude<View, 'summary'>;

type Kind = 'text' | 'money' | 'count' | 'percent' | 'duration' | 'time';
interface Column<Row> {
  key: string;
  label: string;
  kind: Kind;
  get: (row: Row) => string | number;
  /** What the rows are sorted by when it is not what they show. */
  order?: (row: Row) => string | number;
  /** What the «Итого» row shows; money and counts are summed when nothing is given. */
  total?: (rows: Row[]) => string | number | null;
  render?: (row: Row, text: string) => ReactNode;
}
type Sort = { key: string; descending: boolean };
type TimeRow = StaffReportTally & { id: string; label: string; order: number; share: number };
type DishTotal = { name: string; quantity: number; amount: number };
type CategoryTotal = DishTotal & { dishes: DishTotal[] };
type Section = { title: string; headings: string[]; rows: string[][]; footer?: string[] };

const ITEM_COLUMN_KEYS = ['dishName', 'orderNumber', 'waiterName', 'orderedAt', 'paidAt', 'tableNumber', 'categoryName', 'quantity', 'unitPrice', 'amount'] as const;
type ItemColumnKey = (typeof ITEM_COLUMN_KEYS)[number];
const itemColumnLabels: Record<ItemColumnKey, string> = {
  dishName: 'Блюдо', orderNumber: '№ заказа', waiterName: 'Сотрудник', orderedAt: 'Время заказа', paidAt: 'Время оплаты',
  tableNumber: 'Стол', categoryName: 'Категория', quantity: 'Кол-во', unitPrice: 'Цена', amount: 'Сумма',
};
const itemColumnKinds: Record<ItemColumnKey, Kind> = {
  dishName: 'text', orderNumber: 'text', waiterName: 'text', orderedAt: 'time', paidAt: 'time',
  tableNumber: 'text', categoryName: 'text', quantity: 'count', unitPrice: 'money', amount: 'money',
};
const DISH_COLUMNS = [
  { key: 'name', label: 'Категория и блюдо' }, { key: 'quantity', label: 'Кол-во' },
  { key: 'amount', label: 'Сумма' }, { key: 'share', label: 'Доля' },
] as const;
type DishColumnKey = (typeof DISH_COLUMNS)[number]['key'];
/** Every table keeps its own choice of columns; the order lines keep the key they had before the others got one. */
const COLUMN_PREFERENCES: Record<ColumnView, string> = {
  waiters: 'waiter-orders-report:waiters', checks: 'waiter-orders-report:checks', items: 'waiter-orders-report',
  dishes: 'waiter-orders-report:dishes', days: 'waiter-orders-report:days', hours: 'waiter-orders-report:hours',
};

const DEFAULT_SORT: Record<TableView, Sort> = {
  waiters: { key: 'amount', descending: true },
  checks: { key: 'paidAt', descending: true },
  items: { key: 'orderedAt', descending: true },
  days: { key: 'label', descending: false },
  hours: { key: 'label', descending: false },
};
const PAYMENT_LABELS = { cash: 'Наличные', card: 'Карта', qr: 'QR', mixed: 'Смешанная' } as const;

const reportDateTime = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Asia/Bishkek', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
});
const reportDay = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeZone: 'UTC' });
const reportSort = new Intl.Collator('ru-RU', { numeric: true });
const dayLabel = (day: string) => reportDay.format(new Date(`${day}T00:00:00Z`));
const hourLabel = (hour: number) => `${String(hour).padStart(2, '0')}:00–${String((hour + 1) % 24).padStart(2, '0')}:00`;
const cents = (value: number) => Math.round(value * 100) / 100;
const sum = <Row,>(rows: Row[], get: (row: Row) => number) => cents(rows.reduce((total, row) => total + get(row), 0));
const ratio = (amount: number, count: number) => count ? amount / count : 0;

function durationLabel(seconds: number) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds % 3600 / 60);
  if (hours) return `${hours} ч ${minutes} мин`;
  return minutes ? `${minutes} мин ${Math.round(seconds % 60)} сек` : `${Math.round(seconds)} сек`;
}

function format(kind: Kind, value: string | number, csv = false) {
  if (kind === 'time') return reportDateTime.format(new Date(value));
  if (typeof value === 'string') return value;
  if (kind === 'money') return csv ? value.toFixed(2).replace('.', ',') : money(value);
  if (kind === 'percent') return value.toFixed(1).replace('.', ',') + '%';
  if (kind === 'duration') return durationLabel(value);
  return String(value).replace('.', ',');
}

function totalCell<Row>(column: Column<Row>, index: number, rows: Row[], csv = false) {
  if (!index) return 'Итого';
  const value = column.total ? column.total(rows)
    : column.kind === 'money' || column.kind === 'count' ? sum(rows, (row) => Number(column.get(row))) : null;
  return value == null ? '' : format(column.kind, value, csv);
}

function sorted<Row>(rows: Row[], columns: Column<Row>[], sort: Sort) {
  const column = columns.find(({ key }) => key === sort.key) ?? columns[0];
  return rows.slice().sort((left, right) => {
    const a = (column.order ?? column.get)(left);
    const b = (column.order ?? column.get)(right);
    const difference = typeof a === 'number' && typeof b === 'number' ? a - b : reportSort.compare(String(a), String(b));
    return sort.descending ? -difference : difference;
  });
}

function tallyColumns(first: string, revenue: number): Column<TimeRow>[] {
  return [
    { key: 'label', label: first, kind: 'text', get: (row) => row.label, order: (row) => row.order },
    { key: 'checks', label: 'Чеков', kind: 'count', get: (row) => row.checks },
    { key: 'amount', label: 'Выручка', kind: 'money', get: (row) => row.amount },
    { key: 'share', label: 'Доля', kind: 'percent', get: (row) => row.share, total: (rows) => revenue > 0 ? sum(rows, (row) => row.share) : null },
    { key: 'averageCheck', label: 'Средний чек', kind: 'money', get: (row) => row.averageCheck,
      total: (rows) => ratio(sum(rows, (row) => row.amount), sum(rows, (row) => row.checks)) },
    { key: 'dishes', label: 'Блюд', kind: 'count', get: (row) => row.dishes },
  ];
}

/**
 * The detailed report on the staff: the money of a period as the cashier's report of the register shows it, every
 * employee with their checks, every check, every sold line, and the same money by dish, day and hour.
 */
export function WaiterOrdersReport({ staff, staffLoading }: {
  staff: Pick<StaffMember, 'id' | 'name' | 'role'>[];
  staffLoading: boolean;
}) {
  const t = useT();
  const { canAction } = usePermissions();
  const { data: stations } = usePreparationStations();
  const today = warehouseDay();
  const todayKey = calendarDate(today);
  const [period, setPeriod] = useState<PeriodPreset>('today');
  const [customRange, setCustomRange] = useState({ dateFrom: todayKey, dateTo: todayKey });
  const { dateFrom: from = todayKey, dateTo: to = todayKey } = warehousePeriodRange(
    period, today, customRange.dateFrom, customRange.dateTo,
  );
  const [view, setView] = useState<View>('summary');
  const [search, setSearch] = useState('');
  const [payment, setPayment] = useState('');
  const [sorts, setSorts] = useState(DEFAULT_SORT);
  const [closedCategories, setClosedCategories] = useState<string[]>([]);
  const preferences: Record<ColumnView, [string, (value: string) => void]> = {
    waiters: useColumnPreference(COLUMN_PREFERENCES.waiters), checks: useColumnPreference(COLUMN_PREFERENCES.checks),
    items: useColumnPreference(COLUMN_PREFERENCES.items), dishes: useColumnPreference(COLUMN_PREFERENCES.dishes),
    days: useColumnPreference(COLUMN_PREFERENCES.days), hours: useColumnPreference(COLUMN_PREFERENCES.hours),
  };
  const [columnsOpen, setColumnsOpen] = useState<HTMLButtonElement | null>(null);
  const [printError, setPrintError] = useState(false);
  // «Время подачи» became «Время оплаты»: an old choice of the lines' columns keeps its place.
  const chosen = (name: ColumnView) => name === 'items'
    ? preferences.items[0].split(',').map((key) => key === 'servedAt' ? 'paidAt' : key).join(',') : preferences[name][0];
  /** The columns the user left in a table, in their order; the first one always stays. */
  const shown = <Row,>(name: ColumnView, columns: Column<Row>[]) =>
    visibleWarehouseColumns(chosen(name), columns.map(({ key }) => key)).flatMap((key) => columns.find((column) => column.key === key) ?? []);
  const waiterOptions = useMemo(
    () => [
      { value: 'all', label: 'Все сотрудники' },
      ...staff.filter((member) => member.role !== 'OWNER').map((waiter) => ({ value: waiter.id, label: waiter.name })),
    ],
    [staff],
  );
  const [waiterId, setWaiterId] = useState('');
  const selectedWaiterId = staffLoading ? '' : waiterOptions.some((option) => option.value === waiterId) ? waiterId : 'all';
  const report = useWaiterOrdersReport(selectedWaiterId, from, to);
  const data = report.data;
  const query = search.trim().toLocaleLowerCase('ru-RU');
  const matches = (...values: (string | number)[]) => !query || values.some((value) => String(value).toLocaleLowerCase('ru-RU').includes(query));

  const waiterColumns = useMemo<Column<StaffReportWaiter>[]>(() => {
    const selectable = new Set(waiterOptions.map(({ value }) => value));
    const withOther = !!data?.waiters.some(({ other }) => other);
    return [
      { key: 'name', label: 'Сотрудник', kind: 'text', get: (row) => row.name,
        render: (row, text) => selectable.has(row.id) && selectedWaiterId === 'all'
          ? <button type="button" className="font-medium text-primary hover:underline" onClick={() => setWaiterId(row.id)}>{text}</button>
          : <span className="font-medium">{text}</span> },
      { key: 'checks', label: 'Чеков', kind: 'count', get: (row) => row.checks },
      { key: 'amount', label: 'Выручка', kind: 'money', get: (row) => row.amount },
      { key: 'share', label: 'Доля', kind: 'percent', get: (row) => row.share,
        total: (rows) => rows.some(({ share }) => share) ? sum(rows, (row) => row.share) : null },
      { key: 'averageCheck', label: 'Средний чек', kind: 'money', get: (row) => row.averageCheck,
        total: (rows) => ratio(sum(rows, (row) => row.amount), sum(rows, (row) => row.checks)) },
      { key: 'dishes', label: 'Блюд', kind: 'count', get: (row) => row.dishes },
      { key: 'cash', label: 'Наличные', kind: 'money', get: (row) => row.cash },
      { key: 'card', label: 'Карта', kind: 'money', get: (row) => row.card },
      { key: 'qr', label: 'QR', kind: 'money', get: (row) => row.qr },
      ...(withOther ? [{ key: 'other', label: 'Другое', kind: 'money', get: (row) => row.other } satisfies Column<StaffReportWaiter>] : []),
      { key: 'discount', label: 'Скидки', kind: 'money', get: (row) => row.discount },
      { key: 'service', label: 'Обслуживание', kind: 'money', get: (row) => row.service },
      { key: 'refunded', label: 'Возвраты', kind: 'money', get: (row) => row.refunded },
      { key: 'averagePaymentSeconds', label: 'До оплаты', kind: 'duration', get: (row) => row.averagePaymentSeconds,
        total: (rows) => ratio(sum(rows, (row) => row.averagePaymentSeconds * row.checks), sum(rows, (row) => row.checks)) },
      { key: 'openOrders', label: 'Открыто заказов', kind: 'count', get: (row) => row.openOrders },
      { key: 'openAmount', label: 'Открыто на сумму', kind: 'money', get: (row) => row.openAmount },
      { key: 'salary', label: 'ЗП с заказов', kind: 'money', get: (row) => row.salary },
    ];
  }, [data?.waiters, selectedWaiterId, waiterOptions]);

  const checkColumns = useMemo<Column<StaffReportCheck>[]>(() => [
    { key: 'orderNumber', label: '№ заказа', kind: 'text', get: (row) => displayOrderNumber(row.orderNumber),
      render: (_, text) => <span className="font-medium">{text}</span> },
    { key: 'waiterName', label: 'Сотрудник', kind: 'text', get: (row) => row.waiterName },
    { key: 'kind', label: 'Тип', kind: 'text', get: (row) => t(kindLabel(row.kind)) },
    { key: 'tableNumber', label: 'Стол', kind: 'text', get: (row) => row.kind === 'dine_in' ? String(row.tableNumber) : '—' },
    { key: 'openedAt', label: 'Открыт', kind: 'time', get: (row) => row.openedAt },
    { key: 'paidAt', label: 'Оплачен', kind: 'time', get: (row) => row.paidAt },
    { key: 'seconds', label: 'До оплаты', kind: 'duration', get: (row) => row.seconds,
      total: (rows) => ratio(sum(rows, (row) => row.seconds), rows.length) },
    { key: 'dishes', label: 'Блюд', kind: 'count', get: (row) => row.dishes },
    { key: 'discount', label: 'Скидка', kind: 'money', get: (row) => row.discount },
    { key: 'service', label: 'Обслуживание', kind: 'money', get: (row) => row.service },
    { key: 'deliveryFee', label: 'Доставка', kind: 'money', get: (row) => row.deliveryFee },
    { key: 'refunded', label: 'Возврат', kind: 'money', get: (row) => row.refunded },
    { key: 'amount', label: 'Сумма', kind: 'money', get: (row) => row.amount },
    { key: 'method', label: 'Оплата', kind: 'text', get: (row) => row.method ? t(PAYMENT_LABELS[row.method]) : '—' },
  ], [t]);

  const itemColumns = ITEM_COLUMN_KEYS.map((key): Column<WaiterOrdersReportItem> => ({
    key, label: itemColumnLabels[key], kind: itemColumnKinds[key],
    get: (row) => key === 'orderNumber' ? displayOrderNumber(row.orderNumber) : key === 'tableNumber' ? String(row.tableNumber) : row[key],
    total: key === 'unitPrice' ? () => null : undefined,
    render: key === 'dishName' ? (_, text) => <span className="font-medium">{text}</span> : undefined,
  }));

  const revenue = data?.totals.revenue ?? 0;
  const timeRows = (rows: (StaffReportTally & { day?: string; hour?: number })[]): TimeRow[] => rows.map((row, index) => ({
    ...row, id: row.day ?? String(row.hour), order: row.hour ?? index,
    label: row.day ? dayLabel(row.day) : hourLabel(row.hour ?? 0), share: revenue > 0 ? 100 * row.amount / revenue : 0,
  }));

  const columns: Record<TableView, { key: string; label: string }[]> = {
    waiters: waiterColumns, checks: checkColumns, items: itemColumns, days: tallyColumns('День', revenue), hours: tallyColumns('Час', revenue),
  };
  // One table per view: its columns and the rows that pass the search and the filters.
  const tables = {
    waiters: { columns: shown('waiters', waiterColumns), rows: (data?.waiters ?? []).filter((row) => matches(row.name)), id: (row: StaffReportWaiter) => row.id,
      empty: 'За выбранный период оплаченных заказов нет' },
    checks: { columns: shown('checks', checkColumns), id: (row: StaffReportCheck) => row.id, empty: 'За выбранный период оплаченных заказов нет',
      rows: (data?.orders ?? []).filter((row) => (!payment || row.method === payment)
        && matches(displayOrderNumber(row.orderNumber), row.waiterName, row.tableNumber)) },
    items: { columns: shown('items', itemColumns), id: (row: WaiterOrdersReportItem) => row.id, empty: 'За выбранный период оплаченных заказов нет',
      rows: (data?.items ?? []).filter((row) => matches(row.dishName, row.categoryName, row.waiterName, displayOrderNumber(row.orderNumber), row.tableNumber)) },
    days: { columns: shown('days', tallyColumns('День', revenue)), rows: timeRows(data?.days ?? []), id: (row: TimeRow) => row.id, empty: 'Нет данных за период' },
    hours: { columns: shown('hours', tallyColumns('Час', revenue)), rows: timeRows(data?.hours ?? []), id: (row: TimeRow) => row.id, empty: 'Нет данных за период' },
  };

  const categoryTotals = useMemo<CategoryTotal[]>(() => {
    const needle = search.trim().toLocaleLowerCase('ru-RU');
    const categories = new Map<string, DishTotal & { dishes: Map<string, DishTotal> }>();
    for (const row of data?.items ?? []) {
      if (needle && ![row.dishName, row.categoryName].some((value) => value.toLocaleLowerCase('ru-RU').includes(needle))) continue;
      let category = categories.get(row.categoryName);
      if (!category) {
        category = { name: row.categoryName, quantity: 0, amount: 0, dishes: new Map() };
        categories.set(row.categoryName, category);
      }
      category.quantity += row.quantity;
      category.amount += row.amount;
      const dish = category.dishes.get(row.dishName) ?? { name: row.dishName, quantity: 0, amount: 0 };
      dish.quantity += row.quantity;
      dish.amount += row.amount;
      category.dishes.set(row.dishName, dish);
    }
    const bySales = (left: DishTotal, right: DishTotal) => right.amount - left.amount || right.quantity - left.quantity;
    return [...categories.values()].map((category) => ({ ...category, dishes: [...category.dishes.values()].sort(bySales) })).sort(bySales);
  }, [data?.items, search]);
  const dishesQuantity = sum(categoryTotals, (row) => row.quantity);
  const dishesAmount = sum(categoryTotals, (row) => row.amount);
  const dishShare = (amount: number) => dishesAmount > 0 ? format('percent', 100 * amount / dishesAmount) : '—';
  const dishKeys = visibleWarehouseColumns<DishColumnKey>(chosen('dishes'), DISH_COLUMNS.map(({ key }) => key));
  const dishLabel = (key: DishColumnKey) => DISH_COLUMNS.find((column) => column.key === key)!.label;
  const dishValue = (key: DishColumnKey, row: DishTotal, csv = false) => key === 'quantity' ? format('count', row.quantity)
    : key === 'amount' ? format('money', row.amount, csv) : dishShare(row.amount);
  const dishTotal = (key: DishColumnKey, csv = false) => key === 'quantity' ? format('count', dishesQuantity)
    : key === 'amount' ? format('money', dishesAmount, csv) : '';
  // What the columns button edits on the open tab: every column of its table and the ones left on screen.
  const columnChoice = view === 'summary' ? null : view === 'dishes'
    ? { all: DISH_COLUMNS.map(({ key, label }): { key: string; label: string } => ({ key, label })), shown: dishKeys as string[] }
    : { all: columns[view].map(({ key, label }) => ({ key, label })), shown: tables[view].columns.map(({ key }) => key) };

  const sections = data ? summarySections(data, t, stations) : [];
  const table = view === 'summary' || view === 'dishes' ? null : tables[view];
  const hasOutput = !!data && (view === 'summary' ? true : view === 'dishes' ? categoryTotals.length > 0 : !!table?.rows.length);
  const searchable = view === 'waiters' || view === 'checks' || view === 'items' || view === 'dishes';
  const viewLabel = t(VIEWS.find(({ key }) => key === view)!.label);

  function tableOutput<Row>(columns: Column<Row>[], rows: Row[], sort: Sort, csv: boolean) {
    const ordered = sorted(rows, columns, sort);
    return {
      headings: columns.map(({ label }) => t(label)),
      rows: [
        ...ordered.map((row) => columns.map((column) => format(column.kind, column.get(row), csv))),
        columns.map((column, index) => index ? totalCell(column, index, ordered, csv) : t('Итого')),
      ],
    };
  }

  function outputReport(target: 'print' | 'csv') {
    if (!data || !hasOutput) return;
    const csv = target === 'csv';
    let output: { headings: string[]; rows: string[][] };
    if (view === 'summary') {
      const sections = summarySections(data, t, stations, csv);
      const width = Math.max(...sections.map(({ headings }) => headings.length));
      const pad = (row: string[]) => [...row, ...Array<string>(width - row.length).fill('')];
      output = {
        headings: pad([t('Показатель'), t('Значение')]),
        rows: sections.flatMap(({ title, headings, rows, footer }) => [
          pad([title.toLocaleUpperCase('ru-RU')]), pad(headings), ...rows.map(pad), ...(footer ? [pad(footer)] : []),
        ]),
      };
    } else if (view === 'dishes') {
      const extra = dishKeys.slice(1);
      output = {
        headings: [t('Категория'), t('Блюдо'), ...extra.map((key) => t(dishLabel(key)))],
        rows: [
          ...categoryTotals.flatMap((category) => category.dishes.map((dish) => [
            category.name, dish.name, ...extra.map((key) => dishValue(key, dish, csv)),
          ])),
          [t('Итого'), '', ...extra.map((key) => dishTotal(key, csv))],
        ],
      };
    } else if (view === 'waiters') output = tableOutput(tables.waiters.columns, tables.waiters.rows, sorts.waiters, csv);
    else if (view === 'checks') output = tableOutput(tables.checks.columns, tables.checks.rows, sorts.checks, csv);
    else if (view === 'items') output = tableOutput(tables.items.columns, tables.items.rows, sorts.items, csv);
    else output = tableOutput(tables[view].columns, tables[view].rows, sorts[view], csv);

    const title = `${t('Отчёт по сотрудникам')} · ${viewLabel}`;
    const dates = from === to ? dayLabel(to) : `${dayLabel(from)} — ${dayLabel(to)}`;
    if (csv) exportCsv(`${title} ${from} — ${to}`, output.headings, output.rows);
    else setPrintError(!printReport(title, `${data.waiter.id === 'all' ? t(data.waiter.name) : data.waiter.name} · ${dates}`, output.headings, output.rows));
  }

  const setSort = (name: TableView, key: string) => setSorts((current) => ({
    ...current, [name]: { key, descending: current[name].key === key && !current[name].descending },
  }));
  const resettable = !!search || !!payment || selectedWaiterId !== 'all';

  return (
    <section className="waiter-orders-report min-w-0">
      <h2 className="sr-only">{t('Отчёт по сотрудникам')}</h2>
      <WorkspaceHeaderActions>
        {view !== 'summary' && <ColumnButton expanded={!!columnsOpen} onClick={(event) => setColumnsOpen(columnsOpen ? null : event.currentTarget)} />}
        {canAction('exportReports') && <ToolButton icon={<IconExport aria-hidden="true" />} label={t('Экспорт CSV')} onClick={() => outputReport('csv')} disabled={!hasOutput} />}
        <ToolButton icon={<IconPrinter aria-hidden="true" />} label={t('Печать')} onClick={() => outputReport('print')} disabled={!hasOutput} />
        <ReportPeriodFilter label={t('Период отчёта')} includeAll={false}
          preset={period} today={today} range={{ dateFrom: from, dateTo: to }}
          onPreset={setPeriod} onRange={(dateFrom, dateTo) => {
            setCustomRange({ dateFrom, dateTo });
            setPeriod('custom');
          }} />
      </WorkspaceHeaderActions>

      <div className="poster-report-surface" aria-busy={report.isFetching || staffLoading}>
        {data && <dl className="no-print grid grid-cols-2 overflow-hidden border-b border-border sm:grid-cols-4 xl:grid-cols-8">
          <Figure label={t('Выручка')} value={money(data.totals.revenue)} />
          <Figure label={t('Чеков')} value={String(data.totals.checks)} />
          <Figure label={t('Средний чек')} value={data.totals.checks ? money(data.totals.averageCheck) : '—'} />
          <Figure label={t('Блюд')} value={String(data.totals.dishes)} />
          <Figure label={t('До оплаты')} value={data.totals.checks ? durationLabel(data.totals.averagePaymentSeconds) : '—'} />
          <Figure label={t('Возвраты')} value={money(data.totals.refunded)} />
          <Figure label={t('ЗП с заказов')} value={money(data.totals.salary)} />
          <Figure label={t('Сейчас открыто')} value={data.open.orders ? `${data.open.orders} · ${money(data.open.amount)}` : '—'} />
        </dl>}

        <div role="group" aria-label={t('Раздел отчёта')} className="no-print no-scrollbar flex gap-1 overflow-x-auto px-3 pt-3">
          {VIEWS.map(({ key, label }) => (
            <button key={key} type="button" aria-pressed={view === key} onClick={() => { setView(key); setColumnsOpen(null); }}
              className="btn-ghost btn-md shrink-0 whitespace-nowrap aria-pressed:bg-primary/10 aria-pressed:text-primary">{t(label)}</button>
          ))}
        </div>

        <div className="poster-toolbar no-print">
          {searchable && <WorkspaceSearch className="[&_.input]:pl-8 [&_.input]:pr-8" value={search} onChange={setSearch}
            label={t('Быстрый поиск')} placeholder={t('Быстрый поиск')} />}
          <Select
            ariaLabel={t('Фильтр по сотруднику')} value={selectedWaiterId} onChange={setWaiterId} options={waiterOptions}
            searchable placeholder={staffLoading ? t('Загрузка…') : t('Выберите сотрудника')}
            disabled={staffLoading} className="h-9 w-56 max-w-full rounded-lg text-sm"
          />
          {view === 'checks' && <Select className="h-9 rounded-lg text-sm" ariaLabel={t('Оплаты')} value={payment} onChange={setPayment}
            options={[{ value: '', label: t('Все оплаты') },
              ...Object.entries(PAYMENT_LABELS).map(([value, label]) => ({ value, label: t(label) }))]} />}
          {resettable && <button type="button" className="px-2 text-sm text-primary" onClick={() => {
            setSearch(''); setPayment(''); setWaiterId('all');
          }}>{t('Сбросить всё')}</button>}
        </div>
        {printError && <p role="alert" className="no-print px-4 py-2 text-sm text-danger">{t('Разрешите всплывающие окна и повторите печать.')}</p>}

        {report.isLoading || staffLoading ? (
          <WorkspacePending />
        ) : !data ? (
          <div className="space-y-3 px-4 pb-4">
            <p role="alert" className="text-danger">{report.isError ? apiError(report.error) : t('Не удалось загрузить отчёт')}</p>
            <button type="button" onClick={() => void report.refetch()} className="btn-secondary btn-md">{t('Повторить')}</button>
          </div>
        ) : view === 'summary' ? (
          <div className="grid gap-y-2 pb-2 xl:grid-cols-3 xl:divide-x xl:divide-border">
            {[sections.slice(0, 2), sections.slice(2, 4), sections.slice(4)].map((column, index) => (
              <div key={index} className="min-w-0">
                {column.map((section) => <SummaryTable key={section.title} section={section} />)}
              </div>
            ))}
          </div>
        ) : view === 'dishes' ? (
          <div className="overflow-x-auto" role="region" aria-label={viewLabel} tabIndex={0}>
            <table className="poster-table poster-register-table w-full whitespace-nowrap text-sm">
              <thead><tr>
                {dishKeys.map((key, index) => <th key={key} scope="col" className={index ? 'text-right' : 'text-left'}>{t(dishLabel(key))}</th>)}
              </tr></thead>
              <tbody>
                {categoryTotals.map((category) => {
                  const open = !closedCategories.includes(category.name);
                  return [
                    <tr key={category.name} className="hover:bg-background">
                      <th scope="row" className="text-left">
                        <button type="button" aria-expanded={open} className="flex items-center gap-2 font-semibold text-text-primary"
                          onClick={() => setClosedCategories((current) => open ? [...current, category.name] : current.filter((name) => name !== category.name))}>
                          <span aria-hidden="true" className={`w-3 text-lg leading-none text-text-light motion-safe:transition-transform ${open ? 'rotate-90' : ''}`}>›</span>
                          {category.name}
                        </button>
                      </th>
                      {dishKeys.slice(1).map((key) => <td key={key} className="text-right font-semibold tabular-nums">{dishValue(key, category)}</td>)}
                    </tr>,
                    ...(open ? category.dishes.map((dish) => (
                      <tr key={category.name + '\n' + dish.name} className="hover:bg-background">
                        <td className="!pl-10 text-left text-text-secondary">{dish.name}</td>
                        {dishKeys.slice(1).map((key) => <td key={key} className="text-right tabular-nums">{dishValue(key, dish)}</td>)}
                      </tr>
                    )) : []),
                  ];
                })}
                {!categoryTotals.length && <tr><td colSpan={dishKeys.length} className="p-8 text-center text-text-muted">
                  {t(query ? 'Ничего не найдено' : 'За выбранный период оплаченных заказов нет')}
                </td></tr>}
              </tbody>
              {!!categoryTotals.length && <tfoot className="font-semibold text-text-primary"><tr>
                <td className="px-4 text-left">{t('Итого')}</td>
                {dishKeys.slice(1).map((key) => <td key={key} className="px-4 text-right tabular-nums">{dishTotal(key)}</td>)}
              </tr></tfoot>}
            </table>
          </div>
        ) : view === 'waiters' ? (
          <ReportTable label={viewLabel} {...tables.waiters} sort={sorts.waiters} onSort={(key) => setSort('waiters', key)} filtered={!!query} />
        ) : view === 'checks' ? (
          <ReportTable label={viewLabel} {...tables.checks} sort={sorts.checks} onSort={(key) => setSort('checks', key)} filtered={!!query || !!payment} />
        ) : view === 'items' ? (
          <ReportTable label={viewLabel} {...tables.items} sort={sorts.items} onSort={(key) => setSort('items', key)} filtered={!!query} />
        ) : (
          <ReportTable label={viewLabel} {...tables[view]} sort={sorts[view]} onSort={(key) => setSort(view, key)} filtered={false} />
        )}
      </div>

      {columnsOpen && columnChoice && <WarehouseColumnSettings key={view} anchor={columnsOpen} columns={columnChoice.shown}
        defaults={columnChoice.all.map(({ key }) => key)} label={(key) => columnChoice.all.find((column) => column.key === key)?.label ?? key}
        onClose={() => setColumnsOpen(null)} onChange={(selected, reset) => {
          const everything = columnChoice.all.map(({ key }) => key).join(',');
          preferences[view as ColumnView][1](reset && selected.join(',') === everything ? '' : selected.join(','));
        }} />}
    </section>
  );
}

/** The money of the period in the blocks of the cashier's report: payments, figures, kinds of orders, stations, open orders. */
function summarySections(data: WaiterOrdersReportResponse, t: (text: string) => string, stations?: { id: string; name: string }[], csv = false): Section[] {
  // A file for a spreadsheet takes plain numbers, the screen and the print take sums as they are read.
  const money = (value: number) => format('money', value, csv);
  /** Money that left the revenue: a discount or a refund. */
  const taken = (value: number) => (value ? csv ? '-' : '−' : '') + money(value);
  const { totals, kinds, open } = data;
  const merchandise = sum(data.stations, (row) => row.amount);
  const share = (amount: number, whole: number) => whole > 0 ? format('percent', 100 * amount / whole) : '—';
  const payments: [string, number][] = [[t('Наличные'), totals.cash], [t('Карта'), totals.card], [t('QR'), totals.qr]];
  if (totals.other) payments.push([t('Другое'), totals.other]);
  return [
    { title: t('Выручка'), headings: [t('Оплата'), t('Сумма'), t('Доля')],
      rows: payments.map(([label, amount]) => [label, money(amount), share(amount, totals.revenue)]),
      footer: [t('Итого'), money(totals.revenue), totals.revenue > 0 ? format('percent', 100) : ''] },
    { title: t('Показатели'), headings: [t('Показатель'), t('Значение')],
      rows: [
        [t('Чеков'), String(totals.checks)],
        [t('Средний чек'), totals.checks ? money(totals.averageCheck) : '—'],
        [t('Блюд'), String(totals.dishes)],
        [t('До оплаты в среднем'), totals.checks ? durationLabel(totals.averagePaymentSeconds) : '—'],
        [t('Обслуживание'), money(totals.service)],
        [t('Доставка'), money(totals.deliveryFee)],
        [t('Скидки'), taken(totals.discount)],
        [t('Возвраты'), taken(totals.refunded)],
        [t('ЗП с заказов'), money(totals.salary)],
      ] },
    { title: t('По типам заказов'), headings: [t('Тип'), t('Чеков'), t('Сумма'), t('Средний чек')],
      rows: kinds.map((row) => [t(kindLabel(row.kind)), String(row.checks), money(row.amount), row.checks ? money(row.averageCheck) : '—']),
      footer: [t('Итого'), String(totals.checks), money(totals.revenue), totals.checks ? money(totals.averageCheck) : '—'] },
    { title: t('По цехам'), headings: [t('Цех'), t('Сумма'), t('Доля')],
      rows: data.stations.map((row) => [t(stationLabel(row.station, stations)), money(row.amount), share(row.amount, merchandise)]),
      footer: data.stations.length ? [t('Итого'), money(merchandise), ''] : undefined },
    { title: t('Сейчас открыто'), headings: [t('Сотрудник'), t('Заказов'), t('Сумма')],
      rows: open.waiters.map((row) => [t(row.name), String(row.orders), money(row.amount)]),
      footer: open.orders ? [t('Итого'), String(open.orders), money(open.amount)] : undefined },
  ];
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="-ml-px -mt-px min-w-0 border-l border-t border-border px-4 py-3">
      <dt className="truncate text-[13px] text-text-muted">{label}</dt>
      <dd className="mt-1 truncate text-lg font-semibold tabular-nums text-text-primary">{value}</dd>
    </div>
  );
}

function SummaryTable({ section: { title, headings, rows, footer } }: { section: Section }) {
  const t = useT();
  return (
    <div className="min-w-0 overflow-x-auto">
      <h3 className="px-4 pb-1 pt-4 text-base font-semibold text-text-primary">{title}</h3>
      <table className="poster-table poster-register-table w-full whitespace-nowrap text-sm">
        <thead><tr>
          {headings.map((heading, index) => <th key={heading} scope="col" className={index ? 'text-right' : 'text-left'}>{heading}</th>)}
        </tr></thead>
        <tbody>
          {rows.map((row) => <tr key={row[0]} className="hover:bg-background">
            {row.map((cell, index) => index
              ? <td key={index} className="text-right tabular-nums">{cell}</td>
              : <th key={index} scope="row" className="text-left font-normal text-text-primary">{cell}</th>)}
          </tr>)}
          {!rows.length && <tr><td colSpan={headings.length} className="p-6 text-center text-text-muted">{t('Нет данных')}</td></tr>}
        </tbody>
        {footer && <tfoot className="font-semibold text-text-primary"><tr>
          {footer.map((cell, index) => <td key={index} className={'px-4 ' + (index ? 'text-right tabular-nums' : 'text-left')}>{cell}</td>)}
        </tr></tfoot>}
      </table>
    </div>
  );
}

function ReportTable<Row>({ label, columns, rows, id, sort, onSort, empty, filtered }: {
  label: string;
  columns: Column<Row>[];
  rows: Row[];
  id: (row: Row) => string;
  sort: Sort;
  onSort: (key: string) => void;
  empty: string;
  filtered: boolean;
}) {
  const t = useT();
  const active = columns.some(({ key }) => key === sort.key) ? sort : { key: columns[0].key, descending: false };
  const ordered = sorted(rows, columns, active);
  const align = ({ kind }: Column<Row>, index: number) => index && kind !== 'text' && kind !== 'time' ? 'text-right tabular-nums' : 'text-left';
  return (
    <div className="overflow-x-auto" role="region" aria-label={label} tabIndex={0}>
      <table className="poster-table poster-register-table w-full whitespace-nowrap text-sm">
        <thead><tr>
          {columns.map((column, index) => (
            <th key={column.key} scope="col" className={align(column, index)}
              aria-sort={active.key === column.key ? (active.descending ? 'descending' : 'ascending') : undefined}>
              <button type="button" className="hover:text-primary" onClick={() => onSort(column.key)}>
                {t(column.label)}{active.key === column.key && <span aria-hidden="true">{active.descending ? ' ↓' : ' ↑'}</span>}
              </button>
            </th>
          ))}
        </tr></thead>
        <tbody>
          {ordered.map((row) => <tr key={id(row)} className="hover:bg-background">
            {columns.map((column, index) => {
              const text = format(column.kind, column.get(row));
              return <td key={column.key} className={'text-text-primary ' + align(column, index)}>{column.render ? column.render(row, text) : text}</td>;
            })}
          </tr>)}
          {!ordered.length && <tr><td colSpan={columns.length} className="p-8 text-center text-text-muted">
            {t(filtered ? 'Ничего не найдено' : empty)}
          </td></tr>}
        </tbody>
        {!!ordered.length && <tfoot className="font-semibold text-text-primary"><tr>
          {columns.map((column, index) => <td key={column.key} className={'px-4 ' + align(column, index)}>
            {index ? totalCell(column, index, ordered) : t('Итого')}
          </td>)}
        </tr></tfoot>}
      </table>
    </div>
  );
}
