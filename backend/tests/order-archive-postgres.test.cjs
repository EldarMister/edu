require('ts-node/register/transpile-only');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const { PrismaClient } = require('@prisma/client');
const { plainToInstance } = require('class-transformer');
const { validateSync } = require('class-validator');
const { OrderArchiveQueryDto, OrderArchiveService } = require('../src/orders/order-archive.service.ts');
const { tenantPrismaMiddleware, runWithTenant } = require('../src/tenant/tenant-context.ts');

const url = process.env.ORDER_FEATURE_TEST_DATABASE_URL;
if (url && (!['localhost', '127.0.0.1'].includes(new URL(url).hostname) || !new URL(url).pathname.includes('test'))) throw new Error('Only a dedicated local test database is allowed');

const errors = (query) => validateSync(plainToInstance(OrderArchiveQueryDto, query, { enableImplicitConversion: true }),
  { whitelist: true, forbidNonWhitelisted: true }).map(({ property }) => property);

test('the archive takes a whole period, a known filter and employee ids only', () => {
  assert.deepEqual(errors({}), []);
  assert.deepEqual(errors({ dateFrom: '2026-12-25', dateTo: '2026-12-25', filter: 'card', waiterId: randomUUID(), skip: '40' }), []);
  assert.deepEqual(errors({ dateFrom: '2026-12-25' }), ['dateTo']);
  assert.deepEqual(errors({ filter: 'crypto' }), ['filter']);
  assert.deepEqual(errors({ cashierId: 'x', skip: '-1' }).sort(), ['cashierId', 'skip']);
});

test('PostgreSQL: the till sees the closed checks of every employee, a waiter only his own', { skip: !url }, async () => {
  const db = new PrismaClient({ datasourceUrl: url });
  db.$use(tenantPrismaMiddleware);
  const cafes = [];
  const venue = async (name) => {
    const cafe = await db.cafe.create({ data: { name: `${name} ${randomUUID()}` } });
    cafes.push(cafe.id);
    return cafe.id;
  };
  try {
    const cafeId = await venue('Archive');
    const foreignId = await venue('Foreign archive');
    const archive = new OrderArchiveService(db);
    const employee = (name) => db.user.create({ data: { name, role: 'WAITER', phone: randomUUID(), passwordHash: 'fixture' } });
    const place = async () => {
      const hall = await db.hall.create({ data: { name: 'Зал' } });
      return db.table.create({ data: { hallId: hall.id, number: 7 } });
    };
    await runWithTenant({ cafeId: foreignId }, async () => {
      const table = await place();
      const stranger = await employee('Чужой');
      await db.order.create({ data: { tableId: table.id, waiterId: stranger.id, orderNumber: '1', status: 'paid', finalAmount: 10,
        closedAt: new Date('2026-12-25T10:00:00+06:00'), payments: { create: { amount: 10, method: 'cash', cashierId: stranger.id } } } });
    });
    await runWithTenant({ cafeId }, async () => {
      const table = await place();
      const [cashier, waiter, other] = [await employee('Кассир'), await employee('Азиз'), await employee('Бек')];
      const order = (orderNumber, waiterId, status, closedAt, extra = {}) => db.order.create({ data: {
        tableId: table.id, orderNumber, waiterId, status, finalAmount: 100, createdAt: new Date('2026-12-21T01:44:00+06:00'),
        closedAt: closedAt && new Date(closedAt), ...extra } });
      const paid = (method, takenBy) => ({ paymentMethod: method, payments: { create: { amount: 100, method, cashierId: takenBy.id } } });
      // Opened four days before it was closed: it belongs to the day of the payment and stands above the earlier check.
      await order('1', waiter.id, 'paid', '2026-12-25T12:00:00+06:00', paid('cash', cashier));
      await order('5', waiter.id, 'paid', '2026-12-25T21:57:00+06:00', paid('card', cashier));
      await order('6', other.id, 'paid', '2026-12-25T20:00:00+06:00', { ...paid('cash', other), refundedAmount: 100, paymentStatus: 'refunded' });
      await order('7', cashier.id, 'cancelled', '2026-12-25T19:00:00+06:00');
      await order('8', waiter.id, 'cooking', null);
      await order('9', null, 'paid', '2026-12-24T23:59:00+06:00', { source: 'qr', ...paid('qr', cashier) });

      const till = { id: cashier.id, role: 'WAITER', permissions: { actions: { viewAllOrders: true } } };
      const plain = { id: waiter.id, role: 'WAITER', permissions: { actions: {} } };
      const today = { dateFrom: '2026-12-25', dateTo: '2026-12-25' };
      const numbers = async (actor, query) => (await archive.list(actor, query)).items.map(({ orderNumber }) => orderNumber);

      assert.deepEqual(await numbers(till, today), ['5', '6', '7', '1']);
      assert.deepEqual(await numbers(till, {}), ['5', '6', '7', '1', '9']);
      assert.deepEqual(await numbers(till, { ...today, waiterId: waiter.id }), ['5', '1']);
      assert.deepEqual(await numbers(till, { ...today, cashierId: other.id }), ['6']);
      assert.deepEqual(await numbers(till, { ...today, cashierId: cashier.id, filter: 'cash' }), ['1']);
      assert.deepEqual(await numbers(till, { ...today, filter: 'refunds' }), ['6']);
      const first = (await archive.list(till, today)).items[0];
      assert.equal(first.waiter.name, 'Азиз');
      assert.equal(first.table.number, 7);
      assert.equal(first.finalAmount, '100');

      const people = await archive.employees(till, today);
      assert.deepEqual(people.waiters.map(({ name }) => name), ['Азиз', 'Бек', 'Кассир']);
      assert.deepEqual(people.cashiers.map(({ name }) => name), ['Бек', 'Кассир']);

      assert.deepEqual(await numbers(plain, today), ['5', '1']);
      assert.deepEqual(await numbers(plain, { ...today, waiterId: waiter.id }), ['5', '1']);
      await assert.rejects(archive.list(plain, { ...today, waiterId: other.id }), { status: 403 });
      await assert.rejects(archive.list(plain, { ...today, cashierId: waiter.id }), { status: 403 });
      assert.deepEqual(await archive.employees(plain, today), { waiters: [], cashiers: [] });

      await db.order.createMany({ data: Array.from({ length: 41 }, (_, index) => ({ tableId: table.id, waiterId: other.id,
        orderNumber: String(100 + index), status: 'paid', finalAmount: 5, closedAt: new Date(Date.UTC(2026, 0, 5, 6, index)) })) });
      const january = { dateFrom: '2026-01-05', dateTo: '2026-01-05' };
      const page = await archive.list(till, january);
      assert.equal(page.items.length, 40);
      assert.equal(page.items[0].orderNumber, '140');
      const rest = await archive.list(till, { ...january, skip: page.nextSkip });
      assert.deepEqual([rest.items.map(({ orderNumber }) => orderNumber), rest.nextSkip], [['100'], null]);
    });
  } finally {
    for (const cafeId of cafes) {
      await db.payment.deleteMany({ where: { cafeId } });
      await db.order.deleteMany({ where: { cafeId } });
      await db.hall.deleteMany({ where: { cafeId } });
      await db.user.deleteMany({ where: { cafeId } });
      await db.cafe.delete({ where: { id: cafeId } });
    }
    await db.$disconnect();
  }
});
