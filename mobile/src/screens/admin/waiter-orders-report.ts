import type {
  StaffReportCheck, StaffReportTally, StaffReportWaiter, WaiterOrdersReportItem, WaiterOrdersReportResponse,
} from '@/services/api/admin';
import { kindLabel, stationLabel } from '@/screens/waiter/terminalReportData';
import { displayOrderNumber, money } from '@/utils/format';

/**
 * Pure parts of PWA pages/WaiterOrdersReport.tsx (the detailed staff report): the views, their columns, sorting,
 * totals, the summary blocks and the CSV/print output.
 */
export const REPORT_VIEWS = [
  { key: 'summary', label: 'Сводка' },
  { key: 'waiters', label: 'По сотрудникам' },
  { key: 'checks', label: 'Чеки' },
  { key: 'items', label: 'Позиции заказов' },
  { key: 'dishes', label: 'По блюдам' },
  { key: 'days', label: 'По дням' },
  { key: 'hours', label: 'По часам' },
] as const;
export type ReportView = (typeof REPORT_VIEWS)[number]['key'];
/** The views that are one sortable table with a totals row. */
export type ReportTableView = Exclude<ReportView, 'summary' | 'dishes'>;

export type ReportKind = 'text' | 'money' | 'count' | 'percent' | 'duration' | 'time';
export interface ReportColumn<Row> {
  key: string;
  label: string;
  kind: ReportKind;
  get: (row: Row) => string | number;
  /** What the rows are sorted by when it is not what they show. */
  order?: (row: Row) => string | number;
  /** What the «Итого» row shows; money and counts are summed when nothing is given. */
  total?: (rows: Row[]) => string | number | null;
}
export type ReportSort = { key: string; descending: boolean };
export type TimeRow = StaffReportTally & { id: string; label: string; order: number; share: number };
export type DishTotal = { name: string; quantity: number; amount: number };
export type CategoryTotal = DishTotal & { dishes: DishTotal[] };
export type ReportSection = { title: string; headings: string[]; rows: string[][]; footer?: string[] };
export type ReportOutput = { headings: string[]; rows: string[][] };
type Translate = (text: string) => string;

export const WAITER_REPORT_COLUMNS = ['dishName', 'orderNumber', 'waiterName', 'orderedAt', 'paidAt', 'tableNumber',
  'categoryName', 'quantity', 'unitPrice', 'amount'] as const;
export type WaiterReportColumn = typeof WAITER_REPORT_COLUMNS[number];
export const WAITER_REPORT_LABELS: Record<WaiterReportColumn, string> = {
  dishName: 'Блюдо',
  orderNumber: '№ заказа',
  waiterName: 'Сотрудник',
  orderedAt: 'Время заказа',
  paidAt: 'Время оплаты',
  tableNumber: 'Стол',
  categoryName: 'Категория',
  quantity: 'Кол-во',
  unitPrice: 'Цена',
  amount: 'Сумма',
};
const ITEM_COLUMN_KINDS: Record<WaiterReportColumn, ReportKind> = {
  dishName: 'text', orderNumber: 'text', waiterName: 'text', orderedAt: 'time', paidAt: 'time',
  tableNumber: 'text', categoryName: 'text', quantity: 'count', unitPrice: 'money', amount: 'money',
};

export const DEFAULT_REPORT_SORT: Record<ReportTableView, ReportSort> = {
  waiters: { key: 'amount', descending: true },
  checks: { key: 'paidAt', descending: true },
  items: { key: 'orderedAt', descending: true },
  days: { key: 'label', descending: false },
  hours: { key: 'label', descending: false },
};
export const PAYMENT_LABELS = { cash: 'Наличные', card: 'Карта', qr: 'QR', mixed: 'Смешанная' } as const;

const reportDateTime = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Asia/Bishkek', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
});
// «dateStyle: medium» of the PWA, spelled out for Hermes.
const reportDay = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const reportSort = new Intl.Collator('ru-RU', { numeric: true });
export const dayLabel = (day: string) => reportDay.format(new Date(`${day}T00:00:00Z`));
export const hourLabel = (hour: number) => `${String(hour).padStart(2, '0')}:00–${String((hour + 1) % 24).padStart(2, '0')}:00`;
const cents = (value: number) => Math.round(value * 100) / 100;
export const reportSum = <Row,>(rows: readonly Row[], get: (row: Row) => number) => cents(rows.reduce((total, row) => total + get(row), 0));
const ratio = (amount: number, count: number) => count ? amount / count : 0;

export function durationLabel(seconds: number) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds % 3600 / 60);
  if (hours) return `${hours} ч ${minutes} мин`;
  return minutes ? `${minutes} мин ${Math.round(seconds % 60)} сек` : `${Math.round(seconds)} сек`;
}

export function formatReportValue(kind: ReportKind, value: string | number, csv = false) {
  if (kind === 'time') return value ? reportDateTime.format(new Date(value)) : '—';
  if (typeof value === 'string') return value;
  if (kind === 'money') return csv ? value.toFixed(2).replace('.', ',') : money(value);
  if (kind === 'percent') return value.toFixed(1).replace('.', ',') + '%';
  if (kind === 'duration') return durationLabel(value);
  return String(value).replace('.', ',');
}

/** A cell of the «Итого» row; the first column is its name. */
export function reportTotalCell<Row>(column: ReportColumn<Row>, index: number, rows: Row[], csv = false) {
  if (!index) return 'Итого';
  const value = column.total ? column.total(rows)
    : column.kind === 'money' || column.kind === 'count' ? reportSum(rows, (row) => Number(column.get(row))) : null;
  return value == null ? '' : formatReportValue(column.kind, value, csv);
}

/** The sort a table really uses: a saved key that is no longer a column falls back to the first one. */
export const activeReportSort = <Row,>(columns: ReportColumn<Row>[], sort: ReportSort): ReportSort =>
  columns.some(({ key }) => key === sort.key) ? sort : { key: columns[0].key, descending: false };

export function sortReportRows<Row>(rows: readonly Row[], columns: ReportColumn<Row>[], sort: ReportSort) {
  const column = columns.find(({ key }) => key === sort.key) ?? columns[0];
  return rows.slice().sort((left, right) => {
    const a = (column.order ?? column.get)(left);
    const b = (column.order ?? column.get)(right);
    const difference = typeof a === 'number' && typeof b === 'number' ? a - b : reportSort.compare(String(a), String(b));
    return sort.descending ? -difference : difference;
  });
}

export function tallyColumns(first: string, revenue: number): ReportColumn<TimeRow>[] {
  return [
    { key: 'label', label: first, kind: 'text', get: (row) => row.label, order: (row) => row.order },
    { key: 'checks', label: 'Чеков', kind: 'count', get: (row) => row.checks },
    { key: 'amount', label: 'Выручка', kind: 'money', get: (row) => row.amount },
    { key: 'share', label: 'Доля', kind: 'percent', get: (row) => row.share, total: (rows) => revenue > 0 ? reportSum(rows, (row) => row.share) : null },
    { key: 'averageCheck', label: 'Средний чек', kind: 'money', get: (row) => row.averageCheck,
      total: (rows) => ratio(reportSum(rows, (row) => row.amount), reportSum(rows, (row) => row.checks)) },
    { key: 'dishes', label: 'Блюд', kind: 'count', get: (row) => row.dishes },
  ];
}

export const timeRows = (rows: readonly (StaffReportTally & { day?: string; hour?: number })[], revenue: number): TimeRow[] =>
  rows.map((row, index) => ({
    ...row, id: row.day ?? String(row.hour), order: row.hour ?? index,
    label: row.day ? dayLabel(row.day) : hourLabel(row.hour ?? 0), share: revenue > 0 ? 100 * row.amount / revenue : 0,
  }));

/** «Другое» is shown only when some employee took a mixed payment. */
export function waiterColumns(waiters: readonly StaffReportWaiter[] = []): ReportColumn<StaffReportWaiter>[] {
  const withOther = waiters.some(({ other }) => other);
  return [
    { key: 'name', label: 'Сотрудник', kind: 'text', get: (row) => row.name },
    { key: 'checks', label: 'Чеков', kind: 'count', get: (row) => row.checks },
    { key: 'amount', label: 'Выручка', kind: 'money', get: (row) => row.amount },
    { key: 'share', label: 'Доля', kind: 'percent', get: (row) => row.share,
      total: (rows) => rows.some(({ share }) => share) ? reportSum(rows, (row) => row.share) : null },
    { key: 'averageCheck', label: 'Средний чек', kind: 'money', get: (row) => row.averageCheck,
      total: (rows) => ratio(reportSum(rows, (row) => row.amount), reportSum(rows, (row) => row.checks)) },
    { key: 'dishes', label: 'Блюд', kind: 'count', get: (row) => row.dishes },
    { key: 'cash', label: 'Наличные', kind: 'money', get: (row) => row.cash },
    { key: 'card', label: 'Карта', kind: 'money', get: (row) => row.card },
    { key: 'qr', label: 'QR', kind: 'money', get: (row) => row.qr },
    ...(withOther ? [{ key: 'other', label: 'Другое', kind: 'money', get: (row) => row.other } satisfies ReportColumn<StaffReportWaiter>] : []),
    { key: 'discount', label: 'Скидки', kind: 'money', get: (row) => row.discount },
    { key: 'service', label: 'Обслуживание', kind: 'money', get: (row) => row.service },
    { key: 'refunded', label: 'Возвраты', kind: 'money', get: (row) => row.refunded },
    { key: 'averagePaymentSeconds', label: 'До оплаты', kind: 'duration', get: (row) => row.averagePaymentSeconds,
      total: (rows) => ratio(reportSum(rows, (row) => row.averagePaymentSeconds * row.checks), reportSum(rows, (row) => row.checks)) },
    { key: 'openOrders', label: 'Открыто заказов', kind: 'count', get: (row) => row.openOrders },
    { key: 'openAmount', label: 'Открыто на сумму', kind: 'money', get: (row) => row.openAmount },
    { key: 'salary', label: 'ЗП с заказов', kind: 'money', get: (row) => row.salary },
  ];
}

export function checkColumns(t: Translate): ReportColumn<StaffReportCheck>[] {
  return [
    { key: 'orderNumber', label: '№ заказа', kind: 'text', get: (row) => displayOrderNumber(row.orderNumber) },
    { key: 'waiterName', label: 'Сотрудник', kind: 'text', get: (row) => row.waiterName },
    { key: 'kind', label: 'Тип', kind: 'text', get: (row) => t(kindLabel(row.kind)) },
    { key: 'tableNumber', label: 'Стол', kind: 'text', get: (row) => row.kind === 'dine_in' ? String(row.tableNumber) : '—' },
    { key: 'openedAt', label: 'Открыт', kind: 'time', get: (row) => row.openedAt },
    { key: 'paidAt', label: 'Оплачен', kind: 'time', get: (row) => row.paidAt },
    { key: 'seconds', label: 'До оплаты', kind: 'duration', get: (row) => row.seconds,
      total: (rows) => ratio(reportSum(rows, (row) => row.seconds), rows.length) },
    { key: 'dishes', label: 'Блюд', kind: 'count', get: (row) => row.dishes },
    { key: 'discount', label: 'Скидка', kind: 'money', get: (row) => row.discount },
    { key: 'service', label: 'Обслуживание', kind: 'money', get: (row) => row.service },
    { key: 'deliveryFee', label: 'Доставка', kind: 'money', get: (row) => row.deliveryFee },
    { key: 'refunded', label: 'Возврат', kind: 'money', get: (row) => row.refunded },
    { key: 'amount', label: 'Сумма', kind: 'money', get: (row) => row.amount },
    { key: 'method', label: 'Оплата', kind: 'text', get: (row) => row.method ? t(PAYMENT_LABELS[row.method]) : '—' },
  ];
}

export function itemColumns(keys: readonly WaiterReportColumn[]): ReportColumn<WaiterOrdersReportItem>[] {
  return keys.map((key) => ({
    key, label: WAITER_REPORT_LABELS[key], kind: ITEM_COLUMN_KINDS[key],
    get: (row) => key === 'orderNumber' ? displayOrderNumber(row.orderNumber) : key === 'tableNumber' ? String(row.tableNumber) : row[key] ?? '',
    total: key === 'unitPrice' ? () => null : undefined,
  }));
}

/** Saved column order from older builds used «servedAt»; the report shows the payment time instead. */
export function resolveWaiterReportColumns(saved: readonly string[]) {
  const known = saved.map((key) => key === 'servedAt' ? 'paidAt' : key)
    .filter((key): key is WaiterReportColumn => (WAITER_REPORT_COLUMNS as readonly string[]).includes(key));
  const unique = [...new Set(known)];
  return unique.length ? unique : [...WAITER_REPORT_COLUMNS];
}

/** Whether a row passes «Быстрый поиск»: any of its values holds the query. */
export const reportMatches = (search: string, ...values: (string | number)[]) => {
  const query = search.trim().toLocaleLowerCase('ru-RU');
  return !query || values.some((value) => String(value).toLocaleLowerCase('ru-RU').includes(query));
};

/** Sold lines by category and dish, the best selling first; the search narrows them by dish or category. */
export function waiterReportCategories(rows: readonly WaiterOrdersReportItem[], search = ''): CategoryTotal[] {
  const categories = new Map<string, DishTotal & { dishes: Map<string, DishTotal> }>();
  for (const row of rows) {
    if (!reportMatches(search, row.dishName, row.categoryName)) continue;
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
  return [...categories.values()]
    .map(({ name, quantity, amount, dishes }) => ({ name, quantity, amount, dishes: [...dishes.values()].sort(bySales) }))
    .sort(bySales);
}

/** The share of a dish or a category in everything the «По блюдам» view shows. */
export const dishShare = (amount: number, whole: number) => whole > 0 ? formatReportValue('percent', 100 * amount / whole) : '—';

/** The columns of «По блюдам»; the first one names the row and always stays. */
export const DISH_COLUMNS = [
  { key: 'name', label: 'Категория и блюдо' }, { key: 'quantity', label: 'Кол-во' },
  { key: 'amount', label: 'Сумма' }, { key: 'share', label: 'Доля' },
] as const;
export type DishColumn = typeof DISH_COLUMNS[number]['key'];
export const dishColumnLabel = (key: DishColumn) => DISH_COLUMNS.find((column) => column.key === key)!.label;
export const dishCell = (key: DishColumn, row: DishTotal, whole: number, csv = false) => key === 'quantity' ? formatReportValue('count', row.quantity)
  : key === 'amount' ? formatReportValue('money', row.amount, csv) : key === 'share' ? dishShare(row.amount, whole) : row.name;
export const dishTotalCell = (key: DishColumn, quantity: number, amount: number, csv = false) => key === 'quantity' ? formatReportValue('count', quantity)
  : key === 'amount' ? formatReportValue('money', amount, csv) : '';

/** Every table keeps its own choice of columns; the order lines keep the key they had before the others got one. */
export type ReportColumnView = Exclude<ReportView, 'summary'>;
export const REPORT_COLUMN_PREFERENCES: Record<ReportColumnView, string> = {
  waiters: 'waiter-orders-report:waiters', checks: 'waiter-orders-report:checks', items: 'waiter-orders-report',
  dishes: 'waiter-orders-report:dishes', days: 'waiter-orders-report:days', hours: 'waiter-orders-report:hours',
};
/** The columns the user left in a table, in their order: the first one always stays, unknown keys are dropped. */
export function shownColumnKeys<Key extends string>(saved: readonly string[], all: readonly Key[]): Key[] {
  const [first, ...rest] = all;
  return [first, ...[...new Set(saved)].filter((key): key is Key => rest.includes(key as Key))];
}
export const shownColumns = <Row,>(saved: readonly string[], columns: ReportColumn<Row>[]) =>
  shownColumnKeys(saved, columns.map(({ key }) => key)).flatMap((key) => columns.find((column) => column.key === key) ?? []);

/** The money of the period in the blocks of the cashier's report: payments, figures, kinds of orders, stations, open orders. */
export function summarySections(data: WaiterOrdersReportResponse, t: Translate, stations?: { id: string; name: string }[], csv = false): ReportSection[] {
  // A file for a spreadsheet takes plain numbers, the screen and the print take sums as they are read.
  const amountText = (value: number) => formatReportValue('money', value, csv);
  /** Money that left the revenue: a discount or a refund. */
  const taken = (value: number) => (value ? csv ? '-' : '−' : '') + amountText(value);
  const { totals, kinds, open } = data;
  const merchandise = reportSum(data.stations, (row) => row.amount);
  const share = (amount: number, whole: number) => whole > 0 ? formatReportValue('percent', 100 * amount / whole) : '—';
  const payments: [string, number][] = [[t('Наличные'), totals.cash], [t('Карта'), totals.card], [t('QR'), totals.qr]];
  if (totals.other) payments.push([t('Другое'), totals.other]);
  return [
    { title: t('Выручка'), headings: [t('Оплата'), t('Сумма'), t('Доля')],
      rows: payments.map(([label, amount]) => [label, amountText(amount), share(amount, totals.revenue)]),
      footer: [t('Итого'), amountText(totals.revenue), totals.revenue > 0 ? formatReportValue('percent', 100) : ''] },
    { title: t('Показатели'), headings: [t('Показатель'), t('Значение')],
      rows: [
        [t('Чеков'), String(totals.checks)],
        [t('Средний чек'), totals.checks ? amountText(totals.averageCheck) : '—'],
        [t('Блюд'), String(totals.dishes)],
        [t('До оплаты в среднем'), totals.checks ? durationLabel(totals.averagePaymentSeconds) : '—'],
        [t('Обслуживание'), amountText(totals.service)],
        [t('Доставка'), amountText(totals.deliveryFee)],
        [t('Скидки'), taken(totals.discount)],
        [t('Возвраты'), taken(totals.refunded)],
        [t('ЗП с заказов'), amountText(totals.salary)],
      ] },
    { title: t('По типам заказов'), headings: [t('Тип'), t('Чеков'), t('Сумма'), t('Средний чек')],
      rows: kinds.map((row) => [t(kindLabel(row.kind)), String(row.checks), amountText(row.amount), row.checks ? amountText(row.averageCheck) : '—']),
      footer: [t('Итого'), String(totals.checks), amountText(totals.revenue), totals.checks ? amountText(totals.averageCheck) : '—'] },
    { title: t('По цехам'), headings: [t('Цех'), t('Сумма'), t('Доля')],
      rows: data.stations.map((row) => [t(stationLabel(row.station, stations)), amountText(row.amount), share(row.amount, merchandise)]),
      footer: data.stations.length ? [t('Итого'), amountText(merchandise), ''] : undefined },
    { title: t('Сейчас открыто'), headings: [t('Сотрудник'), t('Заказов'), t('Сумма')],
      rows: open.waiters.map((row) => [t(row.name), String(row.orders), amountText(row.amount)]),
      footer: open.orders ? [t('Итого'), String(open.orders), amountText(open.amount)] : undefined },
  ];
}

/** «Экспорт CSV» / «Печать» of a table view: its rows as sorted on the screen and the «Итого» row. */
export function tableReportOutput<Row>(columns: ReportColumn<Row>[], rows: readonly Row[], sort: ReportSort, csv: boolean, t: Translate): ReportOutput {
  const ordered = sortReportRows(rows, columns, sort);
  return {
    headings: columns.map(({ label }) => t(label)),
    rows: [
      ...ordered.map((row) => columns.map((column) => formatReportValue(column.kind, column.get(row), csv))),
      columns.map((column, index) => index ? reportTotalCell(column, index, ordered, csv) : t('Итого')),
    ],
  };
}

/** «Сводка» as one table: every block under its title, padded to the widest one. */
export function summaryReportOutput(data: WaiterOrdersReportResponse, t: Translate, stations: { id: string; name: string }[] | undefined, csv: boolean): ReportOutput {
  const sections = summarySections(data, t, stations, csv);
  const width = Math.max(...sections.map(({ headings }) => headings.length));
  const pad = (row: string[]) => [...row, ...Array<string>(width - row.length).fill('')];
  return {
    headings: pad([t('Показатель'), t('Значение')]),
    rows: sections.flatMap(({ title, headings, rows, footer }) => [
      pad([title.toLocaleUpperCase('ru-RU')]), pad(headings), ...rows.map(pad), ...(footer ? [pad(footer)] : []),
    ]),
  };
}

export function dishesReportOutput(categories: readonly CategoryTotal[], csv: boolean, t: Translate,
  columns: readonly DishColumn[] = DISH_COLUMNS.map(({ key }) => key)): ReportOutput {
  const quantity = reportSum(categories, (row) => row.quantity);
  const amount = reportSum(categories, (row) => row.amount);
  const extra = columns.filter((key) => key !== 'name');
  return {
    headings: [t('Категория'), t('Блюдо'), ...extra.map((key) => t(dishColumnLabel(key)))],
    rows: [
      ...categories.flatMap((category) => category.dishes.map((dish) => [
        category.name, dish.name, ...extra.map((key) => dishCell(key, dish, amount, csv)),
      ])),
      [t('Итого'), '', ...extra.map((key) => dishTotalCell(key, quantity, amount, csv))],
    ],
  };
}

/** PWA lib/report-output exportCsv: «;» separated, formula-like cells are prefixed with an apostrophe. */
export function reportCsv(headings: string[], rows: string[][]) {
  return [headings, ...rows].map((row) => row.map((value) => {
    const isNegativeNumber = /^-\d+(?:[   ]\d{3})*(?:[.,]\d+)?(?: с|%| сек\.)?$/.test(value);
    const safe = /^\s*[=+@-]/.test(value) && !isNegativeNumber ? "'" + value : value;
    return '"' + safe.replace(/"/g, '""') + '"';
  }).join(';')).join('\r\n');
}
