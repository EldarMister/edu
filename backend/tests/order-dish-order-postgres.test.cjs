require('ts-node/register/transpile-only');
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { OrdersService } = require('../src/orders/orders.service.ts');
const { orderInclude } = require('../src/orders/order.helpers.ts');
const { SettingsService } = require('../src/settings/settings.service.ts');
const { IngredientStockService } = require('../src/warehouse/ingredient-stock.service.ts');
const { tenantPrismaMiddleware, runWithTenant } = require('../src/tenant/tenant-context.ts');

const url = process.env.ORDER_FEATURE_TEST_DATABASE_URL;
if (url && (!['localhost', '127.0.0.1'].includes(new URL(url).hostname) || !new URL(url).pathname.includes('test'))) throw new Error('Only a dedicated local test database is allowed');

test('PostgreSQL: the dishes of an order stay in the order they were entered', { skip: !url }, async () => {
  const db = new PrismaClient({ datasourceUrl: url });
  db.$use(tenantPrismaMiddleware);
  const cafe = await db.cafe.create({ data: { name: `Dish order ${randomUUID()}` } });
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
      const names = ['Борщ', 'Цезарь', 'Плов', 'Чай', 'Кола', 'Стейк', 'Тирамису', 'Лимонад'];
      const dishes = [];
      for (const name of names) dishes.push(await db.dish.create({ data: { name, categoryId: category.id, price: 100 } }));
      const orders = new OrdersService(db, events, { shiftForTerminalOrder: async () => shift }, push, new SettingsService(db, audit, events),
        { recalculateDishes: async () => {} }, audit, new IngredientStockService());
      const read = async (id) => (await db.order.findUniqueOrThrow({ where: { id }, include: orderInclude })).items;
      const listed = async (id) => (await read(id)).map((item) => item.dishNameSnapshot);

      const first = names.slice(0, 6), later = names.slice(6);
      const line = (name) => ({ dishId: dishes[names.indexOf(name)].id, quantity: 1 });
      const order = await orders.create(waiter, { tableId: table.id, idempotencyKey: randomUUID(), items: first.map(line) });
      assert.deepEqual(order.items.map((item) => item.dishNameSnapshot), first);

      // «С собой» there and back rewrites the row, which used to move the dish to the end.
      const [soup] = await read(order.id);
      for (const takeaway of [true, false]) {
        await orders.updateItemsService(order.id, waiter, { itemIds: [soup.id], takeaway });
        assert.deepEqual(await listed(order.id), first);
      }
      await orders.addItems(order.id, waiter, later.map(line), randomUUID());
      assert.deepEqual(await listed(order.id), names);

      // The orders written before that have one time for all their dishes: they keep whatever place they have.
      await db.orderItem.updateMany({ where: { orderId: order.id }, data: { createdAt: new Date() } });
      const old = await listed(order.id);
      for (const item of await read(order.id)) {
        await orders.updateItemsService(order.id, waiter, { itemIds: [item.id], takeaway: true });
        assert.deepEqual(await listed(order.id), old);
      }
    });
  } finally {
    await db.$disconnect();
  }
});
