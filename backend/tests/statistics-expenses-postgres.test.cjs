require('ts-node/register/transpile-only');
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { tenantPrismaMiddleware, runWithTenant } = require('../src/tenant/tenant-context.ts');
const { overviewRange } = require('../src/admin/statistics-overview.ts');
const { expensesRange, readStatisticsExpenses } = require('../src/admin/statistics-expenses.ts');
const { StatisticsController } = require('../src/admin/statistics.controller.ts');

const url = process.env.ORDER_FEATURE_TEST_DATABASE_URL;
if (url && (!['localhost', '127.0.0.1'].includes(new URL(url).hostname) || !new URL(url).pathname.includes('test'))) {
  throw new Error('Only a dedicated local test database is allowed');
}

const NOW = new Date('2026-12-25T08:00:00Z');
const DECEMBER = overviewRange({ from: '2026-12-01', to: '2026-12-25' }, NOW, null);

test('PostgreSQL: where the money went, by the category the owner knows', { skip: !url }, async (t) => {
  const db = new PrismaClient({ datasourceUrl: url });
  db.$use(tenantPrismaMiddleware);
  const cafeIds = [];
  t.after(async () => { await db.cafe.deleteMany({ where: { id: { in: cafeIds } } }).catch(() => {}); await db.$disconnect(); });
  async function cafe(run) {
    const { id: cafeId } = await db.cafe.create({ data: { name: 'Expenses ' + randomUUID() } });
    cafeIds.push(cafeId);
    await runWithTenant({ cafeId }, async () => {
      const account = await db.financeAccount.create({ data: { cafeId, name: 'Касса', type: 'cash' } });
      const category = (name, extra = {}) => db.financeCategory.create({ data: { cafeId, name, kind: 'expense', ...extra } });
      const spend = (amount, day, extra = {}) => db.financeEntry.create({ data: { cafeId, accountId: account.id, kind: 'expense',
        amount: -amount, occurredAt: new Date(day + 'T12:00:00+06:00'), ...extra } });
      const read = (range = DECEMBER, supplies = true) => readStatisticsExpenses(db, cafeId, range, supplies);
      await run({ cafeId, account, category, spend, read });
    });
  }

  await t.test('groups by the top category, leaves cancelled and foreign payments out and compares with the previous period', () => cafe(async (kit) => {
    const { cafeId, account, category, spend, read } = kit;
    const utilities = await category('Коммунальные услуги'), power = await category('Электричество', { parentId: utilities.id });
    const rent = await category('Аренда'), hidden = await category('Поставки', { showInProfitLoss: false });
    await spend(1000, '2026-12-02', { categoryId: rent.id });
    await spend(300, '2026-12-03', { categoryId: power.id, note: 'За ноябрь' });
    await spend(50, '2026-12-03', { categoryId: utilities.id });
    await spend(700, '2026-12-04', { categoryId: hidden.id });
    await spend(20, '2026-12-05');
    const mistake = await spend(5000, '2026-12-05', { categoryId: rent.id });
    await db.financeEntry.create({ data: { cafeId, accountId: account.id, kind: 'adjustment', amount: 5000, occurredAt: mistake.occurredAt, sourceKey: 'void:' + mistake.id } });
    const owner = await db.user.create({ data: { name: 'Owner', role: 'OWNER', phone: randomUUID(), passwordHash: 'test' } });
    const shift = await db.cashShift.create({ data: { cafeId, accountId: account.id, openedById: owner.id, openingAmount: 0, openedAt: new Date('2026-12-06T02:00:00Z') } });
    await spend(90, '2026-12-06', { categoryId: rent.id, cashShiftId: shift.id, pendingCashShift: true });
    await spend(800, '2026-11-10', { categoryId: rent.id });
    // A payment dated by another day belongs to the day the money left.
    await spend(40, '2026-12-07', { categoryId: utilities.id, dealDate: new Date('2026-10-01') });
    await db.financeEntry.create({ data: { cafeId, accountId: account.id, kind: 'income', amount: 9999, occurredAt: new Date('2026-12-04T06:00:00Z') } });
    await cafe(async (other) => { await other.spend(12345, '2026-12-04'); });

    // Late in the evening of December 3 in Bishkek; the refund comes off, an unpaid check does not count.
    const hall = await db.hall.create({ data: { cafeId, name: 'Hall' } }), table = await db.table.create({ data: { cafeId, hallId: hall.id, number: 1 } });
    let checks = 0;
    const check = (closedAt, finalAmount, extra = {}) => db.order.create({ data: { cafeId, tableId: table.id, waiterId: owner.id, orderNumber: String(++checks), status: 'paid', closedAt: new Date(closedAt), finalAmount, ...extra } });
    await check('2026-12-03T17:59:00Z', 900, { refundedAmount: 100 });
    await check('2026-12-03T18:00:00Z', 60);
    await check('2026-11-30T17:59:00Z', 7000);
    await check('2026-12-04T10:00:00Z', 5000, { status: 'cancelled' });

    const report = await read();
    assert.equal(report.revenue, 860);
    assert.deepEqual(report.series.filter(({ revenue }) => revenue).map(({ date, revenue }) => [date, revenue]), [['2026-12-03', 800], ['2026-12-04', 60]]);
    assert.deepEqual(report.groups.map(({ name, amount, previous, count }) => [name, amount, previous, count]), [
      ['Аренда', 1000, 800, 1], ['Продукты и товары', 700, 0, 1], ['Коммунальные услуги', 390, 0, 3], ['Без категории', 20, 0, 1]]);
    assert.deepEqual(report.groups[2].parts, [{ name: 'Электричество', amount: 300 }, { name: null, amount: 90 }]);
    assert.deepEqual([report.total, report.previousTotal, report.pending], [2110, 800, 90]);
    assert.equal(report.series.length, 25);
    assert.deepEqual(report.series.filter(({ amount }) => amount).map(({ date, amount }) => ({ date, amount })), [{ date: '2026-12-02', amount: 1000 }, { date: '2026-12-03', amount: 350 },
      { date: '2026-12-04', amount: 700 }, { date: '2026-12-05', amount: 20 }, { date: '2026-12-07', amount: 40 }]);
    assert.equal(report.groups[2].operations.find(({ amount }) => amount === 300).note, 'За ноябрь');
    assert.equal(report.hasCategories, true);
  }));

  await t.test('salaries are what was paid out; the rest is still owed', () => cafe(async ({ cafeId, spend, read, category }) => {
    const accrual = await db.salaryAccrual.create({ data: { cafeId, userId: randomUUID(), employeeName: 'Повар', month: '2026-12', amount: 30000, actorId: randomUUID(), requestKey: randomUUID() } });
    await db.salaryAccrual.create({ data: { cafeId, userId: randomUUID(), employeeName: 'Ошибка', month: '2026-12', amount: 777, voidedAt: NOW, actorId: randomUUID(), requestKey: randomUUID() } });
    await spend(12000, '2026-12-10', { kind: 'salary', salaryAccrualId: accrual.id });
    const wages = await category('Зарплата');
    await spend(3000, '2026-12-11', { categoryId: wages.id, note: 'Аванс' });
    const report = await read();
    assert.deepEqual(report.groups.map(({ name, amount, count }) => [name, amount, count]), [['Зарплата', 15000, 2]]);
    assert.equal(report.groups[0].operations.find(({ amount }) => amount === 12000).party, 'Повар');
    assert.equal(report.unpaidSalary, 18000);
  }));

  await t.test('a supply counts as spent when it is paid for, and the debt is shown apart', () => cafe(async ({ cafeId, spend, read }) => {
    const date = new Date('2026-12-08T06:00:00Z');
    const supply = (totalAmount) => db.purchase.create({ data: { cafeId, supplier: 'Рынок', date, effectiveAt: date, status: 'completed', totalAmount, settlementKnownAt: date } });
    const paid = await supply(4000);
    await supply(1500);
    await spend(4000, '2026-12-09', { purchaseId: paid.id });
    const report = await read();
    assert.deepEqual(report.groups.map(({ name, amount }) => [name, amount]), [['Продукты и товары', 4000]]);
    assert.equal(report.groups[0].operations[0].party, 'Рынок');
    assert.deepEqual(report.supplies, { count: 2, received: 5500, debt: 1500, untracked: 0 });
    assert.equal(report.hasCategories, false);
    assert.equal((await read(DECEMBER, false)).supplies, null);
  }));
});

test('a month compares with the same dates of the month before', () => {
  const previous = (from, to, now = NOW) => { const { previousRange, previous: bounds } = expensesRange(overviewRange({ from, to }, now, null));
    return [previousRange.from, previousRange.to, bounds.from.toISOString(), bounds.to.toISOString()]; };
  assert.deepEqual(previous('2026-12-01', '2026-12-25'), ['2026-11-01', '2026-11-25', '2026-10-31T18:00:00.000Z', '2026-11-25T18:00:00.000Z']);
  assert.deepEqual(previous('2026-11-01', '2026-11-30').slice(0, 2), ['2026-10-01', '2026-10-31']);
  assert.deepEqual(previous('2026-03-01', '2026-03-30').slice(0, 2), ['2026-02-01', '2026-02-28']);
  assert.deepEqual(previous('2026-01-01', '2026-01-10').slice(0, 2), ['2025-12-01', '2025-12-10']);
  assert.deepEqual(previous('2026-12-10', '2026-12-19').slice(0, 2), ['2026-11-30', '2026-12-09']);
  assert.equal(expensesRange(overviewRange({}, NOW, NOW)).previous, null);
});

test('expenses are closed to those who do not see the finances', () => {
  const calls = [];
  const controller = new StatisticsController({ expenses: (...args) => calls.push(args) });
  const admin = (sections) => ({ id: 'a', role: 'ADMIN', cafeId: 'cafe', permissions: { sections: { statistics: true, ...sections }, actions: {} } });
  assert.throws(() => controller.expenses({}, admin({})), /финансовым отчётам/);
  controller.expenses({}, admin({ finance: true }));
  controller.expenses({}, { id: 'o', role: 'OWNER', cafeId: 'cafe' });
  assert.deepEqual(calls, [[{}, 'cafe', false], [{}, 'cafe', true]]);
});
