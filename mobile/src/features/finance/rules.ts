import type { EntryKind, FinanceCategory, PayrollAccrual, TransactionKind } from './api';
import { financeDateTime, financeDay, financeMoney } from './format';

export const choice = ({ id, name }: { id: string; name: string }) => ({ value: id, label: name, translate: false });

export function acceptsTransaction(category: FinanceCategory, kind: TransactionKind) {
  return kind !== 'transfer' && (category.kind === 'both' || category.kind === kind);
}

/** PWA category-options `categoryAccepts`. */
export function categoryAccepts(category: Pick<FinanceCategory, 'kind'>, kind: EntryKind) {
  return (kind === 'income' || kind === 'expense') && (category.kind === kind || category.kind === 'both');
}

/** System category that receives the card/QR processing fee when a cash shift closes. */
export function isAutomaticFeeCategory(category?: Pick<FinanceCategory, 'systemKey'> | null) {
  return category?.systemKey === 'payment-processing-fees';
}

export function categoryAncestors<T extends Pick<FinanceCategory, 'id' | 'parentId'>>(category: T, byId: Map<string, T>) {
  const ancestors: T[] = [];
  const visited = new Set([category.id]);
  for (let id = category.parentId; id && !visited.has(id);) {
    const parent = byId.get(id);
    if (!parent) break;
    visited.add(id);
    ancestors.push(parent);
    id = parent.parentId;
  }
  return ancestors;
}

export function categoryChoices<T extends Pick<FinanceCategory, 'id' | 'name' | 'parentId'>>(
  categories: T[], accepts: (category: T) => boolean = () => true,
) {
  const byId = new Map(categories.map((category) => [category.id, category]));
  return categories.filter(accepts).map((category) => ({
    ...choice(category),
    label: [...categoryAncestors(category, byId).reverse().map(({ name }) => name), category.name].join(' / '),
  })).sort((a, b) => a.label.localeCompare(b.label, 'ru'));
}

export function compatibleParent(categories: FinanceCategory[], parent: FinanceCategory, childId?: string): boolean {
  const byId = new Map(categories.map((category) => [category.id, category]));
  const seen = new Set<string>();
  for (let ancestor: string | null = parent.id; ancestor; ancestor = byId.get(ancestor)?.parentId ?? null) {
    if (ancestor === childId || seen.has(ancestor)) return false;
    seen.add(ancestor);
  }
  return true;
}

export function transactionDate(date: string, time: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const value = new Date(date + 'T' + time + ':00+06:00');
  return !Number.isNaN(value.getTime()) && financeDay(value) === date ? value : null;
}

/** PWA TransactionForm «Часы транзакции» / «Минуты транзакции»: one or two digits each, padded to `чч:мм`. */
export function transactionTime(hour: string, minute: string) {
  if (!/^\d{1,2}$/.test(hour) || !/^\d{1,2}$/.test(minute) || Number(hour) > 23 || Number(minute) > 59) return null;
  return hour.padStart(2, '0') + ':' + minute.padStart(2, '0');
}

/** PWA SalaryAccrualCard operation column. */
export function salaryPaymentLabel(payment: { reversalOf: string | null; reversedAt: string | null }) {
  return payment.reversalOf ? 'Отмена выплаты' : payment.reversedAt ? 'Выплата отменена' : 'Выплата';
}

/** PWA CashFlowAccountFilter caption: the account name, «Счета · N» or «Счёт». */
export function cashFlowAccountCaption(accounts: { id: string; name: string }[], selected: readonly string[]) {
  const chosen = accounts.filter(({ id }) => selected.includes(id));
  return chosen.length === 1 ? chosen[0].name : chosen.length > 1 ? 'Счета · ' + chosen.length : 'Счёт';
}

/** PWA PayoutForm «Что выплатить» option. */
export function payoutOptionLabel(entry: Pick<PayrollAccrual, 'supplemental' | 'createdAt' | 'amount' | 'paidAmount'>) {
  return `${entry.supplemental ? 'Доплата' : 'Зарплата'} от ${financeDateTime(entry.createdAt)} · остаток ${financeMoney(entry.amount - entry.paidAmount)}`;
}

/** `2026-11` → `11.2026`, as the PWA payroll forms print the settlement month. */
export const payrollMonthDots = (month: string) => month.split('-').reverse().join('.');

/** Selecting every account is the same as no account filter. */
export function cashFlowAccountScope(draft: readonly string[], accounts: { id: string }[]) {
  const known = accounts.filter(({ id }) => draft.includes(id)).map(({ id }) => id);
  return known.length === accounts.length ? [] : [...known].sort();
}
