import { tableLabel } from '@/lib/format';
import { ORDER_TYPES } from './OrderFulfillmentFields';

type OrderKind = 'dine_in' | 'delivery' | 'pickup';
/** Open orders by waiter: how many each has and their sum. */
export interface TerminalReportOpenGroup {
  orders: number;
  amount: number;
  waiters: { id: string; name: string; orders: number; amount: number }[];
}

/** The cashier's report for a period, as the terminal API returns it. All sums are net of refunds. */
export interface TerminalReportData {
  range: { from: string; to: string };
  totals: {
    revenue: number; checks: number; cash: number; card: number; qr: number; other: number;
    discount: number; service: number; refunded: number; deliveryFee: number; salary: number;
  };
  /** `salary` is what the employee earned from the orders by the percent rates of the payroll. */
  waiters: { id: string; name: string; checks: number; amount: number; service?: number; salary: number }[];
  kinds: { kind: OrderKind; checks: number; amount: number }[];
  /** `gross` is before discounts, `amount` after them: what the station's dishes brought in. */
  stations: { station: string; amount: number; gross?: number; discount?: number }[];
  /** «Продажи по товарам»: every dish at its menu price, returns taken off. A server older than the list has none. */
  products?: { name: string; quantity: number; price: number; amount: number }[];
  /** Promotions of «Скидки и акции»: part of `totals.discount`, by name. A server older than promotions has none. */
  promotions?: { name: string; checks: number; amount: number }[];
  /** All open orders; `working` are still in work, `awaiting` are sent to payment. A server older than the split has neither. */
  open: TerminalReportOpenGroup & { working?: TerminalReportOpenGroup; awaiting?: TerminalReportOpenGroup };
  cancellations?: {
    quantity: number;
    amount: number;
    rows: {
      at: string; orderNumber: string; kind: OrderKind; table: { number: number; name: string | null } | null; waiter: string; by: string;
      name: string; quantity: number; amount: number; reason: string;
    }[];
  };
}

/** The name of a preparation station as the cafe named it; dishes sent to no station are one row. */
export const stationLabel = (station: string, stations: { id: string; name: string }[] = []) => station === 'none' ? 'Без цеха'
  : stations.find(({ id }) => id === station)?.name ?? (station === 'kitchen' ? 'Кухня' : station === 'bar' ? 'Бар' : station);
export const kindLabel = (kind: OrderKind) => ORDER_TYPES.find(({ value }) => value === kind)!.label;
/** Payment methods of the report, in the order they are shown and printed. */
export const reportPayments = (totals: TerminalReportData['totals']) => [
  { label: 'Наличные', amount: totals.cash },
  { label: 'Карта', amount: totals.card },
  { label: 'QR', amount: totals.qr },
  ...(totals.other ? [{ label: 'Другое', amount: totals.other }] : []),
];
/** The bottom line of the report: before discounts and returns, what they took off, and what is left (the revenue). */
export const reportSummary = (totals: TerminalReportData['totals']) => ({
  gross: totals.revenue + totals.discount + totals.refunded, discount: totals.discount, refunded: totals.refunded,
});
const longDay = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
const shortTime = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' });
/** «20 декабря 2026». */
export const reportDay = (iso: string) => longDay.format(new Date(iso)).replace(/\s?г\.$/, '');
/** «20 декабря 2026 00:00». */
export const reportStamp = (iso: string) => `${reportDay(iso)} ${shortTime.format(new Date(iso))}`;
/** «Отчёт за 20 декабря 2026», or a span of days when the period is longer; the end of the range is not part of it. */
export const reportTitle = (range: TerminalReportData['range'], t: (text: string) => string) => {
  const first = reportDay(range.from);
  const last = reportDay(new Date(new Date(range.to).getTime() - 1).toISOString());
  return first === last ? `${t('Отчёт за')} ${first}` : `${t('Отчёт за')} ${first} — ${last}`;
};
/** The average check of the period; nothing when there are no checks. */
export const averageCheck = (totals: TerminalReportData['totals']) => totals.checks ? totals.revenue / totals.checks : 0;
/** The open orders in the two groups of the report, or all of them as one when the server does not split them. */
export const openGroups = (open: TerminalReportData['open']) => open.working && open.awaiting
  ? [{ key: 'working', label: 'В работе', group: open.working }, { key: 'awaiting', label: 'Ждут оплату', group: open.awaiting }]
  : [{ key: 'all', label: 'Открыты', group: open }];
/** Totals of the stations: before discounts, the discounts, and what is left. */
export const stationTotals = (stations: TerminalReportData['stations']) => {
  const amount = stations.reduce((sum, row) => sum + row.amount, 0);
  const discount = stations.reduce((sum, row) => sum + (row.discount ?? 0), 0);
  return { gross: amount + discount, discount, amount };
};
const clock = (date: Date) => date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
const day = (date: Date) => date.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' });
/** The time of an event in the report; with the date too when the period is longer than one day. */
export const reportMoment = (iso: string, range: TerminalReportData['range']) => {
  const date = new Date(iso);
  const long = new Date(range.to).getTime() - new Date(range.from).getTime() > 86_400_000;
  return long ? `${day(date)} ${clock(date)}` : clock(date);
};
/** Where a cancelled dish was: the table, or delivery and pickup by name. */
export const cancellationPlace = (row: NonNullable<TerminalReportData['cancellations']>['rows'][number], t: (text: string) => string) =>
  row.table ? tableLabel(row.table, t('Стол')) : t(kindLabel(row.kind));
