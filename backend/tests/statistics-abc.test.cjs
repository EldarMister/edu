require('ts-node/register/transpile-only');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Prisma } = require('@prisma/client');
const { StatisticsController } = require('../src/admin/statistics.controller.ts');
const { StatisticsService } = require('../src/admin/statistics.service.ts');
const { rankAbcProducts } = require('../src/admin/statistics-abc.ts');

const decimal = (value) => new Prisma.Decimal(value);
const product = (name, quantity, revenueCents, profit, partial = false) =>
  ({ id: name, dishId: name, name, quantity, revenueCents, profit: decimal(profit), partial });

test('ABC reproduces the live Poster control including different classes at exactly 5% and 6%', () => {
  const rows = rankAbcProducts([
    product('Z', 1, 288, '2.88'), product('N', 0, 0, 0), product('X', 16, 3888, '38.88'), product('Y', 3, 624, '6.24'),
  ], true);
  assert.deepEqual(rows.map(({ name, quantity, revenue, profit }) => [
    name, [quantity.share, revenue.share, profit.share], quantity.class + revenue.class + profit.class,
  ]), [['X', [80, 81, 81], 'AAA'], ['Y', [15, 13, 13], 'BBB'], ['Z', [5, 6, 6], 'CBB'], ['N', [0, 0, 0], 'CCC']]);
});

test('ABC keeps one display order and leaves the profit classification unknown when the denominator is partial', () => {
  const rows = rankAbcProducts([
    product('A', 1, 9400, 94), product('B', 1, 400, 4, true), product('C', 2, 200, -1), product('D', 0, 0, 0),
  ], true);
  assert.deepEqual(rows.map(({ name, quantity, revenue, profit }) => [
    name, quantity.class, revenue.class, profit.value, profit.class, profit.partial,
  ]), [['A', 'A', 'A', 94, null, false], ['B', 'A', 'C', 4, null, true], ['C', 'B', 'C', -1, null, false], ['D', 'C', 'C', 0, 'C', false]]);
  assert.deepEqual(rankAbcProducts([product('Loss', 1, 100, -1)], true)[0].profit,
    { value: -1, share: 0, class: 'C', partial: false });
});

test('ABC applies the category after allocating a whole paid check and scopes dates and waiter to the cafe', async () => {
  const makeItem = (id, categoryId, finalPrice, refundedQuantity = 0) => ({
    id, dishId: id, dish: { name: id, category: { id: categoryId } }, dishNameSnapshot: id,
    quantity: 2, refundedQuantity, finalPrice: decimal(finalPrice), discountAmount: decimal(0),
  });
  const db = {
    user: { findMany: async ({ where }) => {
      assert.equal(where.cafeId, 'cafe');
      return [{ id: 'waiter', name: 'Официант' }];
    } },
    category: { findMany: async () => [{ id: 'tea', name: 'Чай' }, { id: 'coffee', name: 'Кофе' }] },
    dish: { findMany: async ({ where }) => {
      assert.equal(where.categoryId, 'tea');
      assert.equal(where.createdAt.lte.toISOString(), '2026-12-08T17:59:59.999Z');
      return [{ id: 'tea-sold', name: 'Мятный чай' }, { id: 'tea-unsold', name: 'Чёрный чай' }];
    } },
    order: {
      findFirst: async () => null,
      findMany: async ({ where }) => {
        assert.equal(where.cafeId, 'cafe');
        assert.equal(where.waiterId, 'waiter');
        assert.equal(where.status, 'paid');
        assert.equal(where.closedAt.gte.toISOString(), '2026-12-07T18:00:00.000Z');
        return [{
          id: 'order', finalAmount: decimal(120), deliveryFee: decimal(10), serviceChargeAmount: decimal(10),
          taxes: [], refunds: [], items: [makeItem('tea-sold', 'tea', 25, 1), makeItem('coffee-sold', 'coffee', 75)],
        }];
      },
    },
    stockMovement: { findMany: async () => assert.fail('cost data must not be loaded without access') },
  };
  const prisma = { $transaction: (read, options) => {
    assert.equal(options.isolationLevel, 'RepeatableRead');
    return read(db);
  } };
  const controller = new StatisticsController(new StatisticsService(prisma, {}));
  const report = await controller.abc({ from: '2026-12-08', to: '2026-12-08', categoryId: 'tea', waiterId: 'waiter' },
    { role: 'ADMIN', cafeId: 'cafe', permissions: {} });
  assert.deepEqual(report.range, { from: '2026-12-08', to: '2026-12-08' });
  assert.deepEqual(report.access, { costs: false });
  assert.deepEqual(report.rows.map(({ name, quantity, revenue, profit }) => [name, quantity.value, revenue.value, profit]),
    [['Мятный чай', 1, 12.5, null], ['Чёрный чай', 0, 0, null]]);
  assert.equal(report.filters.categories.at(-1).id, 'uncategorized');
  assert.throws(() => controller.abc({ from: '2026-12-09', to: '2026-12-08' },
    { role: 'OWNER', cafeId: 'cafe' }), /раньше окончания/);
});
