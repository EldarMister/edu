import { Prisma } from '@prisma/client';
import { purchaseSettlement, purchaseSettlementTotals } from '../warehouse/purchase-settlement';
import { warehouseDay } from '../warehouse/report-range';
import { dayStart, mondayOf, nextDay, WEEKLY_AFTER_DAYS, type overviewRange } from './statistics-overview';

type Db = Prisma.TransactionClient;
type Bounds = { from: Date; to: Date };
type Category = { id: string; name: string; parentId: string | null };

const zero = new Prisma.Decimal(0);
const reversalKey = 'void:';
const OPERATIONS_SHOWN = 30;
export const SALARY_GROUP = 'Зарплата';
export const SUPPLIES_GROUP = 'Продукты и товары';
const NO_CATEGORY = 'Без категории';
/** Payments for supplies are posted to this category; the owner knows them as money spent on products. */
const suppliesCategory = 'поставки';
const key = (name: string) => name.trim().toLocaleLowerCase('ru');
const money = (value: Prisma.Decimal) => value.toDecimalPlaces(2).toNumber();

const entrySelect = { id: true, kind: true, amount: true, occurredAt: true, note: true, pendingCashShift: true, categoryId: true, purchaseId: true,
  account: { select: { name: true } }, salaryAccrual: { select: { employeeName: true } },
  purchase: { select: { number: true, supplier: true } } } satisfies Prisma.FinanceEntrySelect;

/** Money that left the accounts for expenses and salaries, by the day it was paid. Cancelled payments are left out. */
async function paidEntries(db: Db, cafeId: string, { from, to }: Bounds) {
  const occurredAt = { gte: from, lt: to };
  // A cancellation carries the date of the payment it cancels.
  const [entries, reversals] = await Promise.all([
    db.financeEntry.findMany({ where: { cafeId, kind: { in: ['expense', 'salary'] }, cashCustodianId: null, occurredAt },
      select: entrySelect, orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }] }),
    db.financeEntry.findMany({ where: { cafeId, sourceKey: { startsWith: reversalKey }, occurredAt }, select: { sourceKey: true } }),
  ]);
  const cancelled = new Set(reversals.map(({ sourceKey }) => sourceKey!.slice(reversalKey.length)));
  return entries.filter(({ id }) => !cancelled.has(id));
}
type Entry = Awaited<ReturnType<typeof paidEntries>>[number];

/** The top category of an expense, as the owner thinks of it, and the category the payment was posted to. */
function expenseNames(entry: Entry, categories: Map<string, Category>) {
  const own = entry.categoryId ? categories.get(entry.categoryId) : undefined;
  let root = own;
  const visited = new Set<string>();
  while (root?.parentId && !visited.has(root.id)) {
    visited.add(root.id);
    root = categories.get(root.parentId) ?? root;
    if (visited.has(root.id)) break;
  }
  if (entry.purchaseId || root && key(root.name) === suppliesCategory) {
    return { group: SUPPLIES_GROUP, part: own && own !== root ? own.name : null };
  }
  if (!own) return { group: entry.kind === 'salary' ? SALARY_GROUP : NO_CATEGORY, part: null };
  return { group: root!.name.trim(), part: own !== root ? own.name : null };
}

/** Supplies received in the period and what is still owed for them: a supply without a payment is not in the expenses. */
async function receivedSupplies(db: Db, cafeId: string, { from, to }: Bounds) {
  const range = { gte: from, lt: to };
  const purchases = await db.purchase.findMany({ where: { cafeId, status: 'completed', OR: [{ effectiveAt: range }, { effectiveAt: null, date: range }] },
    select: { id: true, status: true, totalAmount: true, settlementKnownAt: true, settlementOpeningPaid: true } });
  const totals = await purchaseSettlementTotals(db, purchases);
  let received = zero, debt = zero, untracked = 0;
  for (const purchase of purchases) {
    const settlement = purchaseSettlement(purchase, totals.get(purchase.id));
    received = received.add(purchase.totalAmount).sub(settlement.returnedAmount ?? 0);
    debt = debt.add(settlement.debtAmount ?? 0);
    if (settlement.paymentStatus === 'untracked') untracked++;
  }
  return { count: purchases.length, received: money(received), debt: money(debt), untracked };
}

/** What paid checks brought by Bishkek day, refunds taken off: the same money as the revenue of the overview. */
async function revenueByDay(db: Db, cafeId: string, { from, to }: Bounds) {
  return db.$queryRaw<{ day: string; revenue: Prisma.Decimal }[]>`
    SELECT to_char(closed_at + interval '6 hours', 'YYYY-MM-DD') AS day, SUM(final_amount - COALESCE(refunded_amount, 0)) AS revenue
    FROM orders
    WHERE cafe_id = ${cafeId} AND status = 'paid'
      AND closed_at >= ${from}::timestamptz AT TIME ZONE 'UTC' AND closed_at < ${to}::timestamptz AT TIME ZONE 'UTC'
    GROUP BY 1`;
}

/**
 * Rent and power are paid once a month: days of one month from its first compare with the same dates of the month before,
 * not with as many days back, where the payment of the first would be missed.
 */
export function expensesRange(range: ReturnType<typeof overviewRange>): ReturnType<typeof overviewRange> {
  const month = range.from.slice(0, 7);
  if (!range.previous || !range.from.endsWith('-01') || range.to.slice(0, 7) !== month) return range;
  const lastOfPrevious = warehouseDay(new Date(+range.current.from - 1));
  const wholeMonth = nextDay(range.to).endsWith('-01');
  const sameDate = lastOfPrevious.slice(0, 8) + range.to.slice(8);
  const from = lastOfPrevious.slice(0, 8) + '01', to = wholeMonth || sameDate > lastOfPrevious ? lastOfPrevious : sameDate;
  return { ...range, previous: { from: dayStart(from), to: dayStart(nextDay(to)) },
    previousRange: { from, to, days: Number(to.slice(8)), cutAt: null } };
}

/** What the money of a period went on: rent, power, salaries, products. */
export async function readStatisticsExpenses(db: Db, cafeId: string, range: ReturnType<typeof overviewRange>, showSupplies: boolean) {
  const [entries, before, categoryRows, sales, accruals, supplies] = await Promise.all([
    paidEntries(db, cafeId, range.current),
    range.previous ? paidEntries(db, cafeId, range.previous) : null,
    db.financeCategory.findMany({ where: { cafeId, kind: { in: ['expense', 'both'] } }, select: { id: true, name: true, parentId: true, systemKey: true } }),
    revenueByDay(db, cafeId, range.current),
    db.salaryAccrual.findMany({ where: { cafeId, voidedAt: null, month: { gte: range.from.slice(0, 7), lte: range.to.slice(0, 7) } },
      select: { amount: true, payments: { select: { amount: true } } } }),
    showSupplies ? receivedSupplies(db, cafeId, range.current) : null,
  ]);
  const categories = new Map<string, Category>(categoryRows.map((row) => [row.id, row]));

  const weekly = range.days > WEEKLY_AFTER_DAYS;
  const series = new Map<string, { amount: Prisma.Decimal; revenue: Prisma.Decimal }>();
  const bucketOf = (day: string) => weekly ? mondayOf(day) : day;
  for (let day = range.from; day <= range.to; day = nextDay(day)) series.set(bucketOf(day), { amount: zero, revenue: zero });
  let revenue = zero;
  for (const row of sales) {
    const bucket = series.get(bucketOf(row.day));
    revenue = revenue.add(row.revenue);
    if (bucket) bucket.revenue = bucket.revenue.add(row.revenue);
  }

  type Group = { name: string; amount: Prisma.Decimal; previous: Prisma.Decimal; count: number; parts: Map<string, { name: string; amount: Prisma.Decimal }>; entries: Entry[] };
  const groups = new Map<string, Group>();
  const group = (name: string) => {
    const found: Group = groups.get(key(name)) ?? { name, amount: zero, previous: zero, count: 0, parts: new Map(), entries: [] };
    groups.set(key(name), found);
    return found;
  };
  let total = zero, previousTotal = zero, pending = zero;
  for (const entry of entries) {
    // Money taken from an open till joins the finances when its shift is closed.
    if (entry.pendingCashShift) { pending = pending.sub(entry.amount); continue; }
    const { group: name, part } = expenseNames(entry, categories);
    const row = group(name), spent = entry.amount.negated();
    row.amount = row.amount.add(spent);
    row.count++;
    const partName = part ?? '';
    const partRow = row.parts.get(key(partName)) ?? { name: partName, amount: zero };
    partRow.amount = partRow.amount.add(spent);
    row.parts.set(key(partName), partRow);
    if (row.entries.length < OPERATIONS_SHOWN) row.entries.push(entry);
    total = total.add(spent);
    const bucket = series.get(bucketOf(warehouseDay(entry.occurredAt)));
    if (bucket) bucket.amount = bucket.amount.add(spent);
  }
  for (const entry of before ?? []) {
    if (entry.pendingCashShift) continue;
    const row = group(expenseNames(entry, categories).group);
    row.previous = row.previous.sub(entry.amount);
    previousTotal = previousTotal.sub(entry.amount);
  }
  const unpaidSalary = accruals.reduce((sum, { amount, payments }) =>
    sum.add(Prisma.Decimal.max(0, payments.reduce((left, payment) => left.add(payment.amount), amount))), zero);

  return {
    range: { from: range.from, to: range.to, days: range.days, allTime: range.allTime },
    previousRange: range.previousRange,
    total: money(total),
    previousTotal: before ? money(previousTotal) : null,
    revenue: money(revenue),
    pending: money(pending),
    unpaidSalary: money(unpaidSalary),
    supplies,
    /** Without own categories the owner has nowhere to post rent or power. */
    hasCategories: categoryRows.some(({ name, systemKey }) => !systemKey && key(name) !== suppliesCategory),
    groups: [...groups.values()].sort((left, right) => right.amount.comparedTo(left.amount) || right.previous.comparedTo(left.previous) || left.name.localeCompare(right.name, 'ru'))
      .map((row) => ({
        name: row.name, amount: money(row.amount), previous: before ? money(row.previous) : null, count: row.count,
        parts: row.parts.size > 1 || !row.parts.has('') && row.parts.size ? [...row.parts.values()].sort((left, right) => right.amount.comparedTo(left.amount))
          .map((part) => ({ name: part.name || null, amount: money(part.amount) })) : [],
        operations: row.entries.map((entry) => ({ id: entry.id, occurredAt: entry.occurredAt, amount: money(entry.amount.negated()), note: entry.note,
          account: entry.account.name, party: entry.salaryAccrual?.employeeName ?? entry.purchase?.supplier ?? null, purchaseNumber: entry.purchase?.number ?? null })),
      })),
    series: [...series].map(([bucket, row]) => ({ [weekly ? 'week' : 'date']: bucket, amount: money(row.amount), revenue: money(row.revenue) })),
  };
}
