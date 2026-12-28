require('ts-node/register/transpile-only');
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { runWithTenant, tenantPrismaMiddleware } = require('../src/tenant/tenant-context.ts');
const { OrdersService } = require('../src/orders/orders.service.ts');
const { SettingsService } = require('../src/settings/settings.service.ts');
const { IngredientStockService } = require('../src/warehouse/ingredient-stock.service.ts');
const { KitchenTicketsService } = require('../src/kitchen/kitchen-tickets.service.ts');
const { PreparationStationsController } = require('../src/kitchen/preparation-stations.controller.ts');

const url = process.env.ORDER_FEATURE_TEST_DATABASE_URL;
if (url && (!['localhost', '127.0.0.1'].includes(new URL(url).hostname) || !new URL(url).pathname.includes('test'))) {
  throw new Error('Only a dedicated local test database is allowed');
}

test('PostgreSQL: paper tickets for the cooks and serving without a tablet in the kitchen', { skip: !url }, async (t) => {
  const db = new PrismaClient({ datasourceUrl: url });
  db.$use(tenantPrismaMiddleware);
  const cafe = await db.cafe.create({ data: { name: 'Tickets QA ' + randomUUID() } });
  try {
    await runWithTenant({ cafeId: cafe.id }, async () => {
      const makeUser = (role) => db.user.create({ data: { role, phone: randomUUID(), name: role, passwordHash: 'fixture' } });
      const [owner, waiter, other, cook] = await Promise.all([makeUser('OWNER'), makeUser('WAITER'), makeUser('WAITER'), makeUser('KITCHEN')]);
      const sent = [], pushes = [];
      const events = new Proxy({}, { get: (_, scope) => (event, payload) => sent.push({ scope, event, payload }) });
      const audit = { log: async () => {} };
      const push = { notifyRole: async (role, message) => { pushes.push({ role, message }); }, notifyUser: async () => {}, notifyWaiter: async () => {} };
      const settings = new SettingsService(db, audit, events);
      const orders = new OrdersService(db, events, { shiftForTerminalOrder: async () => null }, push, settings,
        { recalculateDishes: async () => {} }, audit, new IngredientStockService());
      const tickets = new KitchenTicketsService(db, events);
      const stations = new PreparationStationsController(db, events, audit);
      await settings.ensure();

      const hall = await db.hall.create({ data: { name: 'Зал' } });
      const category = (name, prepStation) => db.category.create({ data: { name, prepStation } });
      const [meals, drinks, ready] = [await category('Горячее', 'kitchen'), await category('Напитки', 'bar'), await category('Готовое', 'none')];
      const dish = (name, { id }) => db.dish.create({ data: { name, categoryId: id, price: '100' } });
      const [soup, plov, tea, bread] = [await dish('Суп', meals), await dish('Плов', meals), await dish('Чай', drinks), await dish('Хлеб', ready)];
      let number = 1;
      const newTable = () => db.table.create({ data: { hallId: hall.id, number: number++ } });
      const create = async (...items) => orders.create(waiter, { tableId: (await newTable()).id, idempotencyKey: randomUUID(),
        items: items.map(([entry, quantity = 1, more = {}]) => ({ dishId: entry.id, quantity, ...more })) });
      const take = (...ids) => tickets.take(waiter, ids.length ? ids : ['kitchen', 'bar']);
      const words = (ticket) => ticket.document.blocks.filter(({ kind }) => kind === 'text').map(({ text }) => text);
      const only = async (...ids) => { const list = await take(...ids); assert.equal(list.length, 1); await tickets.printed(waiter, list[0].id); return words(list[0]); };
      const edit = (order, items, comment) => orders.editOrder(order.id, waiter, items.map((item) => ({
        id: item.id, dishId: item.dishId, quantity: item.quantity, ...(item.comment && { comment: item.comment }),
      })), comment, 'Гость передумал');
      const statusOf = async (id) => (await db.order.findUniqueOrThrow({ where: { id } })).status;

      await t.test('with a tablet nothing changes: no tickets, serving waits for the kitchen', async () => {
        const order = await create([soup]);
        assert.deepEqual(await take(), []);
        await assert.rejects(orders.served(order.id, waiter), /Сначала заберите заказ с кухни/);
        assert.equal(pushes.filter(({ role }) => role === 'KITCHEN').length, 1);
        await stations.update(owner, 'kitchen', { orderMode: 'tickets' });
        assert.deepEqual(await take(), [], 'an order taken before the tickets were switched on is not printed');
        const list = await stations.list(owner);
        assert.deepEqual(list.map(({ id, name, orderMode }) => [id, name, orderMode]), [['kitchen', 'Кухня', 'tickets'], ['bar', 'Бар', 'screen']]);
        assert.ok(list[0].ticketsAskedAt);
      });

      await t.test('the ticket comes once, says only what is new, and is repeated until it is printed', async () => {
        pushes.length = 0;
        const order = await create([soup, 2, { comment: 'не острый' }], [tea], [bread]);
        assert.equal(pushes.filter(({ role }) => role === 'KITCHEN').length, 0);
        const [first, ...rest] = await take();
        assert.equal(rest.length, 0);
        assert.equal(first.station, 'kitchen');
        assert.deepEqual(words(first).filter((text) => /Суп|Чай|Хлеб|острый|Стол|ДОЗАКАЗ/.test(text)), [`Стол ${order.table.number} · Зал`, '2 × Суп', '« не острый »']);
        assert.deepEqual(await take(), [], 'another till does not get the same ticket');
        await db.kitchenTicket.update({ where: { id: first.id }, data: { takenAt: new Date(Date.now() - 61_000) } });
        const [again] = await take();
        assert.equal(again.id, first.id);
        assert.equal(words(again)[0], 'ПОВТОР');
        await tickets.printed(waiter, again.id);
        await db.kitchenTicket.update({ where: { id: first.id }, data: { takenAt: new Date(Date.now() - 61_000) } });
        assert.deepEqual(await take(), []);

        await orders.addItems(order.id, waiter, [{ dishId: plov.id, quantity: 1 }], randomUUID());
        const more = await only();
        assert.ok(more.includes('ДОЗАКАЗ') && more.includes('1 × Плов') && !more.some((text) => text.includes('Суп')));

        let live = (await orders.findById(order.id)).items.filter(({ status }) => status !== 'cancelled');
        await edit(order, live.map((item) => (item.dishId === soup.id ? { ...item, quantity: 1 } : item)));
        const less = await only();
        assert.ok(less.includes('ОТМЕНА') && less.includes('−1 × Суп') && !less.some((text) => text.includes('Плов')));

        live = (await orders.findById(order.id)).items.filter(({ status }) => status !== 'cancelled');
        await edit(order, live.map((item) => (item.dishId === plov.id ? { ...item, comment: 'без лука' } : item)));
        const changed = await only();
        assert.ok(changed.includes('ИЗМЕНЕНИЕ') && changed.includes('1 × Плов') && changed.includes('« без лука »') && !changed.some((text) => text.includes('Суп')));

        const target = await newTable();
        live = (await orders.findById(order.id)).items.filter(({ status }) => status !== 'cancelled');
        const { targetOrder } = await orders.moveItemsToTable(order.id, waiter, { idempotencyKey: randomUUID(), targetTableId: target.id,
          items: [{ itemId: live.find(({ dishId }) => dishId === plov.id).id, quantity: 1 }] });
        const moved = await only();
        assert.ok(moved.includes('ПЕРЕНОС') && moved.includes(`Было: Стол ${order.table.number} · Зал`) && moved.includes(`Теперь: Стол ${target.number} · Зал`));
        assert.ok(!moved.includes('ОТМЕНА'));

        const count = await tickets.repeat(waiter, targetOrder.id);
        assert.deepEqual(count, { count: 1 });
        await assert.rejects(tickets.repeat(other, targetOrder.id), { status: 403 });
        const repeated = await only();
        assert.ok(repeated[0] === 'ПОВТОР' && repeated.includes('1 × Плов'));
      });

      await t.test('part of a dish on another table is told as a move, not as a cancelled and a new dish', async () => {
        const order = await create([soup, 3]);
        await only();
        const target = await newTable();
        await orders.moveItemsToTable(order.id, waiter, { idempotencyKey: randomUUID(), targetTableId: target.id, items: [{ itemId: order.items[0].id, quantity: 1 }] });
        const moved = await only();
        assert.ok(moved.includes('ПЕРЕНОС') && moved.includes('1 × Суп') && !moved.includes('ОТМЕНА') && !moved.includes('ДОЗАКАЗ'));
      });

      await t.test('dishes of the kitchen without a tablet are served at once, the bar keeps its own readiness', async () => {
        const alone = await create([soup], [plov, 2]);
        assert.equal(await statusOf(alone.id), 'sent_to_kitchen');
        const served = await orders.served(alone.id, waiter);
        assert.equal(served.status, 'served');
        assert.ok(served.items.every(({ status }) => status === 'served'));
        const late = await only();
        assert.ok(late.includes('1 × Суп') && late.includes('2 × Плов'), 'a dish served before the program asked is still printed');

        const mixed = await create([soup], [tea]);
        await only();
        const teaLine = mixed.items.find(({ dishId }) => dishId === tea.id);
        const first = await orders.served(mixed.id, waiter);
        assert.deepEqual(first.items.map(({ dishId, status }) => [dishId === tea.id, status]).sort(), [[false, 'served'], [true, 'new']]);
        await orders.kitchenReadyItem(mixed.id, teaLine.id, cook.id);
        assert.equal(await statusOf(mixed.id), 'ready');
        assert.equal((await orders.served(mixed.id, waiter)).status, 'served');

        const drinksFirst = await create([soup], [tea]);
        await only();
        await orders.kitchenReadyItem(drinksFirst.id, drinksFirst.items.find(({ dishId }) => dishId === tea.id).id, cook.id);
        assert.equal(await statusOf(drinksFirst.id), 'ready', 'the drinks do not wait for a dish nobody marks');
        assert.equal((await orders.served(drinksFirst.id, waiter)).status, 'served');
        await assert.rejects(orders.served((await create([tea])).id, waiter), /Сначала заберите заказ с кухни/);
      });

      await t.test('a takeaway order is marked ready on the till, a cancelled dish is told once', async () => {
        const order = await create([soup], [tea]);
        await only();
        await db.order.update({ where: { id: order.id }, data: { source: 'pickup' } });
        await assert.rejects(orders.served(order.id, waiter), /Дождитесь готовности/);
        await orders.kitchenReadyItem(order.id, order.items.find(({ dishId }) => dishId === tea.id).id, cook.id);
        await take();
        const again = await create([plov]);
        await only('kitchen');
        await db.order.update({ where: { id: again.id }, data: { source: 'delivery', deliveryAddress: 'Адрес' } });
        const readyOrder = await orders.readyByTickets(again.id, waiter);
        assert.equal(readyOrder.status, 'ready');
        await assert.rejects(orders.readyByTickets((await create([tea])).id, waiter), /отмечает кухня/);
        assert.equal((await orders.pickedUp(again.id, waiter)).status, 'picked_up');
        assert.equal((await orders.served(again.id, waiter)).status, 'served');

        await db.kitchenTicket.updateMany({ where: { cafeId: cafe.id }, data: { printedAt: new Date() } });
        const gone = await create([soup, 2], [plov]);
        await only('kitchen');
        await orders.cancelOrder(gone.id, waiter, 'Гость ушёл');
        const cancelled = await only('kitchen');
        assert.ok(cancelled.includes('ОТМЕНА') && cancelled.includes('−2 × Суп') && cancelled.includes('−1 × Плов'));
        assert.deepEqual(await take('kitchen'), []);
      });

      await t.test('a part of the portions is cancelled: the ticket says how many', async () => {
        const order = await create([soup, 3]);
        await only('kitchen');
        await orders.cancelReadyItem(order.id, order.items[0].id, waiter, 'Гость передумал', { quantity: 1, expectedQuantity: 3 });
        const part = await only('kitchen');
        assert.ok(part.includes('ОТМЕНА') && part.includes('−1 × Суп'), part.join(' | '));
        assert.deepEqual(await take('kitchen'), []);
      });

      await t.test('the tablet and tickets together: the paper is a copy, readiness stays with the cook', async () => {
        await stations.update(owner, 'kitchen', { orderMode: 'both' });
        const order = await create([soup, 2]);
        await only('kitchen');
        await assert.rejects(orders.served(order.id, waiter), /Сначала заберите заказ с кухни/);
        await orders.kitchenReadyItem(order.id, order.items[0].id, cook.id);
        assert.deepEqual(await take('kitchen'), []);
        assert.equal(await statusOf(order.id), 'ready');
      });
    });
  } finally {
    await db.$disconnect();
  }
});
