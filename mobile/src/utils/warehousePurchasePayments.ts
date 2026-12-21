import { warehouseDateTimeIso, warehouseLocalTime } from '@/utils/warehouseTiming';

/** PWA warehouse/PurchasePaymentFields.tsx (dev c815864f): payment rows of the supply form. */

export type RecordedPurchasePayment = {
  id: string; accountId?: string; accountName: string; amount: number; occurredAt: string; note: string | null;
  reversedAt: string | null; reversible: boolean;
};
export type PurchasePaymentInput = { accountId: string; amount: number; occurredAt?: string; note?: string };

export type PurchasePaymentRow = {
  key: string;
  original?: RecordedPurchasePayment;
  accountId: string;
  amount: string;
  date: string;
  time: string;
  /** The Bishkek minute a new row was added at: left as it is, the server takes the time of saving. */
  startedAt?: string;
};

const money = (value: number) => Math.round((value + Number.EPSILON * Math.abs(value)) * 100) / 100;
const local = (instant?: string | Date) => {
  const { date, time } = warehouseLocalTime(instant);
  return `${date}T${time}`;
};

export function recordedPaymentRows(payments: RecordedPurchasePayment[] = []): PurchasePaymentRow[] {
  return payments.filter((payment) => !payment.reversedAt).map((payment) => {
    const { date, time } = warehouseLocalTime(payment.occurredAt);
    return { key: payment.id, original: payment, accountId: payment.accountId ?? '', amount: String(payment.amount), date, time };
  });
}

export function newPaymentRow(key: string, accountId: string, amount: number, now: Date = new Date()): PurchasePaymentRow {
  const startedAt = local(now);
  const [date, time] = startedAt.split('T');
  return { key, accountId, amount: String(amount), date, time, startedAt };
}

export function paymentChanged(row: PurchasePaymentRow) {
  return !row.original || row.accountId !== (row.original.accountId ?? '') || Number(row.amount.replace(',', '.')) !== row.original.amount
    || `${row.date}T${row.time}` !== local(row.original.occurredAt);
}

/** What the rows change: new and edited payments, reversed ones, row errors and the change of the paid amount. */
export function paymentDraft(rows: PurchasePaymentRow[], initialRows: PurchasePaymentRow[], now: Date = new Date()) {
  const changed = rows.filter(paymentChanged);
  const changedIds = new Set(changed.map((row) => row.key));
  const unchangedIds = new Set(rows.filter((row) => !changedIds.has(row.key)).map((row) => row.key));
  const reversePayments = initialRows.filter((row) => !unchangedIds.has(row.key)).map((row) => row.key);
  const errors = new Map<string, string>();
  const payments: PurchasePaymentInput[] = [];
  for (const row of changed) {
    const amount = Number(row.amount.replace(',', '.'));
    const wall = `${row.date}T${row.time}`;
    const resolved = warehouseDateTimeIso({ date: row.date, time: row.time });
    const occurredAt = row.original && local(row.original.occurredAt) === wall
      ? row.original.occurredAt : wall === row.startedAt ? undefined : resolved;
    if (!row.accountId) errors.set(row.key, 'Выберите счёт.');
    else if (!row.amount.trim() || !Number.isFinite(amount) || amount <= 0 || Math.abs(amount - money(amount)) > 1e-8)
      errors.set(row.key, 'Введите сумму больше нуля с точностью до сотых.');
    else if (!occurredAt && wall !== row.startedAt || occurredAt && Date.parse(occurredAt) > now.getTime())
      errors.set(row.key, 'Укажите дату и время оплаты не позже текущего.');
    else payments.push({ accountId: row.accountId, amount, ...(occurredAt ? { occurredAt } : {}),
      ...(row.original?.note ? { note: row.original.note } : {}) });
  }
  const amountChange = money(rows.reduce((sum, row) => {
    const amount = Number(row.amount.replace(',', '.'));
    return sum + (Number.isFinite(amount) && amount > 0 ? money(amount) : 0);
  }, 0) - initialRows.reduce((sum, row) => sum + Number(row.amount), 0));
  return { payments, reversePayments, errors, amountChange, dirty: changed.length > 0 || reversePayments.length > 0 };
}
