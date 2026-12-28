require('ts-node/register/transpile-only');
require('reflect-metadata');
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { plainToInstance } = require('class-transformer');
const { validateSync } = require('class-validator');
const { getDefaultPermissionsByRole } = require('../src/common/permissions.ts');
const { CancelOrderItemDto } = require('../src/orders/dto/cancel-order-item.dto.ts');
const { OrdersService } = require('../src/orders/orders.service.ts');
const { SettingsService } = require('../src/settings/settings.service.ts');
const { IngredientStockService } = require('../src/warehouse/ingredient-stock.service.ts');
const { RecipesService } = require('../src/warehouse/recipes.service.ts');
const { tenantPrismaMiddleware, runWithTenant } = require('../src/tenant/tenant-context.ts');

const url = process.env.ORDER_FEATURE_TEST_DATABASE_URL;
if (url && (!['localhost', '127.0.0.1'].includes(new URL(url).hostname) || !new URL(url).pathname.includes('test'))) throw new Error('Only a dedicated local test database is allowed');

test('the number of portions to cancel is a whole number from one, or nothing', () => {
  const wrong = (more) => validateSync(plainToInstance(CancelOrderItemDto, { reason: 'Гость передумал', ...more })).map(({ property }) => property);
  assert.deepEqual(wrong({}), []);
  assert.deepEqual(wrong({ quantity: 2, expectedQuantity: 3 }), []);
  for (const quantity of [0, -1, 1.5, '1']) assert.deepEqual(wrong({ quantity }), ['quantity']);
});

test('PostgreSQL: a part of the portions of a dish is cancelled', { skip: !url }, async (t) => {
  const db = new PrismaClient({ datasourceUrl: url });
  db.$use(tenantPrismaMiddleware);
  const cafe = await db.cafe.create({ data: { name: `Partial cancel ${randomUUID()}` } });
  const audited = [], sent = [];
  const audit = { log: async (entry) => { audited.push(entry); } };
  const events = new Proxy({}, { get: (_, scope) => (...args) => sent.push({ scope, args }) });
  const push = { notifyRole: async () => {}, notifyUser: async () => {}, notifyWaiter: async () => {} };
  try {
    await runWithTenant({ cafeId: cafe.id }, async () => {
      const user = async (role) => ({ ...(await db.user.create({ data: { name: role, role, phone: randomUUID(), passwordHash: 'unused-test-hash' } })), permissions: getDefaultPermissionsByRole(role) });
      const [owner, waiter] = [await user('OWNER'), await user('WAITER')];
      const settings = new SettingsService(db, audit, events);
      await settings.ensure();
      const orders = new OrdersService(db, events, { shiftForTerminalOrder: async () => null }, push, settings, { recalculateDishes: async () => {} }, audit, new IngredientStockService());
      const hall = await db.hall.create({ data: { name: 'Зал' } });
      const category = await db.category.create({ data: { name: 'Кухня', prepStation: 'kitchen' } });
      const [salad, soup] = await Promise.all([['Цезарь', 100], ['Борщ', 50]].map(([name, price]) => db.dish.create({ data: { name, price, categoryId: category.id } })));
      const chicken = await db.ingredient.create({ data: { name: 'Курица', unitType: 'count', displayUnit: 'pcs', stock: 100, avgCost: 5, valuationKnown: true } });
      await new RecipesService(db).addItem(salad.id, { ingredientId: chicken.id, amount: 2 });
      const stock = async () => Number((await db.ingredient.findUniqueOrThrow({ where: { id: chicken.id } })).stock);
      let number = 1;
      const order = async (quantity = 3) => orders.create(waiter, { tableId: (await db.table.create({ data: { hallId: hall.id, number: number++ } })).id,
        idempotencyKey: randomUUID(), items: [{ dishId: salad.id, quantity }, { dishId: soup.id, quantity: 1 }] });
      const lines = (saved) => saved.items.filter(({ dishId }) => dishId === salad.id).map(({ status, quantity, finalPrice }) => `${status} ${quantity} ${+finalPrice}`).sort();
      const request = (id) => db.orderItemCancellationRequest.findUniqueOrThrow({ where: { id } });

      await t.test('one of three: the sum and the stock follow, the cancelled one stays in the order', async () => {
        const before = await stock();
        const saved = await order();
        const [item] = saved.items;
        assert.equal(await stock(), before - 6);
        const after = await orders.cancelReadyItem(saved.id, item.id, waiter, 'Гость передумал', { quantity: 1, expectedQuantity: 3 });
        assert.deepEqual(lines(after), ['cancelled 1 100', 'new 2 200']);
        assert.equal(after.items.find(({ id }) => id === item.id).quantity, 2, 'the line itself stays with the cook');
        assert.equal(after.items.find(({ status }) => status === 'cancelled').rejectReason, 'Гость передумал');
        assert.equal(+after.finalAmount, 250);
        assert.equal(await stock(), before - 4);
        const event = await db.kitchenEvent.findFirstOrThrow({ where: { orderId: saved.id, type: 'cancel' } });
        assert.equal(event.orderItemId, after.items.find(({ status }) => status === 'cancelled').id);
        assert.match(audited.at(-1).description, /отменил блюдо \(1 из 3\)/);

        // The connection broke before the answer and the same request came again; and a number the order does not have.
        await assert.rejects(orders.cancelReadyItem(saved.id, item.id, waiter, 'Гость передумал', { quantity: 1, expectedQuantity: 3 }), { status: 409 });
        await assert.rejects(orders.cancelReadyItem(saved.id, item.id, waiter, 'Гость передумал', { quantity: 3 }), { status: 409 });
        assert.equal(await stock(), before - 4);

        const rest = await orders.cancelReadyItem(saved.id, item.id, waiter, 'Гость передумал', { quantity: 2, expectedQuantity: 2 });
        assert.deepEqual(lines(rest), ['cancelled 1 100', 'cancelled 2 200']);
        assert.equal(+rest.finalAmount, 50);
        assert.equal(await stock(), before);
      });

      await t.test('a dish already cooking: the rest is cooked on, the food of the cancelled one is not put back', async () => {
        const before = await stock();
        const saved = await order();
        await db.orderItem.updateMany({ where: { orderId: saved.id }, data: { status: 'cooking' } });
        await db.order.update({ where: { id: saved.id }, data: { status: 'cooking' } });
        const after = await orders.cancelReadyItem(saved.id, saved.items[0].id, owner, 'Гость передумал', { quantity: 1 });
        assert.deepEqual([after.status, ...lines(after)], ['cooking', 'cancelled 1 100', 'cooking 2 200']);
        assert.equal(await stock(), before - 6);
      });

      await t.test('without a number the whole line is cancelled, as the older applications ask', async () => {
        const saved = await order();
        assert.deepEqual(lines(await orders.cancelReadyItem(saved.id, saved.items[0].id, waiter, 'Ошибка заказа')), ['cancelled 3 300']);
      });

      await t.test('a discount is divided between the portions', async () => {
        const saved = await order();
        await db.orderItem.update({ where: { id: saved.items[0].id }, data: { discountAmount: 30, finalPrice: 270 } });
        const after = await orders.cancelReadyItem(saved.id, saved.items[0].id, waiter, 'Гость передумал', { quantity: 2 });
        assert.deepEqual(lines(after), ['cancelled 2 180', 'new 1 90']);
        assert.deepEqual([+after.discountAmount, +after.finalAmount], [10, 140]);
      });

      await t.test('the administrator confirms as many portions as the waiter asked for', async () => {
        const saved = await order();
        const [item] = saved.items;
        const asked = await orders.requestItemCancellation(saved.id, item.id, waiter, 'Гость передумал', { quantity: 1, expectedQuantity: 3 });
        assert.equal(asked.quantity, 1);
        assert.equal((await orders.decideItemCancellation(saved.id, asked.id, owner, 'approved')).status, 'approved');
        assert.deepEqual(lines(await orders.findById(saved.id)), ['cancelled 1 100', 'new 2 200']);

        // Fewer portions are left than were asked for: the administrator looks at the order again.
        const two = await orders.requestItemCancellation(saved.id, item.id, waiter, 'Гость передумал');
        assert.equal(two.quantity, 2);
        await orders.editOrder(saved.id, waiter, saved.items.map(({ id, dishId }) => ({ id, dishId, quantity: 1 })), undefined, 'Одна лишняя');
        await assert.rejects(orders.decideItemCancellation(saved.id, two.id, owner, 'approved'), { status: 409 });
      });

      await t.test('cancelling at once answers the request for these portions, a request for more still waits', async () => {
        const saved = await order(4);
        const [item] = saved.items;
        const asked = await orders.requestItemCancellation(saved.id, item.id, waiter, 'Гость передумал', { quantity: 2 });
        await orders.cancelReadyItem(saved.id, item.id, owner, 'Гость передумал', { quantity: 1 });
        assert.equal((await request(asked.id)).status, 'pending');
        sent.length = 0;
        await orders.cancelReadyItem(saved.id, item.id, owner, 'Гость передумал', { quantity: 2 });
        const done = await request(asked.id);
        assert.deepEqual([done.status, done.decidedById], ['approved', owner.id]);
        assert.ok(sent.some(({ scope, args }) => scope === 'emitToWaiter' && args[0] === waiter.id && args[2]?.status === 'approved'));
      });
    });
  } finally {
    await db.$disconnect();
  }
});
