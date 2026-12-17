require('ts-node/register/transpile-only');
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { runWithTenant, tenantPrismaMiddleware } = require('../src/tenant/tenant-context.ts');
const { OrdersService } = require('../src/orders/orders.service.ts');
const { SettingsService } = require('../src/settings/settings.service.ts');
const { IngredientStockService } = require('../src/warehouse/ingredient-stock.service.ts');
const { IngredientsService } = require('../src/warehouse/ingredients.service.ts');

const url = process.env.ORDER_FEATURE_TEST_DATABASE_URL;
if (url && (!['localhost', '127.0.0.1'].includes(new URL(url).hostname) || !new URL(url).pathname.includes('test'))) {
  throw new Error('Only a dedicated local test database is allowed');
}

test('PostgreSQL: dishes move to another table with their stock, history and table statuses', { skip: !url }, async (t) => {
  const db = new PrismaClient({ datasourceUrl: url });
  db.$use(tenantPrismaMiddleware);
  const cafe = await db.cafe.create({ data: { name: 'Move dishes QA ' + randomUUID() } });
  try {
    await runWithTenant({ cafeId: cafe.id }, async () => {
      const makeUser = (role) => db.user.create({ data: { role, phone: randomUUID(), name: role, passwordHash: 'fixture' } });
      const [waiter, otherWaiter, kitchen] = await Promise.all([makeUser('WAITER'), makeUser('WAITER'), makeUser('KITCHEN')]);
      const sentEvents = [];
      const events = new Proxy({}, { get: (_, scope) => (event, payload) => sentEvents.push({ scope, event, payload }) });
      const auditLogs = [];
      const audit = { log: async (entry) => { auditLogs.push(entry); } };
      const push = { notifyRole: async () => {}, notifyUser: async () => {}, notifyWaiter: async () => {} };
      const ingredients = new IngredientsService(db);
      const settings = new SettingsService(db, audit, events);
      const orders = new OrdersService(db, events, { shiftForTerminalOrder: async () => null }, push, settings,
        { recalculateDishes: async () => {} }, audit, new IngredientStockService());
      await settings.ensure();

      const hall = await db.hall.create({ data: { name: 'Зал' } });
      const drinks = await db.category.create({ data: { name: 'Напитки', prepStation: 'none' } });
      const meals = await db.category.create({ data: { name: 'Горячее', prepStation: 'kitchen' } });
      const goods = await ingredients.create({ name: 'Бутылка', unit: 'pcs', stock: 10, avgCost: 10 });
      const bottle = await db.dish.create({ data: {
        name: 'Бутылка', categoryId: drinks.id, catalogKind: 'goods', stockIngredientId: goods.id, price: '20',
      } });
      const bread = await db.dish.create({ data: { name: 'Хлеб', categoryId: drinks.id, price: '10' } });
      const soup = await db.dish.create({ data: { name: 'Суп', categoryId: meals.id, price: '150' } });
      let nextTable = 1;
      const newTable = () => db.table.create({ data: { hallId: hall.id, number: nextTable++ } });
      const tableStatus = async (table) => (await db.table.findUniqueOrThrow({ where: { id: table.id } })).status;
      const moveInput = (table, items) => ({ idempotencyKey: randomUUID(), targetTableId: table.id, items });

      await t.test('part of a line opens a new order on a free table; the next dish joins that order', async () => {
        const [from, to] = [await newTable(), await newTable()];
        const order = await orders.create(waiter, { tableId: from.id, idempotencyKey: randomUUID(), items: [
          { dishId: bottle.id, quantity: 3 }, { dishId: bread.id, quantity: 1 },
        ] });
        const bottleLine = order.items.find(({ dishId }) => dishId === bottle.id);
        const breadLine = order.items.find(({ dishId }) => dishId === bread.id);
        const input = moveInput(to, [{ itemId: bottleLine.id, quantity: 1 }]);

        await assert.rejects(orders.moveItemsToTable(order.id, otherWaiter, input), { status: 403 });
        await assert.rejects(orders.moveItemsToTable(order.id, waiter, moveInput(from, input.items)), /уже на этом столе/);
        const [first, retry] = await Promise.all([
          orders.moveItemsToTable(order.id, waiter, input), orders.moveItemsToTable(order.id, waiter, input),
        ]);
        assert.equal(first.targetOrder.id, retry.targetOrder.id);
        assert.equal(await db.order.count({ where: { tableId: to.id } }), 1);
        assert.equal(first.targetOrder.tableId, to.id);
        assert.equal(first.targetOrder.waiterId, waiter.id);
        assert.notEqual(first.targetOrder.orderNumber, order.orderNumber);
        assert.equal(first.targetOrder.splitFromOrderId, null);
        assert.deepEqual(first.targetOrder.items.map(({ dishId, quantity, status }) => [dishId, quantity, status]), [[bottle.id, 1, 'ready']]);
        assert.equal(first.sourceOrder.items.find(({ id }) => id === bottleLine.id).quantity, 2);
        assert.equal(+first.sourceOrder.finalAmount, 50);
        assert.equal(+first.targetOrder.finalAmount, 20);
        assert.equal(await tableStatus(to), 'ready');
        assert.equal(await tableStatus(from), 'ready');
        const sales = await db.stockMovement.findMany({ where: { ingredientId: goods.id, type: 'sale' }, orderBy: { id: 'asc' } });
        assert.deepEqual(sales.map(({ sourceId, change }) => [sourceId, +change]).sort(),
          [[order.id, -2], [first.targetOrder.id, -1]].sort());
        await assert.rejects(orders.moveItemsToTable(order.id, waiter, { ...input, items: [{ itemId: bottleLine.id, quantity: 2 }] }),
          /Ключ операции/);
        assert.equal(auditLogs.at(-1).actionType, 'ORDER_ITEMS_MOVED');
        assert.ok(sentEvents.some(({ event, payload }) => event === 'table:status_changed' && payload.id === to.id));

        const second = await orders.moveItemsToTable(order.id, waiter, moveInput(to, [{ itemId: breadLine.id, quantity: 1 }]));
        assert.equal(second.targetOrder.id, first.targetOrder.id);
        assert.ok(second.targetOrder.items.some(({ id }) => id === breadLine.id), 'a whole line keeps its id');
        assert.equal(+second.targetOrder.finalAmount, 30);
        assert.equal(+second.sourceOrder.finalAmount, 40);
        const added = await db.orderAction.findMany({ where: { orderId: first.targetOrder.id, type: 'history_item_change' } });
        assert.deepEqual(added.map(({ details }) => [details.action, details.quantity]).sort(), [['added', 1], ['added', 1]]);

        // The rest of the order joins the order on the taken table; the emptied order closes, not as a cancellation.
        const merged = await orders.moveItemsToTable(order.id, waiter, moveInput(to, [{ itemId: bottleLine.id, quantity: 2 }]));
        assert.equal(merged.targetOrder.id, first.targetOrder.id);
        assert.equal(+merged.targetOrder.finalAmount, 70);
        assert.equal(merged.sourceOrder.status, 'cancelled');
        assert.ok(merged.sourceOrder.closedAt);
        assert.equal(+merged.sourceOrder.finalAmount, 0);
        assert.equal(await tableStatus(from), 'free');
        assert.equal(await db.orderAction.count({ where: { orderId: order.id, type: 'merged_into' } }), 1);
        assert.equal(await db.order.count({ where: { id: order.id, actions: { none: { type: 'merged_into' } } } }), 0);
        const stock = await db.stockMovement.findMany({ where: { ingredientId: goods.id, type: 'sale' } });
        assert.equal(stock.filter(({ sourceId }) => sourceId === first.targetOrder.id).reduce((sum, { change }) => sum + +change, 0), -3);
        assert.match(auditLogs.at(-1).description, /закрыт: все блюда перенесены/);
      });

      await t.test('a whole order moves to a free table as it is', async () => {
        const [from, to] = [await newTable(), await newTable()];
        const order = await orders.create(waiter, { tableId: from.id, idempotencyKey: randomUUID(), comment: 'У окна', items: [
          { dishId: bread.id, quantity: 2 }, { dishId: bottle.id, quantity: 1 },
        ] });
        const input = moveInput(to, order.items.map(({ id, quantity }) => ({ itemId: id, quantity })));
        const [moved, retry] = await Promise.all([
          orders.moveItemsToTable(order.id, waiter, input), orders.moveItemsToTable(order.id, waiter, input),
        ]);
        assert.equal(moved.targetOrder.id, order.id);
        assert.equal(retry.targetOrder.id, order.id);
        assert.equal(moved.targetOrder.tableId, to.id);
        assert.equal(moved.targetOrder.orderNumber, order.orderNumber);
        assert.equal(moved.targetOrder.comment, 'У окна');
        assert.deepEqual(moved.targetOrder.items.map(({ id }) => id).sort(), order.items.map(({ id }) => id).sort());
        assert.equal(await tableStatus(from), 'free');
        assert.equal(await tableStatus(to), 'ready');
        assert.equal(await db.order.count({ where: { tableId: to.id } }), 1);
        assert.match(auditLogs.at(-1).description, /весь заказ/);
        assert.ok(sentEvents.some(({ event, payload }) => event === 'table:status_changed' && payload.id === from.id && payload.status === 'free'));
      });

      await t.test('dishes cannot go to another waiter\'s table or out of an order awaiting a decision', async () => {
        const [from, foreign] = [await newTable(), await newTable()];
        const order = await orders.create(waiter, { tableId: from.id, idempotencyKey: randomUUID(), items: [
          { dishId: bread.id, quantity: 2 },
        ] });
        await orders.create(otherWaiter, { tableId: foreign.id, idempotencyKey: randomUUID(), items: [{ dishId: bread.id, quantity: 1 }] });
        await assert.rejects(orders.moveItemsToTable(order.id, waiter, moveInput(foreign, [{ itemId: order.items[0].id, quantity: 1 }])),
          { status: 403 });
        assert.equal(await db.order.count({ where: { tableId: foreign.id } }), 1);
      });

      await t.test('a dish still at the kitchen moves with its kitchen history and sets the new table\'s stage', async () => {
        const [from, to] = [await newTable(), await newTable()];
        const order = await orders.create(waiter, { tableId: from.id, idempotencyKey: randomUUID(), items: [
          { dishId: soup.id, quantity: 1 }, { dishId: bread.id, quantity: 1 },
        ] });
        const soupLine = order.items.find(({ dishId }) => dishId === soup.id);
        await orders.stationAccept(order.id, kitchen.id, 'kitchen');
        const kitchenEvents = await db.kitchenEvent.count({ where: { orderItemId: soupLine.id } });
        const { sourceOrder, targetOrder } = await orders.moveItemsToTable(order.id, waiter, moveInput(to, [{ itemId: soupLine.id, quantity: 1 }]));
        assert.equal(targetOrder.items[0].id, soupLine.id);
        assert.equal(targetOrder.status, 'cooking');
        assert.equal(sourceOrder.status, 'ready');
        assert.equal(await tableStatus(to), 'cooking');
        assert.equal(await tableStatus(from), 'ready');
        assert.equal(await db.kitchenEvent.count({ where: { orderItemId: soupLine.id, orderId: targetOrder.id } }), kitchenEvents);
        assert.ok(sentEvents.some(({ scope, event, payload }) => scope === 'emitToKitchen' && event === 'order:status_changed' && payload.id === targetOrder.id));
      });

      await t.test('a dish with a pending administrator request stays put', async () => {
        const [from, to] = [await newTable(), await newTable()];
        const order = await orders.create(waiter, { tableId: from.id, idempotencyKey: randomUUID(), items: [
          { dishId: bread.id, quantity: 1 }, { dishId: bottle.id, quantity: 1 },
        ] });
        const line = order.items[0];
        await db.orderItemCancellationRequest.create({ data: {
          orderId: order.id, itemId: line.id, itemName: 'Хлеб', quantity: 1, reason: 'Гость передумал',
          requestedById: waiter.id, requestedByName: waiter.name,
        } });
        await assert.rejects(orders.moveItemsToTable(order.id, waiter, moveInput(to, [{ itemId: line.id, quantity: 1 }])), /заявка/);
        assert.equal(await tableStatus(to), 'free');
      });
    });
  } finally {
    await db.$disconnect();
  }
});
