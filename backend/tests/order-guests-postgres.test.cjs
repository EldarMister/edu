require('ts-node/register/transpile-only');
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { OrdersService } = require('../src/orders/orders.service.ts');
const { SettingsService } = require('../src/settings/settings.service.ts');
const { IngredientStockService } = require('../src/warehouse/ingredient-stock.service.ts');
const { tenantPrismaMiddleware, runWithTenant } = require('../src/tenant/tenant-context.ts');

const url = process.env.ORDER_FEATURE_TEST_DATABASE_URL;
if (url && (!['localhost', '127.0.0.1'].includes(new URL(url).hostname) || !new URL(url).pathname.includes('test'))) throw new Error('Only a dedicated local test database is allowed');

test('PostgreSQL: the guest system keeps each dish with its guest', { skip: !url }, async () => {
  const db = new PrismaClient({ datasourceUrl: url });
  db.$use(tenantPrismaMiddleware);
  const cafe = await db.cafe.create({ data: { name: `Order guests ${randomUUID()}` } });
  const audit = { log: async () => {} };
  const events = new Proxy({}, { get: () => () => {} });
  const push = { notifyRole: async () => {}, notifyUser: async () => {}, notifyWaiter: async () => {} };
  try {
    await runWithTenant({ cafeId: cafe.id }, async () => {
      const waiter = await db.user.create({ data: { name: 'Waiter', role: 'WAITER', phone: randomUUID(), passwordHash: 'unused-test-hash' } });
      const shift = await db.waiterShift.create({ data: { waiterId: waiter.id } });
      const hall = await db.hall.create({ data: { name: 'Hall' } });
      const table = await db.table.create({ data: { hallId: hall.id, number: 7 } });
      const category = await db.category.create({ data: { name: 'Menu' } });
      const [plov, tea] = await Promise.all(['Плов', 'Чай'].map((name) => db.dish.create({ data: { name, categoryId: category.id, price: 100 } })));
      const settings = new SettingsService(db, audit, events);
      const orders = new OrdersService(db, events, { shiftForTerminalOrder: async () => shift }, push, settings, { recalculateDishes: async () => {} }, audit, new IngredientStockService());

      // The setting is off until the cafe switches it on.
      assert.equal((await settings.ensure()).guestSystem, false);
      assert.equal((await settings.update({ guestSystem: true }, { id: waiter.id, name: 'Owner' })).guestSystem, true);
      assert.equal((await settings.getPublic()).guestSystem, true);

      const order = await orders.create(waiter, {
        tableId: table.id, idempotencyKey: randomUUID(),
        items: [{ dishId: plov.id, quantity: 1, guestNumber: 1 }, { dishId: plov.id, quantity: 2, guestNumber: 2 }],
      });
      await orders.addItems(order.id, waiter, [{ dishId: tea.id, quantity: 1, guestNumber: 2 }, { dishId: tea.id, quantity: 1 }], randomUUID());

      const items = await db.orderItem.findMany({ where: { orderId: order.id }, select: { dishId: true, quantity: true, guestNumber: true } });
      const byGuest = (dishId, guestNumber) => items.filter((item) => item.dishId === dishId && item.guestNumber === guestNumber).reduce((sum, item) => sum + item.quantity, 0);
      // The same dish for two guests stays two lines; a dish sent without a guest has none.
      assert.equal(byGuest(plov.id, 1), 1);
      assert.equal(byGuest(plov.id, 2), 2);
      assert.equal(byGuest(tea.id, 2), 1);
      assert.equal(byGuest(tea.id, null), 1);
    });
  } finally {
    await db.$disconnect();
  }
});
