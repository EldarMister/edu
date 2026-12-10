import { ORDER_TYPES } from './OrderFulfillmentFields';

/** The cashier's report for a period, as the terminal API returns it. All sums are net of refunds. */
export interface TerminalReportData {
  range: { from: string; to: string };
  totals: {
    revenue: number; checks: number; cash: number; card: number; qr: number; other: number;
    discount: number; service: number; refunded: number; deliveryFee: number;
  };
  waiters: { id: string; name: string; checks: number; amount: number; service: number }[];
  kinds: { kind: 'dine_in' | 'delivery' | 'pickup'; checks: number; amount: number }[];
  stations: { station: string; amount: number }[];
  open: { orders: number; amount: number; waiters: { id: string; name: string; orders: number; amount: number }[] };
}

export const stationLabel = (station: string) => station === 'kitchen' ? 'Кухня' : station === 'bar' ? 'Бар' : station;
export const kindLabel = (kind: TerminalReportData['kinds'][number]['kind']) => ORDER_TYPES.find(({ value }) => value === kind)!.label;
/** Payment methods of the report, in the order they are shown and printed. */
export const reportPayments = (totals: TerminalReportData['totals']) => [
  { label: 'Наличные', amount: totals.cash },
  { label: 'Карта', amount: totals.card },
  { label: 'QR', amount: totals.qr },
  ...(totals.other ? [{ label: 'Другое', amount: totals.other }] : []),
];
