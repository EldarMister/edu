import type { CashRegisterRef, CashShift, CashShifts, EntryKind, FinanceCategory, PayrollAccrual, TransactionKind } from './api';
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

/**
 * PWA CashShiftsPage: each till keeps its own shift. The open shifts come first (those opened within the period), then the
 * history; `closedTills` are the tills a shift can be opened for. A server older than the tills lists no `registers`:
 * its one shift opens while none is open.
 */
export function cashShiftTills(data: CashShifts | undefined, from: string, to: string) {
  const registers = data?.registers ?? [];
  const several = registers.length > 1;
  const open = data?.open ?? (data?.current ? [data.current] : []);
  const openIds = new Set(open.map(({ id }) => id));
  const closedTills = registers.filter(({ id }) => !open.some(({ registerId }) => registerId === id));
  const history = (data?.history ?? []).filter((shift) => !openIds.has(shift.id));
  const shownOpen = open.filter((shift) => {
    const openDay = financeDay(new Date(shift.openedAt));
    return openDay >= from && openDay <= to;
  });
  const tillOf = (shift: CashShift): CashRegisterRef | undefined => registers.find(({ id }) => id === shift.registerId)
    ?? (shift.registerId ? { id: shift.registerId, number: 0, name: shift.registerName ?? 'Касса' } : undefined);
  const canOpen = closedTills.length > 0 || (!data?.registers && !open.length);
  return { registers, several, open, closedTills, history, rows: [...shownOpen, ...history], tillOf, canOpen };
}

/**
 * PWA PayrollEmployeeCard «Месячная ставка»: the calendar days of the monthly rate over the rate periods.
 * Undefined when the server does not send them (an older server counts worked days instead).
 */
export function payrollMonthlyDays(intervals: readonly { monthlyDays?: number | null }[] | undefined) {
  if (!intervals?.some(({ monthlyDays }) => monthlyDays != null)) return undefined;
  return intervals.reduce((sum, { monthlyDays }) => sum + (monthlyDays ?? 0), 0);
}

/** Selecting every account is the same as no account filter. */
export function cashFlowAccountScope(draft: readonly string[], accounts: { id: string }[]) {
  const known = accounts.filter(({ id }) => draft.includes(id)).map(({ id }) => id);
  return known.length === accounts.length ? [] : [...known].sort();
}

/** A whole calendar month (the current one may end today) is the payroll month: accruals and payouts work there. */
export function payrollWholeMonth(from: string, to: string, today: string) {
  if (!from.endsWith('-01') || from.slice(0, 7) !== to.slice(0, 7)) return false;
  return to === monthEnd(from) || (from.slice(0, 7) === today.slice(0, 7) && to >= today);
}

/** PWA payrollCalendarPeriod: the dates the period picker shows for the payroll month or the chosen range. */
export function payrollCalendarPeriod(month: string, range: { from: string; to: string } | undefined, today: string) {
  if (range) return range;
  const current = today.slice(0, 7);
  const from = (/^\d{4}-(0[1-9]|1[0-2])$/.test(month) && month <= current ? month : current) + '-01';
  return { from, to: monthEnd(from) };
}

function monthEnd(from: string) {
  const end = new Date(from + 'T00:00:00Z');
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  return end.toISOString().slice(0, 10);
}
