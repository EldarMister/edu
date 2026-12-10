import { ORDER_TYPES } from './OrderFulfillmentFields';

/** The cashier's report for a period, as the terminal API returns it. All sums are net of refunds. */
export interface TerminalReportData {
  range: { from: string; to: string };
  totals: {
    revenue: number; checks: number; cash: number; card: number; qr: number; other: number;
    discount: number; service: number; refunded: number; deliveryFee: number; salary: number;
  };
  /** `salary` is what the employee earned from the orders by the percent rates of the payroll. */
  waiters: { id: string; name: string; checks: number; amount: number; salary: number }[];
  kinds: { kind: 'dine_in' | 'delivery' | 'pickup'; checks: number; amount: number }[];
  stations: { station: string; amount: number }[];
  open: { orders: number; amount: number; waiters: { id: string; name: string; orders: number; amount: number }[] };
}

/** The name of a preparation station as the cafe named it; dishes sent to no station are one row. */
export const stationLabel = (station: string, stations: { id: string; name: string }[] = []) => station === 'none' ? 'Без цеха'
  : stations.find(({ id }) => id === station)?.name ?? (station === 'kitchen' ? 'Кухня' : station === 'bar' ? 'Бар' : station);
export const kindLabel = (kind: TerminalReportData['kinds'][number]['kind']) => ORDER_TYPES.find(({ value }) => value === kind)!.label;
/** Payment methods of the report, in the order they are shown and printed. */
export const reportPayments = (totals: TerminalReportData['totals']) => [
  { label: 'Наличные', amount: totals.cash },
  { label: 'Карта', amount: totals.card },
  { label: 'QR', amount: totals.qr },
  ...(totals.other ? [{ label: 'Другое', amount: totals.other }] : []),
];
