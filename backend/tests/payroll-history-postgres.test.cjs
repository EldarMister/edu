require('ts-node/register/transpile-only');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const { PrismaClient } = require('@prisma/client');
const { syncEmployeeSalary } = require('../src/finance/employee-salary.ts');
const { currentPayrollMonth, payrollPeriodReport, payrollReport, shiftEarnings } = require('../src/finance/payroll.ts');
const { FinanceService } = require('../src/finance/finance.service.ts');

const databaseUrl = process.env.ORDER_FEATURE_TEST_DATABASE_URL;
if (databaseUrl && (!['localhost', '127.0.0.1'].includes(new URL(databaseUrl).hostname)
  || !new URL(databaseUrl).pathname.includes('test'))) throw new Error('Only a dedicated local test database is allowed');

test('PostgreSQL: salary history survives reassignment and deletion, final settlement and bonuses stay separate', {
  skip: !databaseUrl,
}, async () => {
  const db = new PrismaClient({ datasourceUrl: databaseUrl });
  const cafe = await db.cafe.create({ data: { name: 'Payroll history ' + randomUUID() } });
  const cafeId = cafe.id;
  const currentMonth = currentPayrollMonth();
  const previous = new Date(currentMonth + '-01T00:00:00Z');
  previous.setUTCMonth(previous.getUTCMonth() - 1);
  const previousMonth = previous.toISOString().slice(0, 7);
  try {
    const owner = await db.user.create({ data: { cafeId, name: 'Owner', role: 'OWNER', phone: randomUUID(), passwordHash: 'fixture' } });
    const oldPosition = await db.staffPosition.create({ data: { cafeId, name: 'Официант тест', role: 'WAITER', permissions: {} } });
    const newPosition = await db.staffPosition.create({ data: { cafeId, name: 'Старший официант', role: 'WAITER', permissions: {} } });
    for (const [positionId, hourly] of [[oldPosition.id, 100], [newPosition.id, 200]]) {
      await db.staffPositionSalaryRate.create({ data: { cafeId, positionId, effectiveDay: previousMonth + '-01', hourly } });
    }
    const worker = await db.user.create({ data: {
      cafeId, name: 'Сотрудник', role: 'WAITER', phone: randomUUID(), passwordHash: 'fixture', positionId: oldPosition.id,
    } });
    await syncEmployeeSalary(db, cafeId, [worker.id], previousMonth + '-01');
    for (const month of [previousMonth, currentMonth]) {
      await db.waiterShift.create({ data: {
        cafeId, waiterId: worker.id, status: 'closed',
        startedAt: new Date(month + '-01T10:00:00+06:00'), endedAt: new Date(month + '-01T12:00:00+06:00'),
      } });
    }
    await db.user.update({ where: { id: worker.id }, data: { positionId: newPosition.id, isActive: false } });
    await syncEmployeeSalary(db, cafeId, [worker.id], currentMonth + '-02');
    await db.waiterShift.create({ data: {
      cafeId, waiterId: worker.id, status: 'closed',
      startedAt: new Date(currentMonth + '-02T10:00:00+06:00'), endedAt: new Date(currentMonth + '-02T12:00:00+06:00'),
    } });
    await db.staffPosition.delete({ where: { id: oldPosition.id } });
    const oldReport = await payrollReport(db, cafeId, previousMonth);
    const oldRow = oldReport.staff.find(({ userId }) => userId === worker.id);
    assert.equal(oldRow.position, 'Официант тест');
    assert.equal(oldRow.positionId, oldPosition.id);
    assert.equal(oldRow.estimate, 200);
    assert.equal(oldRow.available, 200);

    const finance = new FinanceService(db, { log: async () => {} });
    await finance.accrueCalculated(owner, { userId: worker.id, month: previousMonth, amount: 200, requestKey: randomUUID() });
    await finance.accrue(owner, { userId: worker.id, month: currentMonth, amount: 50, supplemental: true, requestKey: randomUUID() });
    const before = (await payrollReport(db, cafeId, currentMonth)).staff.find(({ userId }) => userId === worker.id);
    assert.equal(before.estimate, 600);
    assert.equal(before.available, 600);
    assert.equal(before.supplementalAccrued, 50);
    const base = await finance.accrueCalculated(owner, { userId: worker.id, month: currentMonth, amount: 600, requestKey: randomUUID() });
    const account = await db.financeAccount.create({ data: { cafeId, name: 'Банк', type: 'noncash' } });
    await finance.paySalary(owner, base.id, { accountId: account.id, amount: 100, requestKey: randomUUID() });
    const after = (await payrollReport(db, cafeId, currentMonth)).staff.find(({ userId }) => userId === worker.id);
    assert.equal(after.available, 0);
    assert.equal(after.accrued, 650);
    assert.equal(after.paid, 100);
    assert.equal(after.due, 550);

    await db.employeeSalaryOverride.createMany({ data: [
      { cafeId, userId: worker.id, effectiveDay: currentMonth + '-02', usePosition: false, hourly: 350 },
      { cafeId, userId: worker.id, effectiveDay: currentMonth + '-04', usePosition: true },
    ] });
    // Position changes still record history, but an active personal rate wins.
    await db.staffPositionSalaryRate.create({ data: { cafeId, positionId: newPosition.id, effectiveDay: currentMonth + '-03', hourly: 250 } });
    await syncEmployeeSalary(db, cafeId, [worker.id], currentMonth + '-03');
    for (const day of ['03', '04']) await db.waiterShift.create({ data: {
      cafeId, waiterId: worker.id, status: 'closed',
      startedAt: new Date(`${currentMonth}-${day}T09:00:00+06:00`), endedAt: new Date(`${currentMonth}-${day}T10:00:00+06:00`),
    } });
    const personal = (await payrollReport(db, cafeId, currentMonth)).staff.find(({ userId }) => userId === worker.id);
    assert.equal(personal.hourlyPay, 200 + 700 + 350 + 250);
    assert.equal(personal.accrued, 650);
    assert.ok(personal.rateIntervals.some((rate) => rate.from === currentMonth + '-03' && rate.personal && rate.rates.hourly === 350));
    assert.ok(personal.rateIntervals.some((rate) => rate.from === currentMonth + '-04' && !rate.personal && rate.rates.hourly === 250));
  } finally {
    await db.financeEntry.deleteMany({ where: { cafeId } });
    await db.waiterShift.deleteMany({ where: { cafeId } });
    await db.user.deleteMany({ where: { cafeId } });
    await db.cafe.delete({ where: { id: cafeId } });
    await db.$disconnect();
  }
});

test('PostgreSQL: monthly salary covers eligible calendar dates without a shift or a payment', {
  skip: !databaseUrl,
}, async () => {
  const db = new PrismaClient({ datasourceUrl: databaseUrl });
  const cafe = await db.cafe.create({ data: { name: 'Calendar salary ' + randomUUID() } });
  const cafeId = cafe.id;
  try {
    const worker = await db.user.create({ data: {
      cafeId, name: 'EDU QA · Расчёт', role: 'WAITER', phone: randomUUID(), passwordHash: 'fixture',
      createdAt: new Date('2026-12-05T22:00:00+06:00'),
    } });
    const userId = worker.id;
    await db.employeeSalaryRate.create({ data: {
      cafeId, userId, effectiveDay: '2026-12-01', positionName: 'EDU QA', monthly: 3100,
    } });
    const row = async (from, to) => (await payrollPeriodReport(db, cafeId, from, to, userId)).staff[0];
    assert.equal((await row('2026-12-04', '2026-12-04')).monthlyPay, 0);
    const today = await row('2026-12-05', '2026-12-05');
    assert.deepEqual([today.shifts, today.hours, today.monthlyPay, today.accrued, today.paid], [0, 0, 100, 0, 0]);
    assert.equal((await row('2026-12-01', '2026-12-31')).monthlyPay, 2700);
    await db.employeeSalaryOverride.createMany({ data: [
      { cafeId, userId, effectiveDay: '2026-12-08', usePosition: false, monthly: 6200 },
      { cafeId, userId, effectiveDay: '2026-12-10', usePosition: true },
    ] });
    for (const hour of ['09', '12']) await db.waiterShift.create({ data: {
      cafeId, waiterId: userId, status: 'closed',
      startedAt: new Date('2026-12-08T' + hour + ':00:00+06:00'),
      endedAt: new Date('2026-12-08T' + hour + ':30:00+06:00'),
    } });
    const dayWithTwoShifts = await row('2026-12-08', '2026-12-08');
    assert.deepEqual([dayWithTwoShifts.shifts, dayWithTwoShifts.days, dayWithTwoShifts.monthlyPay], [2, 1, 200]);
    await db.user.update({ where: { id: userId }, data: { isActive: false, deletedAt: new Date('2026-12-11T01:00:00+06:00') } });
    const archived = await row('2026-12-01', '2026-12-31');
    assert.equal(archived.monthlyPay, 900);
    assert.equal(archived.rateIntervals.reduce((days, interval) => days + interval.monthlyDays, 0), 7);
    assert.equal(archived.paid, 0);
    assert.equal(await row('2026-12-12', '2026-12-31'), undefined);
    assert.equal(await db.salaryAccrual.count({ where: { cafeId } }), 0);
    assert.equal(await db.financeEntry.count({ where: { cafeId } }), 0);
  } finally {
    await db.waiterShift.deleteMany({ where: { cafeId } });
    await db.user.deleteMany({ where: { cafeId } });
    await db.cafe.delete({ where: { id: cafeId } });
    await db.$disconnect();
  }
});

test('PostgreSQL: a waiter on a personal percent is paid every day only for what was sold since the last accrual', {
  skip: !databaseUrl,
}, async () => {
  const db = new PrismaClient({ datasourceUrl: databaseUrl });
  const { id: cafeId } = await db.cafe.create({ data: { name: 'Daily pay ' + randomUUID() } });
  const month = currentPayrollMonth();
  try {
    const owner = await db.user.create({ data: { cafeId, name: 'Owner', role: 'OWNER', phone: randomUUID(), passwordHash: 'fixture' } });
    const position = await db.staffPosition.create({ data: { cafeId, name: 'Официант на проценте', role: 'WAITER', permissions: {} } });
    await db.staffPositionSalaryRate.create({ data: { cafeId, positionId: position.id, effectiveDay: month + '-01', personalPercent: 5 } });
    const [waiter, other] = await Promise.all(['Официант', 'Другой'].map((name) => db.user.create({ data: {
      cafeId, name, role: 'WAITER', phone: randomUUID(), passwordHash: 'fixture', positionId: position.id } })));
    await syncEmployeeSalary(db, cafeId, [waiter.id, other.id], month + '-01');
    const hall = await db.hall.create({ data: { cafeId, name: 'Зал' } });
    const table = await db.table.create({ data: { cafeId, hallId: hall.id, number: 1 } });
    const account = await db.financeAccount.create({ data: { cafeId, name: 'Банк', type: 'noncash' } });
    const finance = new FinanceService(db, { log: async () => {} });
    const sell = (day, opener, amount) => db.order.create({ data: { cafeId, tableId: table.id, orderNumber: randomUUID(), status: 'paid',
      waiterId: opener.id, payrollOpenedById: opener.id, finalAmount: amount, closedAt: new Date(`${month}-${day}T11:00:00+06:00`) } });
    const settle = async (day, own, expected) => {
      await sell(day, waiter, own);
      await sell(day, other, 35000);
      const shift = { startedAt: new Date(`${month}-${day}T09:00:00+06:00`), endedAt: new Date(`${month}-${day}T12:00:00+06:00`) };
      await db.waiterShift.create({ data: { cafeId, waiterId: waiter.id, status: 'closed', ...shift } });
      assert.equal(Number(await shiftEarnings(db, cafeId, waiter.id, shift)), expected);
      const row = (await payrollReport(db, cafeId, month, waiter.id)).staff[0];
      assert.equal(row.available, expected);
      const accrual = await finance.accrueCalculated(owner, { userId: waiter.id, month, amount: row.available, requestKey: randomUUID() });
      await finance.paySalary(owner, accrual.id, { accountId: account.id, amount: row.available, requestKey: randomUUID() });
    };
    await settle('01', 15000, 750);
    await settle('02', 8000, 400);
    const row = (await payrollReport(db, cafeId, month, waiter.id)).staff[0];
    assert.deepEqual([row.available, row.paid, row.due, row.shiftCommission], [0, 1150, 0, 0]);
  } finally {
    await db.financeEntry.deleteMany({ where: { cafeId } });
    await db.order.deleteMany({ where: { cafeId } });
    await db.hall.deleteMany({ where: { cafeId } });
    await db.waiterShift.deleteMany({ where: { cafeId } });
    await db.user.deleteMany({ where: { cafeId } });
    await db.cafe.delete({ where: { id: cafeId } });
    await db.$disconnect();
  }
});
