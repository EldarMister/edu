import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { checkSale, profitLossFigures, readProfitLossLedger, type CheckSales } from '../finance/profit-loss';
import { netOrderAmount, netPaymentAmount } from '../orders/order-net';
import { warehouseDay } from '../warehouse/report-range';
import { saleCosts, statisticsMovementSelect, statisticsOrderSelect } from './statistics-reports';

export type OverviewAccess = { costs: boolean; profitLoss: boolean };
type Bounds = { from: Date; to: Date };
type Order = Prisma.OrderGetPayload<{ select: typeof statisticsOrderSelect }>;
type Sale = ReturnType<typeof checkSale>;
type Bucket = { revenue: number; checks: number; salesProfit: number; salesCost: number };
type Product = { dishId: string | null; variantId: string | null; name: string; category: string;
  quantity: number; revenue: number; cost: number; costUnknown: boolean; tax: number; taxUnknown: boolean };
type Totals = CheckSales & { checks: number; itemsSold: number; discounts: number; refundAmount: number; refundChecks: number };

const DAY = 86_400_000;
const BISHKEK_OFFSET = 6 * 3_600_000;
const PAGE = 2000;
export const WEEKLY_AFTER_DAYS = 92;
const METHODS = ['cash', 'card', 'qr', 'other'] as const;

const money = (value: number) => new Prisma.Decimal(value).toDecimalPlaces(2).toNumber();
const quantity = (value: number) => new Prisma.Decimal(value).toDecimalPlaces(3).toNumber();
export const dayStart = (day: string) => new Date(`${day}T00:00:00+06:00`);
export const nextDay = (day: string) => warehouseDay(new Date(+dayStart(day) + DAY));
const isoWeekday = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay() || 7;
export const mondayOf = (day: string) => warehouseDay(new Date(+dayStart(day) - (isoWeekday(day) - 1) * DAY));
const localTime = (date: Date) => new Date(+date + BISHKEK_OFFSET);
const isDay = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(+dayStart(value)) && warehouseDay(dayStart(value)) === value;

/**
 * Inclusive Bishkek days. Without `from` the range starts at the first paid check.
 * When the range ends today, the previous period stops at the same time of day.
 */
export function overviewRange(query: { from?: string; to?: string }, now: Date, firstPaid: Date | null) {
  for (const value of [query.from, query.to]) {
    if (value && !isDay(value)) throw new BadRequestException('Дата должна быть в формате ГГГГ-ММ-ДД');
  }
  const today = warehouseDay(now);
  const to = query.to && query.to < today ? query.to : today;
  const allTime = !query.from;
  let from = query.from || (firstPaid ? warehouseDay(firstPaid) : to);
  if (from > to) {
    if (!allTime) throw new BadRequestException('Начало периода позже его конца');
    from = to;
  }
  const current: Bounds = { from: dayStart(from), to: dayStart(nextDay(to)) };
  const days = Math.round((+current.to - +current.from) / DAY);
  const cut = to === today;
  const previous = allTime ? null : {
    from: new Date(+current.from - days * DAY),
    to: cut ? new Date(+now - days * DAY) : current.from,
  };
  return {
    from, to, days, allTime, current, previous,
    previousRange: previous && { from: warehouseDay(previous.from), to: warehouseDay(new Date(+current.from - 1)), days,
      cutAt: cut ? localTime(now).toISOString().slice(11, 16) : null },
  };
}

function emptyTotals(): Totals {
  return { receipts: 0, itemSales: 0, deliverySales: 0, tax: 0, itemCost: 0, salesCostIncomplete: false, stockLoss: 0, stockLossIncomplete: false,
    checks: 0, itemsSold: 0, discounts: 0, refundAmount: 0, refundChecks: 0 };
}

/** A fully refunded check is no longer a check: it leaves the check count and the average check. */
function countsAsCheck(order: Order) {
  return !(Number(order.refundedAmount ?? 0) > 0 && netOrderAmount(order).lte(0));
}

function addBucket(bucket: Bucket | undefined, revenue: number, counted: boolean, salesProfit: number, salesCost: number) {
  if (!bucket) return;
  bucket.revenue += revenue;
  bucket.checks += counted ? 1 : 0;
  bucket.salesProfit += salesProfit;
  bucket.salesCost += salesCost;
}

/** Visit every paid check closed in the bounds, page by page, with its sale and cost figures. */
async function eachCheck(db: Prisma.TransactionClient, bounds: Bounds, withCosts: boolean, visit: (order: Order, sale: Sale) => void) {
  let afterId: string | undefined;
  for (;;) {
    const checks = await db.order.findMany({ where: { status: 'paid', closedAt: { gte: bounds.from, lt: bounds.to }, id: { gt: afterId } },
      take: PAGE, orderBy: { id: 'asc' }, select: statisticsOrderSelect });
    if (!checks.length) return;
    afterId = checks[checks.length - 1].id;
    const movements = withCosts ? await db.stockMovement.findMany({ where: { sourceType: 'order',
      type: { in: ['sale', 'return', 'writeoff'] }, sourceId: { in: checks.map(({ id }) => id) } }, select: statisticsMovementSelect }) : [];
    const costs = saleCosts(movements);
    for (const order of checks) visit(order, checkSale(order, costs));
    if (checks.length < PAGE) return;
  }
}

function addTotals(totals: Totals, order: Order, sale: Sale) {
  totals.receipts += sale.paid;
  totals.itemSales += sale.itemSales;
  totals.deliverySales += sale.delivery;
  totals.tax += sale.tax;
  totals.itemCost += sale.itemCost;
  totals.salesCostIncomplete ||= sale.costIncomplete;
  totals.stockLoss += sale.stockLoss;
  totals.stockLossIncomplete ||= sale.stockLossIncomplete;
  totals.checks += countsAsCheck(order) ? 1 : 0;
  totals.discounts += Number(order.discountAmount ?? 0);
  const refunded = Number(order.refundedAmount ?? 0);
  if (refunded > 0) {
    totals.refundAmount += refunded;
    totals.refundChecks++;
  }
  for (const line of sale.lines) totals.itemsSold += line.quantity;
}

function addPayments(payments: Map<string, { amount: number; checks: number }>, order: Order) {
  const confirmed = order.payments.filter(({ status }) => status === 'paid');
  // Older closed checks can have only a method and a check total.
  const rows = order.payments.length ? confirmed
    : order.paymentMethod ? [{ method: order.paymentMethod, amount: order.finalAmount, refundedAmount: order.refundedAmount }] : [];
  const used = new Map<string, number>();
  for (const payment of rows) {
    const method = payment.method === 'cash' || payment.method === 'card' || payment.method === 'qr' ? payment.method : 'other';
    used.set(method, (used.get(method) ?? 0) + netPaymentAmount(payment).toNumber());
  }
  for (const [method, amount] of used) {
    const row = payments.get(method)!;
    row.amount += amount;
    row.checks += amount > 0 ? 1 : 0;
  }
}

function addProducts(products: Map<string, Product>, sale: Sale) {
  for (const line of sale.lines) {
    const { item } = line;
    const name = item.dishVariantNameSnapshot ? `${item.dishNameSnapshot} · ${item.dishVariantNameSnapshot}` : item.dishNameSnapshot;
    const key = item.dishId ? `dish:${item.dishId}|variant:${item.dishVariantId ?? ''}` : `name:${name}`;
    const product = products.get(key) ?? { dishId: item.dishId, variantId: item.dishVariantId, name,
      category: item.dish?.category.name ?? 'Без категории', quantity: 0, revenue: 0, cost: 0, costUnknown: false, tax: 0, taxUnknown: false };
    product.quantity += line.quantity;
    product.revenue += line.revenue;
    product.cost += line.knownCost;
    product.costUnknown ||= line.costUnknown;
    product.tax += line.tax ?? 0;
    product.taxUnknown ||= line.tax == null && line.revenue !== 0;
    products.set(key, product);
  }
}

function totalsOutput(totals: Totals, pl: ReturnType<typeof profitLossFigures> | null, access: OverviewAccess) {
  const figure = (value: number, partial: boolean) => ({ value: money(value), partial });
  return {
    revenue: {
      receipts: money(totals.receipts),
      products: money(totals.itemSales),
      delivery: money(totals.deliverySales),
      service: money(totals.receipts - totals.itemSales - totals.deliverySales),
      otherIncome: pl ? money(pl.otherIncome) : null,
      income: pl ? money(pl.income) : null,
    },
    checks: totals.checks,
    avgCheck: totals.checks ? money(totals.receipts / totals.checks) : 0,
    itemsSold: quantity(totals.itemsSold),
    discounts: money(totals.discounts),
    refunds: { amount: money(totals.refundAmount), checks: totals.refundChecks },
    salesCost: access.costs ? figure(totals.itemCost, totals.salesCostIncomplete) : null,
    salesTax: money(totals.tax),
    salesProfit: access.costs ? figure(totals.itemSales - totals.itemCost - totals.tax, totals.salesCostIncomplete) : null,
    stockLosses: pl ? { ...figure(pl.inventory + pl.writeoffs + pl.cancelled + pl.revaluation, pl.stockLossesIncomplete),
      inventory: money(pl.inventory), writeoffs: money(pl.writeoffs), cancelled: money(pl.cancelled), revaluation: money(pl.revaluation) } : null,
    expenses: pl ? figure(pl.expenses, pl.expenseIncomplete) : null,
    netProfit: pl ? figure(pl.afterTax, pl.profitIncomplete) : null,
  };
}

async function periodTotals(db: Prisma.TransactionClient, bounds: Bounds, access: OverviewAccess, cafeId: string | null,
  visit?: (order: Order, sale: Sale) => void) {
  const withProfitLoss = access.profitLoss && !!cafeId;
  const ledger = withProfitLoss ? await readProfitLossLedger(db, cafeId!, bounds) : null;
  const totals = emptyTotals();
  await eachCheck(db, bounds, access.costs || withProfitLoss, (order, sale) => {
    addTotals(totals, order, sale);
    visit?.(order, sale);
  });
  return totalsOutput(totals, ledger ? profitLossFigures(totals, ledger) : null, access);
}

/** Statistics overview: headline figures, the previous period, charts, best sellers and items with no sales. */
export async function buildStatisticsOverview(db: Prisma.TransactionClient, range: ReturnType<typeof overviewRange>,
  access: OverviewAccess, cafeId: string | null, enabledMethods: string[]) {
  const weekly = range.days > WEEKLY_AFTER_DAYS;
  const series = new Map<string, Bucket>();
  const weekdays = Array.from({ length: 7 }, (_, index) => ({ weekday: index + 1, days: 0, revenue: 0, checks: 0 }));
  for (let day = range.from; day <= range.to; day = nextDay(day)) {
    const key = weekly ? mondayOf(day) : day;
    if (!series.has(key)) series.set(key, { revenue: 0, checks: 0, salesProfit: 0, salesCost: 0 });
    weekdays[isoWeekday(day) - 1].days++;
  }
  const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, revenue: 0, checks: 0 }));
  const payments = new Map(METHODS.map((method) => [method as string, { amount: 0, checks: 0 }]));
  const products = new Map<string, Product>();

  const totals = await periodTotals(db, range.current, access, cafeId, (order, sale) => {
    const closedAt = order.closedAt!;
    const day = warehouseDay(closedAt);
    const counted = countsAsCheck(order);
    const salesProfit = sale.itemSales - sale.itemCost - sale.tax;
    addBucket(series.get(weekly ? mondayOf(day) : day), sale.paid, counted, salesProfit, sale.itemCost);
    const weekday = weekdays[isoWeekday(day) - 1];
    weekday.revenue += sale.paid;
    weekday.checks += counted ? 1 : 0;
    const hour = hours[localTime(closedAt).getUTCHours()];
    hour.revenue += sale.paid;
    hour.checks += counted ? 1 : 0;
    addPayments(payments, order);
    addProducts(products, sale);
  });
  const previous = range.previous ? await periodTotals(db, range.previous, access, cafeId) : null;

  const sold = [...products.values()];
  const soldDishes = new Set(sold.filter((product) => product.dishId && product.quantity > 0).map(({ dishId }) => dishId!));
  const top = sold.filter((product) => product.quantity > 0)
    .sort((left, right) => right.quantity - left.quantity || right.revenue - left.revenue || left.name.localeCompare(right.name, 'ru'))
    .slice(0, 10);
  const [menu, catalogue] = await Promise.all([
    db.dish.findMany({ where: { id: { in: [...new Set(top.flatMap(({ dishId }) => dishId ? [dishId] : []))] } },
      select: { id: true, name: true, category: { select: { name: true } }, variants: { select: { id: true, name: true } } } }),
    db.dish.findMany({
      where: { isActive: true, archivedAt: null, createdAt: { lt: range.current.to }, category: { isActive: true, archivedAt: null } },
      select: { id: true, name: true, isSet: true, catalogKind: true, category: { select: { name: true } } },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    }),
  ]);
  const current = new Map(menu.map((dish) => [dish.id, dish]));
  // Sales by category, as the category was named when the item was sold.
  const byCategory = new Map<string, { name: string; quantity: number; revenue: number; cost: number }>();
  for (const product of sold) {
    const row = byCategory.get(product.category) ?? { name: product.category, quantity: 0, revenue: 0, cost: 0 };
    row.quantity += product.quantity;
    row.revenue += product.revenue;
    row.cost += product.cost;
    byCategory.set(product.category, row);
  }
  const unsold = catalogue.filter(({ id }) => !soldDishes.has(id));

  return {
    range: { from: range.from, to: range.to, days: range.days, allTime: range.allTime },
    previousRange: range.previousRange,
    access,
    totals,
    previous,
    series: {
      days: [...series].map(([key, bucket]) => ({
        [weekly ? 'week' : 'date']: key,
        revenue: money(bucket.revenue),
        checks: bucket.checks,
        avgCheck: bucket.checks ? money(bucket.revenue / bucket.checks) : 0,
        salesCost: access.costs ? money(bucket.salesCost) : null,
        salesProfit: access.costs ? money(bucket.salesProfit) : null,
      })),
      weekdays: weekdays.map((row) => ({ ...row, revenue: money(row.revenue) })),
      hours: hours.map((row) => ({ ...row, revenue: money(row.revenue) })),
    },
    payments: METHODS.flatMap((method) => {
      const row = payments.get(method)!;
      const shown = row.amount !== 0 || row.checks > 0 || method !== 'other' && enabledMethods.includes(method);
      return shown ? [{ method, amount: money(row.amount), checks: row.checks }] : [];
    }),
    categories: [...byCategory.values()].filter((row) => row.quantity > 0 || row.revenue !== 0)
      .sort((left, right) => right.revenue - left.revenue || left.name.localeCompare(right.name, 'ru'))
      .map((row) => ({ name: row.name, quantity: quantity(row.quantity), revenue: money(row.revenue), cost: access.costs ? money(row.cost) : null })),
    topProducts: top.map((product) => {
      const dish = product.dishId ? current.get(product.dishId) : undefined;
      const variant = dish && product.variantId ? dish.variants.find(({ id }) => id === product.variantId) : undefined;
      const name = dish ? (variant ? `${dish.name} · ${variant.name}` : product.variantId ? product.name : dish.name) : product.name;
      const partial = product.costUnknown || product.taxUnknown;
      return {
        key: product.dishId ? `dish:${product.dishId}|variant:${product.variantId ?? ''}` : `name:${product.name}`,
        dishId: dish ? product.dishId : null,
        variantId: product.variantId,
        name,
        category: dish?.category.name ?? product.category,
        quantity: quantity(product.quantity),
        revenue: money(product.revenue),
        cost: access.costs ? { value: money(product.cost), partial: product.costUnknown } : null,
        profit: access.costs ? { value: money(product.revenue - product.cost - product.tax), partial } : null,
      };
    }),
    unsold: {
      count: unsold.length,
      items: unsold.slice(0, 50).map((dish) => ({ dishId: dish.id, name: dish.name, category: dish.category.name,
        kind: dish.isSet ? 'set' : dish.catalogKind === 'goods' ? 'goods' : 'recipe' })),
    },
  };
}
