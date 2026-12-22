import { NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { overviewRange } from '../admin/statistics-overview';
import { historicalCostRoutes, historicalCosts, statisticsMovementSelect, statisticsOrderSelect } from '../admin/statistics-reports';
import { checkSale } from '../finance/profit-loss';
import { netOrderAmount, netPaymentAmount } from '../orders/order-net';
import { warehouseDay } from '../warehouse/report-range';
import { keptBonuses } from './loyalty-rules';

const DAY = 86_400_000;
const money = (value: number) => new Prisma.Decimal(value).toDecimalPlaces(2).toNumber();
const figures = () => ({ revenue: 0, profit: 0, checks: 0, spent: 0, earned: 0 });
type Figures = ReturnType<typeof figures>;

/** «Отчёт» клиента: the statistics of sales, but only for the checks of one guest. Inclusive Bishkek days. */
export async function clientReport(db: Prisma.TransactionClient, cafeId: string, clientId: string,
  query: { from?: string; to?: string }, showCosts: boolean, now = new Date()) {
  const client = await db.loyaltyClient.findFirst({ where: { id: clientId, cafeId }, include: { group: true } });
  if (!client) throw new NotFoundException('Клиент не найден');
  const where = { cafeId, loyaltyClientId: clientId, status: 'paid' as const };
  const first = await db.order.findFirst({ where: { ...where, closedAt: { not: null } }, orderBy: { closedAt: 'asc' }, select: { closedAt: true } });
  const range = overviewRange(query, now, first?.closedAt ?? null);
  const today = warehouseDay(now), todayStart = new Date(`${today}T00:00:00+06:00`);
  const orders = await db.order.findMany({
    where: { ...where, OR: [{ closedAt: { gte: range.current.from, lt: range.current.to } }, { closedAt: { gte: todayStart } }] },
    orderBy: { closedAt: 'desc' },
    select: { ...statisticsOrderSelect, orderNumber: true, loyaltyLines: true, loyaltyDiscount: true, paymentStatus: true },
  });
  const movements = showCosts && orders.length ? await db.stockMovement.findMany({ where: { sourceType: 'order',
    type: { in: ['sale', 'return', 'writeoff'] }, sourceId: { in: orders.map(({ id }) => id) } }, select: statisticsMovementSelect }) : [];
  const routes = historicalCostRoutes(movements), costs = historicalCosts(routes);

  const total = figures(), current = figures();
  const days = new Map<string, Figures>();
  if (range.days <= 400) {
    for (let at = +range.current.from; at < +range.current.to; at += DAY) days.set(warehouseDay(new Date(at)), figures());
  }
  /** How the guest pays: money of each method and the checks it was used in. */
  const methods = { cash: { amount: 0, checks: 0 }, card: { amount: 0, checks: 0 }, qr: { amount: 0, checks: 0 }, other: { amount: 0, checks: 0 },
    bonuses: { amount: 0, checks: 0 } };
  type Method = keyof typeof methods;
  const dishes = new Map<string, { name: string; quantity: number; revenue: number }>();
  const checks = [];
  for (const order of orders) {
    const sale = checkSale(order, costs, routes);
    const kept = keptBonuses(order.loyaltyLines, order.items);
    const row: Figures = { revenue: sale.paid, profit: sale.itemSales - sale.itemCost - sale.tax,
      checks: order.paymentStatus === 'refunded' ? 0 : 1, spent: kept.spent / 100, earned: kept.earned / 100 };
    const add = (to: Figures) => { for (const key of Object.keys(row) as (keyof Figures)[]) to[key] += row[key]; };
    const day = warehouseDay(order.closedAt!);
    if (day === today) add(current);
    if (order.closedAt! < range.current.from || order.closedAt! >= range.current.to) continue;
    add(total);
    if (!days.has(day)) days.set(day, figures());
    add(days.get(day)!);
    const paid = new Map<Method, number>([['bonuses', row.spent]]);
    for (const payment of order.payments.filter(({ status }) => status === 'paid')) {
      const method: Method = payment.method === 'cash' || payment.method === 'card' || payment.method === 'qr' ? payment.method : 'other';
      paid.set(method, (paid.get(method) ?? 0) + netPaymentAmount(payment).toNumber());
    }
    for (const [method, amount] of paid) if (amount > 0) {
      methods[method].amount += amount;
      methods[method].checks += 1;
    }
    for (const { item, quantity, revenue } of sale.lines) {
      const name = item.dishVariantNameSnapshot ? `${item.dishNameSnapshot} · ${item.dishVariantNameSnapshot}` : item.dishNameSnapshot;
      const dish = dishes.get(name) ?? { name, quantity: 0, revenue: 0 };
      dish.quantity += quantity;
      dish.revenue += revenue;
      dishes.set(name, dish);
    }
    checks.push({ id: order.id, orderNumber: order.orderNumber, closedAt: order.closedAt, total: Number(netOrderAmount(order)),
      refunded: order.paymentStatus === 'refunded', discount: Number(order.loyaltyDiscount), spent: row.spent, earned: row.earned });
  }
  const output = (row: Figures) => ({ revenue: money(row.revenue), profit: showCosts ? money(row.profit) : null, checks: row.checks,
    avgCheck: row.checks ? money(row.revenue / row.checks) : 0, spent: money(row.spent), earned: money(row.earned) });
  const entries = await db.loyaltyEntry.findMany({ where: { cafeId, clientId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 100,
    select: { id: true, kind: true, amount: true, balance: true, comment: true, actorName: true, createdAt: true, order: { select: { orderNumber: true } } } });
  return {
    client: { id: client.id, name: client.name, cardNumber: client.cardNumber, phone: client.phone, fromApp: !!client.guestId,
      balance: Number(client.balance), totalPaid: Number(client.totalPaid), checks: client.checks, lastVisitAt: client.lastVisitAt,
      createdAt: client.createdAt, group: { name: client.group.name, program: client.group.program, percent: Number(client.group.percent) } },
    range: { from: range.from, to: range.to },
    today: output(current), total: output(total),
    days: [...days].sort(([a], [b]) => a.localeCompare(b)).map(([day, row]) => ({ day, ...output(row) })),
    methods: Object.fromEntries(Object.entries(methods).map(([method, { amount, checks }]) => [method, { amount: money(amount), checks }])) as typeof methods,
    dishes: [...dishes.values()].filter(({ quantity }) => quantity > 0).sort((a, b) => b.quantity - a.quantity || b.revenue - a.revenue).slice(0, 10)
      .map((dish) => ({ ...dish, revenue: money(dish.revenue) })),
    recentChecks: checks.slice(0, 50),
    entries: entries.map(({ order, ...entry }) => ({ ...entry, amount: Number(entry.amount), balance: Number(entry.balance), orderNumber: order?.orderNumber ?? null })),
  };
}
