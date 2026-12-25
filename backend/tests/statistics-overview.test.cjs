require('ts-node/register/transpile-only');
const assert = require('node:assert/strict');
const test = require('node:test');
const { Prisma } = require('@prisma/client');
const { buildStatisticsOverview, overviewRange } = require('../src/admin/statistics-overview.ts');
const { buildStatisticsReports } = require('../src/admin/statistics-reports.ts');
const { StatisticsController } = require('../src/admin/statistics.controller.ts');
const { readProfitLoss } = require('../src/finance/profit-loss.ts');

const NOW = new Date('2026-12-08T08:00:00Z'); // 14:00 in Bishkek
const full = { costs: true, profitLoss: true };

function line(id, dishId, name, price, extra = {}) {
  return { id, dishId, dishVariantId: null, dishNameSnapshot: name, dishVariantNameSnapshot: null, quantity: 1, refundedQuantity: 0,
    priceSnapshot: price, discountAmount: 0, finalPrice: price, stockSourceLineId: null, stockAccountingSnapshot: null,
    dish: { category: { id: 'snacks', name: 'Закуски' } }, ...extra };
}
function check(id, closedAt, items, payments, extra = {}) {
  const finalAmount = items.reduce((sum, item) => sum + item.finalPrice, 0);
  return { id, createdAt: new Date(+new Date(closedAt) - 600_000), closedAt: new Date(closedAt), waiterId: 'alice', waiter: { name: 'Алиса' },
    finalAmount, paymentMethod: payments[0].method, discountAmount: 0, refundedAmount: 0, serviceChargeAmount: 0, deliveryFee: 0,
    payments: payments.map((payment) => ({ status: 'paid', refundedAmount: 0, ...payment })), taxes: [], refunds: [], items, ...extra };
}
function sale(order, item, cost) {
  return { type: 'sale', sourceType: 'order', sourceId: order.id, orderItemId: item.id, saleLineId: null, saleCycle: 0,
    warehouseKey: 'main', ingredientId: `${item.id}-stock`, change: -1, costAtMoment: cost, costKnown: true, recipeSnapshot: null };
}

/** Control run PARITY 1208 from the audit: 2 checks for 400, cost 90, write-off 30, expense 20. */
const fries = line('fries-1', 'fries', 'Фри', 250);
const lemonade = line('lemonade-1', 'lemonade', 'Лимонад', 150);
const first = check('a-check', '2026-12-01T07:00:00Z', [fries], [{ method: 'cash', amount: 250 }]);
const second = check('b-check', '2026-12-01T08:30:00Z', [lemonade], [{ method: 'qr', amount: 150 }]);
const control = {
  orders: [first, second],
  movements: [sale(first, fries, 60), sale(second, lemonade, 30)],
  stock: [{ at: new Date('2026-12-01T10:00:00Z'), source: 'writeoff', value: new Prisma.Decimal(30), incomplete: false }],
  ledger: [{ at: new Date('2026-12-01T11:00:00Z'), kind: 'expense', category: 'Аренда', amount: new Prisma.Decimal(-20) }],
};
const menu = [
  { id: 'fries', name: 'Картофель фри', isSet: false, catalogKind: 'recipe', category: { name: 'Закуски' }, variants: [] },
  { id: 'lemonade', name: 'Лимонад', isSet: false, catalogKind: 'goods', category: { name: 'Напитки' }, variants: [] },
  { id: 'tea', name: 'Чай', isSet: false, catalogKind: 'recipe', category: { name: 'Напитки' }, variants: [] },
  { id: 'combo', name: 'Сет «Обед»', isSet: true, catalogKind: 'recipe', category: { name: 'Сеты' }, variants: [] },
];

function database({ orders = [], movements = [], stock = [], ledger = [], dishes = menu } = {}, calls = {}) {
  const inside = (at, from, to) => at >= from && at < to;
  return {
    order: { findMany: async ({ where, take }) => orders
      .filter((order) => inside(order.closedAt, where.closedAt.gte, where.closedAt.lt) && (!where.id?.gt || order.id > where.id.gt))
      .sort((left, right) => left.id.localeCompare(right.id)).slice(0, take) },
    stockMovement: { findMany: async ({ where }) => {
      calls.movements = (calls.movements ?? 0) + 1;
      return movements.filter((movement) => where.sourceId.in.includes(movement.sourceId));
    } },
    dish: { findMany: async ({ where }) => where.id ? dishes.filter((dish) => where.id.in.includes(dish.id)) : dishes },
    $queryRaw: async (strings, ...values) => {
      calls.ledger = (calls.ledger ?? 0) + 1;
      const [from, to] = values.filter((value) => value instanceof Date);
      const rows = strings.join('?').includes('stock_movements') ? stock : ledger;
      return rows.filter((row) => inside(row.at, from, to));
    },
  };
}

const overview = (data, query, access = full, calls) =>
  buildStatisticsOverview(database(data, calls), overviewRange(query, NOW, null), access, 'cafe', ['cash', 'card', 'qr']);

test('control scenario: 400 revenue, 200 average check, 90 cost, 310 sales profit, 260 net profit', async () => {
  const result = await overview(control, { from: '2026-12-01', to: '2026-12-01' });
  const { totals } = result;
  assert.deepEqual(totals.revenue, { receipts: 400, products: 400, delivery: 0, service: 0, otherIncome: 0, income: 400 });
  assert.equal(totals.checks, 2);
  assert.equal(totals.avgCheck, 200);
  assert.equal(totals.itemsSold, 2);
  assert.deepEqual(totals.salesCost, { value: 90, partial: false });
  assert.deepEqual(totals.salesProfit, { value: 310, partial: false });
  assert.deepEqual(totals.stockLosses, { value: 30, partial: false, inventory: 0, writeoffs: 30, cancelled: 0, revaluation: 0 });
  assert.deepEqual(totals.expenses, { value: 20, partial: false });
  assert.deepEqual(totals.netProfit, { value: 260, partial: false });

  assert.deepEqual(result.series.days, [{ date: '2026-12-01', revenue: 400, checks: 2, avgCheck: 200, salesCost: 90, salesProfit: 310 }]);
  assert.equal(result.categories.reduce((sum, row) => sum + row.revenue, 0), 400);
  assert.equal(result.categories.reduce((sum, row) => sum + row.cost, 0), 90);
  assert.deepEqual(result.series.weekdays.filter(({ days }) => days), [{ weekday: 2, days: 1, revenue: 400, checks: 2 }]);
  assert.deepEqual(result.series.hours.filter(({ checks }) => checks), [
    { hour: 13, revenue: 250, checks: 1 }, { hour: 14, revenue: 150, checks: 1 }]);
  assert.equal(result.series.hours.length, 24);
  assert.deepEqual(result.payments, [
    { method: 'cash', amount: 250, checks: 1 }, { method: 'card', amount: 0, checks: 0 }, { method: 'qr', amount: 150, checks: 1 }]);
  assert.deepEqual(result.topProducts.map(({ name, category, quantity, revenue, cost, profit }) => [name, category, quantity, revenue, cost, profit]), [
    ['Картофель фри', 'Закуски', 1, 250, { value: 60, partial: false }, { value: 190, partial: false }],
    ['Лимонад', 'Напитки', 1, 150, { value: 30, partial: false }, { value: 120, partial: false }],
  ]);
  assert.deepEqual(result.unsold, { count: 2, items: [
    { dishId: 'tea', name: 'Чай', category: 'Напитки', kind: 'recipe' },
    { dishId: 'combo', name: 'Сет «Обед»', category: 'Сеты', kind: 'set' },
  ] });
  assert.deepEqual(result.previousRange, { from: '2026-11-30', to: '2026-11-30', days: 1, cutAt: null });
  assert.equal(result.previous.checks, 0);
  assert.deepEqual(result.previous.netProfit, { value: 0, partial: false });
});

test('overview net profit and product revenue reconcile with P&L and the products report', async () => {
  const result = await overview(control, { from: '2026-12-01', to: '2026-12-01' });
  const { rows } = await readProfitLoss(database(control), 'cafe', { from: new Date('2026-11-30T18:00:00Z'), to: new Date('2026-12-01T18:00:00Z') });
  const value = (label) => rows.find((row) => row.label === label).value;
  assert.equal(value('Прибыль после налогообложения'), result.totals.netProfit.value);
  assert.equal(value('Себестоимость продаж'), result.totals.salesCost.value);
  assert.equal(value('Доходы'), result.totals.revenue.income);
  const products = buildStatisticsReports(control.orders, control.movements, true).products;
  assert.equal(products.reduce((sum, row) => sum + row.revenue, 0), result.totals.revenue.products);
});

test('a refund made the next day reduces the day of the original check', async () => {
  const refunded = { ...first, finalAmount: 400, refundedAmount: 150, items: [{ ...fries, finalPrice: 400 }],
    payments: [{ method: 'cash', amount: 400, status: 'paid', refundedAmount: 150 }] };
  const day = await overview({ orders: [refunded] }, { from: '2026-12-01', to: '2026-12-01' });
  assert.equal(day.totals.revenue.receipts, 250);
  assert.equal(day.totals.checks, 1);
  assert.deepEqual(day.totals.refunds, { amount: 150, checks: 1 });
  assert.deepEqual(day.payments[0], { method: 'cash', amount: 250, checks: 1 });
  const next = await overview({ orders: [refunded] }, { from: '2026-12-02', to: '2026-12-02' });
  assert.equal(next.totals.revenue.receipts, 0);
  assert.deepEqual(next.totals.refunds, { amount: 0, checks: 0 });
});

test('a fully refunded check leaves the check count and the average check in the overview and the reports', async () => {
  const returned = { ...second, refundedAmount: 150, items: [{ ...lemonade, refundedQuantity: 1 }],
    payments: [{ method: 'qr', amount: 150, status: 'paid', refundedAmount: 150 }] };
  const result = await overview({ orders: [first, returned] }, { from: '2026-12-01', to: '2026-12-01' });
  assert.equal(result.totals.revenue.receipts, 250);
  assert.equal(result.totals.checks, 1);
  assert.equal(result.totals.avgCheck, 250);
  assert.deepEqual(result.totals.refunds, { amount: 150, checks: 1 });
  assert.deepEqual(result.payments.find(({ method }) => method === 'qr'), { method: 'qr', amount: 0, checks: 0 });
  assert.equal(result.unsold.items.some(({ dishId }) => dishId === 'lemonade'), true);
  assert.deepEqual(result.topProducts.map(({ dishId }) => dishId), ['fries']);

  const reports = buildStatisticsReports([first, returned], [], false);
  assert.deepEqual([reports.sales[0].orders, reports.sales[0].avgCheck], [1, 250]);
  assert.equal(reports.payments[0].orders, 1);
  assert.deepEqual([reports.staff[0].orders, reports.staff[0].avgCheck, reports.staff[0].avgSeconds], [1, 250, 600]);
  const onlyReturned = buildStatisticsReports([returned], [], false);
  assert.deepEqual([onlyReturned.sales[0].orders, onlyReturned.sales[0].avgCheck, onlyReturned.staff[0].avgSeconds], [0, 0, null]);
});

test('partially known cost: the known part is shown and every figure built on it is marked partial', async () => {
  const result = await overview({ ...control, movements: [control.movements[0]] }, { from: '2026-12-01', to: '2026-12-01' });
  assert.deepEqual(result.totals.salesCost, { value: 60, partial: true });
  assert.deepEqual(result.totals.salesProfit, { value: 340, partial: true });
  assert.deepEqual(result.totals.netProfit, { value: 290, partial: true });
  assert.deepEqual(result.totals.expenses, { value: 20, partial: false });
  assert.deepEqual(result.topProducts[1].cost, { value: 0, partial: true });
  assert.deepEqual(result.topProducts[1].profit, { value: 150, partial: true });
});

test('fields closed by permissions come back as null and their data is not read', async () => {
  const calls = {};
  const result = await overview(control, { from: '2026-12-01', to: '2026-12-01' }, { costs: false, profitLoss: false }, calls);
  assert.deepEqual([calls.movements, calls.ledger], [undefined, undefined]);
  const { totals } = result;
  assert.deepEqual([totals.revenue.receipts, totals.revenue.otherIncome, totals.revenue.income], [400, null, null]);
  for (const key of ['salesCost', 'salesProfit', 'stockLosses', 'expenses', 'netProfit']) assert.equal(totals[key], null, key);
  assert.equal(result.series.days[0].salesProfit, null);
  assert.deepEqual([result.topProducts[0].cost, result.topProducts[0].profit], [null, null]);
  assert.equal(result.previous.netProfit, null);

  const pl = await overview(control, { from: '2026-12-01', to: '2026-12-01' }, { costs: false, profitLoss: true });
  assert.deepEqual([pl.totals.salesCost, pl.totals.netProfit], [null, { value: 260, partial: false }]);
});

test('overview access follows the products report for costs and the P&L report for profit', () => {
  const controller = new StatisticsController({ overview: (_query, access) => access });
  const admin = (sections, actions) => ({ role: 'ADMIN', cafeId: 'cafe', permissions: { sections: { statistics: true, ...sections }, actions } });
  assert.deepEqual(controller.overview({}, { role: 'OWNER', cafeId: 'cafe', permissions: {} }), { costs: true, profitLoss: true });
  assert.deepEqual(controller.overview({}, admin({}, {})), { costs: false, profitLoss: false });
  assert.deepEqual(controller.overview({}, admin({ warehouse: true, finance: true }, { warehouseCosts: true })), { costs: false, profitLoss: true });
  assert.deepEqual(controller.overview({}, admin({ warehouse: true }, { warehouseCosts: true, warehouseReports: true })), { costs: true, profitLoss: false });
});

test('ranges: inclusive Bishkek days, the same time of day for a period ending today, all time and errors', () => {
  const week = overviewRange({ from: '2026-12-02', to: '2026-12-08' }, NOW, null);
  assert.deepEqual([week.days, week.current.from, week.current.to], [7, new Date('2026-12-01T18:00:00Z'), new Date('2026-12-08T18:00:00Z')]);
  assert.deepEqual(week.previousRange, { from: '2026-11-25', to: '2026-12-01', days: 7, cutAt: '14:00' });
  assert.deepEqual(week.previous, { from: new Date('2026-11-24T18:00:00Z'), to: new Date('2026-12-01T08:00:00Z') });

  const future = overviewRange({ from: '2026-12-08', to: '2027-01-01' }, NOW, null);
  assert.equal(future.to, '2026-12-08');
  const all = overviewRange({}, NOW, new Date('2026-11-19T20:00:00Z'));
  assert.deepEqual([all.from, all.to, all.allTime, all.previous, all.previousRange], ['2026-11-20', '2026-12-08', true, null, null]);
  assert.deepEqual(overviewRange({}, NOW, null).from, '2026-12-08');
  assert.throws(() => overviewRange({ from: '2026-12-05', to: '2026-12-01' }, NOW, null), /позже/);
  assert.throws(() => overviewRange({ from: '2026-13-01' }, NOW, null), /ГГГГ-ММ-ДД/);
  assert.throws(() => overviewRange({ from: '2026-02-30' }, NOW, null), /ГГГГ-ММ-ДД/);
});

test('days fold into Monday weeks after 92 days, keeping empty days as zeros', async () => {
  const result = await overview(control, { from: '2026-08-01', to: '2026-12-01' });
  assert.equal(result.series.days[0].week, '2026-07-27');
  const week = result.series.days.find((row) => row.week === '2026-11-30');
  assert.deepEqual(week, { week: '2026-11-30', revenue: 400, checks: 2, avgCheck: 200, salesCost: 90, salesProfit: 310 });
  assert.ok(result.series.days.every((row) => row.date === undefined));
  const short = await overview(control, { from: '2026-11-29', to: '2026-12-01' });
  assert.deepEqual(short.series.days.map(({ date, revenue }) => [date, revenue]), [['2026-11-29', 0], ['2026-11-30', 0], ['2026-12-01', 400]]);
  assert.deepEqual(short.series.weekdays.map(({ days }) => days), [1, 1, 0, 0, 0, 0, 1]);
});
