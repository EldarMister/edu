require('ts-node/register/transpile-only');
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { JwtService } = require('@nestjs/jwt');
const { PrismaClient } = require('@prisma/client');
const { runWithTenant, tenantPrismaMiddleware } = require('../src/tenant/tenant-context.ts');
const { AuditService } = require('../src/audit/audit.service.ts');
const { AuthService } = require('../src/auth/auth.service.ts');
const { JwtStrategy } = require('../src/auth/strategies/jwt.strategy.ts');
const { CashShiftsService } = require('../src/cash-shifts/cash-shifts.module.ts');
const { DishesService } = require('../src/dishes/dishes.service.ts');
const { PreparationStationsController } = require('../src/kitchen/preparation-stations.controller.ts');
const { KitchenTicketsService } = require('../src/kitchen/kitchen-tickets.service.ts');
const { OrdersService } = require('../src/orders/orders.service.ts');
const { PaymentsService } = require('../src/payments/payments.service.ts');
const { SettingsService } = require('../src/settings/settings.service.ts');
const { TillOfflineService } = require('../src/till-offline/till-offline.service.ts');
const { WaiterShiftsService } = require('../src/waiter-shifts/waiter-shifts.service.ts');
const { IngredientStockService } = require('../src/warehouse/ingredient-stock.service.ts');
const { MenuModifiersService } = require('../src/warehouse/menu-modifiers.ts');

const url = process.env.ORDER_FEATURE_TEST_DATABASE_URL;
if (url && (!['localhost', '127.0.0.1'].includes(new URL(url).hostname) || !new URL(url).pathname.includes('test'))) {
  throw new Error('Only a dedicated local test database is allowed');
}

test('PostgreSQL: orders the till took without the internet', { skip: !url }, async (t) => {
  const db = new PrismaClient({ datasourceUrl: url });
  db.$use(tenantPrismaMiddleware);
  const cafe = await db.cafe.create({ data: { name: 'Offline QA ' + randomUUID() } });
  try {
    await runWithTenant({ cafeId: cafe.id }, async () => {
      const sent = [];
      const events = new Proxy({}, { get: (_, scope) => (...args) => sent.push({ scope, event: args.find((value) => typeof value === 'string' && value.includes(':')), payload: args.at(-1) }) });
      const push = { notifyRole: async () => {}, notifyUser: async () => {}, notifyWaiter: async () => {} };
      const audit = new AuditService(db);
      const settings = new SettingsService(db, audit, events);
      const shifts = new WaiterShiftsService(db, events, push);
      const orders = new OrdersService(db, events, shifts, push, settings, { recalculateDishes: async () => {} }, audit, new IngredientStockService());
      const auth = new AuthService(db, new JwtService({}));
      const strategy = new JwtStrategy(db);
      const offline = new TillOfflineService(db, auth, strategy, orders, new PaymentsService(db, orders, settings), new CashShiftsService(db, audit, events), new DishesService(db), settings, audit);
      const tickets = new KitchenTicketsService(db, events);
      await settings.ensure();
      await db.settings.updateMany({ data: { paymentTaker: 'waiter' } });

      const worker = async (name, role = 'WAITER') => {
        const user = await db.user.create({ data: { role, phone: randomUUID(), name, passwordHash: 'fixture' } });
        const actor = await strategy.validate({ headers: { 'x-edu-workspace': 'terminal' } }, { sub: user.id, role });
        return { ...actor, pass: await auth.issueOfflinePass(actor) };
      };
      const [cashier, second, owner] = [await worker('Кассир'), await worker('Сменщик'), await worker('Владелец', 'OWNER')];
      const shift = await db.waiterShift.create({ data: { waiterId: cashier.id, status: 'closed', startedAt: new Date(Date.now() - 5 * 3600_000), endedAt: new Date(Date.now() - 600_000) } });

      const hall = await db.hall.create({ data: { name: 'Зал' } });
      const category = await db.category.create({ data: { name: 'Горячее', prepStation: 'kitchen' } });
      const dish = (name, price = '100') => db.dish.create({ data: { name, categoryId: category.id, price } });
      const [soup, plov, latte] = [await dish('Суп'), await dish('Плов', '250'), await dish('Латте', '150')];
      let number = 1;
      const newTable = () => db.table.create({ data: { hallId: hall.id, number: number++ } });
      const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
      const line = ({ id }, unit, quantity = 1, more = {}) => ({ id: randomUUID(), dishId: id, quantity, unit, unitFinal: unit, ...more });
      const step = (kind, at, more = {}) => ({ id: randomUUID(), kind, at: ago(at), pass: cashier.pass, ...more });
      const bring = (orderId, operations, sender = cashier) => offline.order(sender, { orderId, operations });
      const kitchenHeard = () => sent.filter(({ event }) => event === 'kitchen:new_order').length;

      await t.test('a whole check: the time, the number, the price of the till, and nothing twice', async () => {
        const [id, table] = [randomUUID(), await newTable()];
        const operations = [
          step('create', 90, { tableId: table.id, number: '№А5', comment: 'у окна', items: [line(soup, 80, 2), line(plov, 250)] }),
          step('add', 80, { items: [line(latte, 150)] }),
          step('served', 60), step('pay', 45, { method: 'mixed', cashAmount: 300, cardAmount: 260, expectedAmount: 560 }),
        ];
        sent.length = 0;
        const answer = await bring(id, operations);
        assert.deepEqual([answer.done, answer.refusal], [4, null]);
        assert.equal(kitchenHeard(), 0, 'the food is eaten: nobody cooks it again');
        const order = await db.order.findUniqueOrThrow({ where: { id }, include: { items: true, payments: true, table: true } });
        assert.deepEqual([order.orderNumber, order.status, Number(order.finalAmount), order.waiterId, order.waiterShiftId], ['№А5', 'paid', 560, cashier.id, shift.id]);
        assert.deepEqual([order.createdAt, order.closedAt, order.payments[0].paidAt].map((date) => date.toISOString()), [operations[0].at, operations[3].at, operations[3].at]);
        assert.deepEqual(order.items.map((item) => item.id).sort(), [...operations[0].items, ...operations[1].items].map((item) => item.id).sort());
        assert.equal(order.table.status, 'free');
        const journal = await db.auditLog.findMany({ where: { orderId: id }, orderBy: { createdAt: 'asc' } });
        assert.ok(journal.some(({ description }) => description.includes('Суп — 80 с вместо 100 с')));
        assert.equal(journal.find(({ actionType }) => actionType === 'ORDER_PAID').createdAt.toISOString(), operations[3].at);

        const counts = async () => [await db.order.count(), await db.orderItem.count(), await db.payment.count(), await db.orderAction.count()];
        const before = await counts();
        assert.equal((await bring(id, operations)).done, 4);
        // The marks of the steps are lost, as if the server fell between the step and its mark.
        await db.orderAction.deleteMany({ where: { orderId: id, type: 'till_offline' } });
        const again = await bring(id, operations.filter(({ kind }) => kind !== 'add'));
        assert.deepEqual([again.done, again.refusal], [3, null]);
        assert.deepEqual((await counts()).slice(0, 3), before.slice(0, 3));

        await db.waiterShift.create({ data: { waiterId: cashier.id, status: 'active', startedAt: new Date(Date.now() - 300_000) } });
        const online = await orders.create(cashier, { tableId: table.id, idempotencyKey: randomUUID(), items: [{ dishId: soup.id, quantity: 1 }] });
        assert.equal(online.orderNumber, '№1', 'numbers of the till do not move the numbers of the cafe');
      });

      await t.test('the same number of another till gets an addition; a busy table gets a second check', async () => {
        const table = await newTable();
        const first = await orders.create(second, { tableId: table.id, idempotencyKey: randomUUID(), items: [{ dishId: soup.id, quantity: 1 }] }).catch((error) => error);
        assert.match(first.message, /Сначала начните смену/);
        await db.waiterShift.create({ data: { waiterId: second.id, status: 'active' } });
        const online = await orders.create(second, { tableId: table.id, idempotencyKey: randomUUID(), items: [{ dishId: soup.id, quantity: 1 }] });
        // Numbers begin anew every day: the two orders are a minute apart, so that the test holds after midnight too.
        await bring(randomUUID(), [step('create', 31, { tableId: (await newTable()).id, number: '№Б5', items: [line(plov, 250)] }), step('served', 31), step('pay', 31, { method: 'cash', expectedAmount: 250 })]);
        const id = randomUUID();
        const answer = await bring(id, [step('create', 30, { tableId: table.id, number: '№Б5', items: [line(plov, 250)] })]);
        assert.equal(answer.refusal, null);
        assert.deepEqual([answer.order.orderNumber, answer.order.splitFromOrderId], ['№Б5/2', online.id]);
        assert.equal((await bring(id, [step('served', 20), step('pay', 10, { method: 'cash', expectedAmount: 250 })])).order.status, 'paid');
        assert.notEqual((await db.table.findUniqueOrThrow({ where: { id: table.id } })).status, 'free', 'the check of the waiter is still open');
      });

      await t.test('an order still open goes to the kitchen, except the dishes the till has printed itself', async () => {
        await new PreparationStationsController(db, events, audit).update(owner, 'kitchen', { orderMode: 'tickets' });
        await db.preparationStation.updateMany({ data: { ticketsSince: new Date(Date.now() - 3600_000) } });
        const texts = async () => (await tickets.take(cashier, ['kitchen'])).flatMap(({ document }) => document.blocks.map(({ text }) => text).filter(Boolean));
        await texts();
        const id = randomUUID();
        const [told, silent] = [line(soup, 100), line(plov, 250, 2)];
        sent.length = 0;
        const { order } = await bring(id, [step('create', 20, { tableId: (await newTable()).id, number: '№А6', items: [told, silent], told: [told.id] })]);
        assert.equal(order.status, 'sent_to_kitchen');
        assert.equal(kitchenHeard(), 1);
        const printed = await texts();
        assert.ok(printed.includes('2 × Плов') && printed.includes('№А6') && !printed.includes('1 × Суп'));

        await bring(id, [step('cancel-item', 15, { itemId: told.id, reason: 'Гость передумал', told: [told.id] })]);
        assert.deepEqual(await texts(), [], 'the till has printed the cancellation too');
        await bring(id, [step('cancel-item', 14, { itemId: silent.id, reason: 'Гость передумал' })]);
        assert.ok((await texts()).includes('−2 × Плов'));
        const closed = await db.order.findUniqueOrThrow({ where: { id } });
        assert.equal(closed.status, 'cancelled');

        const eaten = randomUUID();
        await bring(eaten, [step('create', 10, { tableId: (await newTable()).id, number: '№А7', items: [line(soup, 100)] }), step('served', 5)]);
        assert.deepEqual(await texts(), []);
      });

      await t.test('the menu changed meanwhile: what was sold stays sold', async () => {
        const modifiers = new MenuModifiersService(db);
        const { groups: [group] } = await modifiers.save(latte.id, { allowIngredientExclusions: false, groups: [{ name: 'Сироп', selectionMode: 'multiple', minSelections: 0, options: [{ name: 'Ваниль', price: 30 }] }] }, { id: cashier.id, name: 'QA' });
        const supplies = await offline.supplies(cashier);
        assert.equal(supplies.modifiers[latte.id + '|'].groups[0].options[0].name, 'Ваниль');
        assert.equal(supplies.receipt.cafeName, (await settings.ensure()).cafeName);
        await db.menuModifierOption.updateMany({ data: { isActive: false } });
        await db.dish.update({ where: { id: latte.id }, data: { isAvailable: false, isActive: false } });
        const id = randomUUID();
        const option = { optionId: group.options[0].id, quantity: 1 };
        const { order, refusal } = await bring(id, [step('create', 12, { tableId: (await newTable()).id, number: '№А8',
          items: [line(latte, 180, 2, { modifierSelections: [option], soldModifiers: [{ ...option, name: 'Ваниль', price: 30 }] })] })]);
        assert.equal(refusal, null);
        assert.equal(Number(order.finalAmount), 360);
        assert.equal(order.items[0].modifierSelections[0].name, 'Ваниль');
      });

      await t.test('a refused step stops the order and says why; the rest waits', async () => {
        const id = randomUUID();
        const operations = [step('create', 9, { tableId: (await newTable()).id, number: '№А9', items: [line(soup, 100)] }), step('served', 8), step('pay', 7, { method: 'cash', expectedAmount: 100 })];
        await bring(id, operations.slice(0, 1));
        await orders.addItems(id, cashier, [{ dishId: plov.id, quantity: 1 }], randomUUID());
        const answer = await bring(id, operations);
        assert.deepEqual([answer.done, answer.refusal.status], [2, 409]);
        assert.match(answer.refusal.message, /Сумма заказа изменилась/);
        assert.equal(answer.order.status, 'served');
        assert.equal(await db.payment.count({ where: { orderId: id } }), 0);
      });

      await t.test('the answer was lost: the same order goes on by the ids of the till', async () => {
        const [id, key, dishId, more] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
        const table = await newTable();
        const online = await orders.create(cashier, { tableId: table.id, idempotencyKey: id, ownIds: true, items: [{ id: dishId, dishId: soup.id, quantity: 1 }] });
        await orders.addItems(id, cashier, [{ id: more, dishId: plov.id, quantity: 1 }], key, true);
        assert.deepEqual([online.id, online.items[0].id], [id, dishId]);
        const answer = await bring(id, [step('create', 9, { tableId: table.id, number: '№А20', items: [line(soup, 100, 1, { id: dishId })], told: [dishId] }),
          step('add', 8, { key, items: [line(plov, 250, 1, { id: more })] }), step('cancel-item', 7, { itemId: more, reason: 'Гость передумал' })]);
        assert.deepEqual([answer.refusal, answer.order.orderNumber, answer.order.items.length, Number(answer.order.finalAmount)], [null, online.orderNumber, 2, 100]);
        assert.ok(await db.kitchenTicketLine.findUnique({ where: { orderItemId: dishId } }));
        await assert.rejects(orders.create(cashier, { tableId: (await newTable()).id, idempotencyKey: 'key', ownIds: true, items: [{ id: 'x', dishId: soup.id, quantity: 1 }] }), { status: 400 });
      });

      await t.test('a part of the portions cancelled without the internet, also when the answer was lost', async () => {
        const [id, dishId] = [randomUUID(), randomUUID()];
        const operations = [step('create', 9, { tableId: (await newTable()).id, number: '№А21', items: [line(soup, 100, 3, { id: dishId })], told: [dishId] }),
          step('cancel-item', 7, { itemId: dishId, reason: 'Гость передумал', quantity: 1, expectedQuantity: 3, told: [dishId] })];
        for (const again of [false, true]) {
          if (again) await db.orderAction.deleteMany({ where: { orderId: id, type: 'till_offline' } });
          const answer = await bring(id, operations);
          assert.deepEqual([answer.done, answer.refusal, Number(answer.order.finalAmount)], [2, null, 200]);
          assert.deepEqual(answer.order.items.map(({ status, quantity }) => [status, quantity]).sort(), [['cancelled', 1], ['new', 2]]);
        }
        assert.equal((await db.kitchenTicketLine.findUniqueOrThrow({ where: { orderItemId: dishId } })).quantity, 2, 'the cook has read the ticket of the till');
        // Meanwhile the order was changed on the server: the step is not guessed.
        const late = await bring(id, [step('cancel-item', 5, { itemId: dishId, reason: 'Гость передумал', quantity: 1, expectedQuantity: 5 })]);
        assert.deepEqual([late.done, late.refusal.status], [0, 409]);
      });

      await t.test('another employee may send the work, but only with the pass of the one who did it', async () => {
        const id = randomUUID();
        const create = (pass) => step('create', 6, { pass, tableId: number, number: '№Б1', items: [line(soup, 100)] });
        const table = await newTable();
        const foreign = await bring(id, [{ ...create('nobody'), tableId: table.id }], second);
        assert.deepEqual([foreign.done, foreign.refusal.status], [0, 403]);
        const { order } = await bring(id, [{ ...create(cashier.pass), tableId: table.id }], second);
        assert.equal(order.waiterId, cashier.id);
        await assert.rejects(auth.refresh(cashier.pass), { status: 401 });
        await assert.rejects(auth.terminalStaff(cashier.pass), { status: 401 });
        await db.user.update({ where: { id: cashier.id }, data: { isActive: false } });
        const fired = await bring(id, [step('served', 5)], second);
        assert.deepEqual([fired.done, fired.refusal.status], [0, 403]);
        await db.user.update({ where: { id: cashier.id }, data: { isActive: true } });
      });

      await t.test('paid packaging: not in a check already paid, in the sum of an open one', async () => {
        const box = await db.ingredient.create({ data: { name: 'Бокс', kind: 'packaging', unitType: 'count', displayUnit: 'pcs', chargePrice: 15 } });
        await db.recipeItem.create({ data: { dishId: soup.id, ingredientId: box.id, amount: 1 } });
        const takeaway = () => line(soup, 100, 1, { takeaway: true });
        const paid = await bring(randomUUID(), [step('create', 4, { tableId: (await newTable()).id, number: '№А10', items: [takeaway()] }), step('served', 3), step('pay', 2, { method: 'cash', expectedAmount: 100 })]);
        assert.equal(paid.refusal, null);
        assert.deepEqual([paid.refusal, paid.order.status, Number(paid.order.finalAmount)], [null, 'paid', 100]);
        const open = await bring(randomUUID(), [step('create', 4, { tableId: (await newTable()).id, number: '№А11', items: [takeaway()] })]);
        assert.equal(Number(open.order.finalAmount), 115);
        assert.equal(Number((await db.ingredient.findUniqueOrThrow({ where: { id: box.id } })).stock), -2, 'sold more than the warehouse had');
      });

      await t.test('a check divided between the guests, and the payment whose answer was lost', async () => {
        const [id, table] = [randomUUID(), await newTable()];
        const parts = [{ method: 'cash', amount: 62.5 }, { method: 'card', amount: 62.5 }];
        const pay = { method: 'mixed', splitPayments: parts, expectedAmount: 125 };
        const answer = await bring(id, [step('create', 9, { tableId: table.id, number: '№А15', items: [line(soup, 125)] }), step('served', 8), step('pay', 7, pay)]);
        assert.equal(answer.refusal, null);
        const payments = await db.payment.findMany({ where: { orderId: id }, orderBy: { method: 'asc' } });
        assert.deepEqual(payments.map(({ amount, source }) => [Number(amount), source]), [[62.5, 'split'], [62.5, 'split']]);
        assert.deepEqual((await bring(id, [step('pay', 6, pay)])).refusal, null, 'the server took the money, the till did not hear of it');
        assert.equal(await db.payment.count({ where: { orderId: id } }), 2);
      });

      await t.test('the cash shift opened without the internet takes the money of its orders', async () => {
        await db.settings.updateMany({ data: { cashShiftsEnabled: true } });
        const id = randomUUID();
        const operations = [step('create', 3, { pass: owner.pass, tableId: (await newTable()).id, number: '№А12', items: [line(plov, 250)] }), step('served', 2, { pass: owner.pass }), step('pay', 1, { pass: owner.pass, method: 'cash', expectedAmount: 250 })];
        assert.match((await bring(id, operations, owner)).refusal.message, /Откройте кассовую смену/);
        const open = { at: ago(5), pass: owner.pass, amount: 1000 };
        await offline.openCashShift(owner, open);
        await offline.openCashShift(owner, open);
        const [drawer, ...rest] = await db.cashShift.findMany();
        assert.equal(rest.length, 0);
        assert.equal(drawer.openedAt.toISOString(), open.at);
        assert.equal((await bring(id, operations, owner)).refusal, null);
        const sale = await db.financeEntry.findFirstOrThrow({ where: { cashShiftId: drawer.id, kind: 'sale' } });
        assert.deepEqual([Number(sale.amount), sale.occurredAt.toISOString()], [250, operations[2].at]);
      });
    });
  } finally {
    await db.$disconnect();
  }
});
