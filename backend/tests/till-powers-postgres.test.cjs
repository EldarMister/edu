require('ts-node/register/transpile-only');
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { runWithTenant, tenantPrismaMiddleware } = require('../src/tenant/tenant-context.ts');
const { getDefaultPermissionsByRole } = require('../src/common/permissions.ts');
const { OrdersService } = require('../src/orders/orders.service.ts');
const { OrderRefundsService } = require('../src/orders/order-refunds.service.ts');
const { PaymentsService } = require('../src/payments/payments.service.ts');
const { ReceiptPrintsService } = require('../src/receipt-prints/receipt-prints.service.ts');
const { SettingsService } = require('../src/settings/settings.service.ts');
const { IngredientStockService } = require('../src/warehouse/ingredient-stock.service.ts');

const url = process.env.ORDER_FEATURE_TEST_DATABASE_URL;
if (url && (!['localhost', '127.0.0.1'].includes(new URL(url).hostname) || !new URL(url).pathname.includes('test'))) {
  throw new Error('Only a dedicated local test database is allowed');
}

test('PostgreSQL: a position decides what the till does without the administrator', { skip: !url }, async (t) => {
  const db = new PrismaClient({ datasourceUrl: url });
  db.$use(tenantPrismaMiddleware);
  const cafe = await db.cafe.create({ data: { name: 'Till powers QA ' + randomUUID() } });
  try {
    await runWithTenant({ cafeId: cafe.id }, async () => {
      const makeUser = (name) => db.user.create({ data: { role: 'WAITER', phone: randomUUID(), name, passwordHash: 'fixture' } });
      const [waiter, cashier] = [await makeUser('Официант'), await makeUser('Кассир')];
      const as = (user, ...actions) => {
        const permissions = getDefaultPermissionsByRole('WAITER');
        for (const action of actions) permissions.actions[action] = true;
        return { ...user, permissions };
      };
      const told = [];
      const events = new Proxy({}, { get: (_, scope) => (...args) => told.push({ scope, args }) });
      const audit = { log: async () => {} };
      const push = { notifyRole: async () => {}, notifyUser: async () => {}, notifyWaiter: async () => {} };
      const settings = new SettingsService(db, audit, events);
      const stock = new IngredientStockService();
      const orders = new OrdersService(db, events, { shiftForTerminalOrder: async () => null }, push, settings,
        { recalculateDishes: async () => {} }, audit, stock);
      const refunds = new OrderRefundsService(db, audit, events, stock);
      const prints = new ReceiptPrintsService(db, events, { fiscalizeOrder: async () => null }, push, new PaymentsService(db, orders, settings), settings);
      await settings.ensure();

      const hall = await db.hall.create({ data: { name: 'Зал' } });
      const meals = await db.category.create({ data: { name: 'Горячее', prepStation: 'kitchen' } });
      const [soup, tea] = await Promise.all(['Суп', 'Чай'].map((name) => db.dish.create({ data: { name, categoryId: meals.id, price: '150' } })));
      let nextTable = 1;
      const served = async () => {
        const table = await db.table.create({ data: { hallId: hall.id, number: nextTable++ } });
        const order = await orders.create(as(waiter), { tableId: table.id, idempotencyKey: randomUUID(),
          items: [{ dishId: soup.id, quantity: 1 }, { dishId: tea.id, quantity: 1 }] });
        await db.orderItem.updateMany({ where: { orderId: order.id }, data: { status: 'served' } });
        await db.order.update({ where: { id: order.id }, data: { status: 'served' } });
        return order;
      };
      const paid = async (closedAt = new Date()) => {
        const order = await served();
        await db.payment.create({ data: { cashierId: cashier.id, orderId: order.id, method: 'cash', amount: 300 } });
        await db.order.update({ where: { id: order.id }, data: { status: 'paid', paymentStatus: 'paid', paymentMethod: 'cash', closedAt } });
        return order;
      };

      await t.test('a dish and an order already served are cancelled only with the power, on the orders the employee sees', async () => {
        const order = await served();
        const [first] = order.items;
        await assert.rejects(orders.cancelReadyItem(order.id, first.id, as(cashier, 'viewAllOrders'), 'Гость отказался'), { status: 403 });
        await assert.rejects(orders.cancelReadyItem(order.id, first.id, as(cashier, 'tillCancel'), 'Гость отказался'), { status: 403 });
        await assert.rejects(orders.cancelReadyItem(order.id, first.id, as(waiter), 'Гость отказался'), { status: 403 });
        const power = as(cashier, 'viewAllOrders', 'tillCancel');
        const after = await orders.cancelReadyItem(order.id, first.id, power, 'Гость отказался');
        assert.equal(after.items.find(({ id }) => id === first.id).status, 'cancelled');
        assert.equal(+after.finalAmount, 150);
        await assert.rejects(orders.cancelOrder(order.id, as(cashier, 'viewAllOrders', 'tillEdit'), 'Гость ушёл'), { status: 403 });
        assert.equal((await orders.cancelOrder(order.id, power, 'Гость ушёл')).status, 'cancelled');
        const closed = await paid();
        await assert.rejects(orders.cancelOrder(closed.id, power, 'Гость ушёл'), { status: 403 });
      });

      await t.test('a refund is done at once with the power, on any day; without it stays a request for today', async () => {
        const old = await paid(new Date(Date.now() - 3 * 86_400_000));
        const till = as(cashier, 'viewAllOrders');
        const power = as(cashier, 'viewAllOrders', 'tillRefunds');
        await assert.rejects(refunds.quote(till, old.id, {}), { status: 400 });
        const quote = await refunds.quote(power, old.id, {});
        const input = { requestId: randomUUID(), reason: 'Гость отказался', quoteVersion: quote.version };
        await assert.rejects(refunds.create(till, old.id, { ...input, approval: { fundsReturned: true } }, true), { status: 403 });
        await assert.rejects(refunds.create(as(cashier, 'tillRefunds'), old.id, { ...input, approval: { fundsReturned: true } }, true), { status: 403 });
        await assert.rejects(refunds.create(power, old.id, input, true), { status: 400 });
        told.length = 0;
        const done = await refunds.create(power, old.id, { ...input, approval: { fundsReturned: true } }, true);
        assert.deepEqual([done.status, done.decidedByName], ['approved', 'Кассир']);
        assert.equal(+(await db.order.findUniqueOrThrow({ where: { id: old.id } })).refundedAmount, 300);
        const informed = told.filter(({ scope, args }) => scope === 'emitToWaiter' && args[1] === 'order:refund_updated').map(({ args }) => args[0]);
        assert.deepEqual(informed, [waiter.id]);

        const today = await paid();
        const asked = await refunds.quote(as(waiter), today.id, {});
        const request = await refunds.create(as(waiter), today.id, { requestId: randomUUID(), reason: 'Ошибка', quoteVersion: asked.version }, false);
        assert.equal(request.status, 'pending');
        await assert.rejects(refunds.decide(till, request.id, 'rejected'), { status: 403 });
        assert.equal((await refunds.decide(power, request.id, 'approved', { fundsReturned: true })).status, 'approved');
      });

      await t.test('the till with the power has the list of waiting requests: everyone\'s, or only of its own orders', async () => {
        const [mine, other] = [await paid(), await paid()];
        await db.order.update({ where: { id: mine.id }, data: { waiterId: cashier.id } });
        const ask = async (order, user) => {
          const { version } = await refunds.quote(user, order.id, {});
          return refunds.create(user, order.id, { requestId: randomUUID(), reason: 'Ошибка', quoteVersion: version }, false);
        };
        told.length = 0;
        const first = await ask(mine, as(cashier));
        const second = await ask(other, as(waiter));
        const queued = () => told.filter(({ scope }) => scope === 'emitToRefundTills').map(({ args: [by, event, { status, refundId }] }) => [by, event, status, refundId]);
        assert.deepEqual(queued(), [[cashier.id, 'order:refund_queue', 'pending', first.id], [waiter.id, 'order:refund_queue', 'pending', second.id]]);

        await assert.rejects(refunds.pending(as(waiter)), { status: 403 });
        await assert.rejects(refunds.pending(as(cashier, 'viewAllOrders')), { status: 403 });
        const ids = async (...actions) => (await refunds.pending(as(cashier, ...actions))).map(({ id }) => id);
        assert.deepEqual(await ids('tillRefunds'), [first.id]);
        assert.deepEqual(await ids('viewAllOrders', 'tillRefunds'), [first.id, second.id]);
        await assert.rejects(refunds.decide(as(cashier, 'tillRefunds'), second.id, 'rejected'), { status: 403 });

        told.length = 0;
        const power = as(cashier, 'viewAllOrders', 'tillRefunds');
        assert.equal((await refunds.decide(power, second.id, 'rejected')).status, 'rejected');
        assert.deepEqual(queued(), [[cashier.id, 'order:refund_queue', 'rejected', second.id]]);
        await assert.rejects(refunds.decide(power, second.id, 'approved', { fundsReturned: true }), { status: 409 });
        assert.deepEqual(await ids('viewAllOrders', 'tillRefunds'), [first.id]);
        assert.equal((await refunds.decide(power, first.id, 'approved', { fundsReturned: true })).status, 'approved');
        assert.deepEqual(await ids('viewAllOrders', 'tillRefunds'), []);
      });

      await t.test('the till asks to print anyone\'s receipt and bill; a waiter only their own', async () => {
        const order = await paid();
        const till = as(cashier, 'viewAllOrders');
        await assert.rejects(prints.create(as(cashier), order.id, 'receipt'), /Это не ваш заказ/);
        await assert.rejects(prints.create(as(waiter), order.id, 'preliminary'), /Счёт доступен для открытого заказа/);
        const receipt = await prints.create(till, order.id, 'receipt');
        assert.deepEqual([receipt.waiterId, receipt.waiterName, receipt.status], [cashier.id, 'Кассир', 'pending']);
        assert.equal((await prints.create(till, order.id, 'receipt')).id, receipt.id);
        await assert.rejects(prints.create(as(waiter), order.id, 'receipt'), /Печать уже запросил сотрудник Кассир/);
        assert.equal((await prints.create(till, order.id, 'preliminary')).type, 'preliminary');
      });
    });
  } finally {
    const where = { cafeId: cafe.id };
    await db.receiptPrintRequest.deleteMany({ where });
    await db.financeEntry.deleteMany({ where });
    await db.order.deleteMany({ where });
    await db.dish.deleteMany({ where });
    await db.category.deleteMany({ where });
    await db.table.deleteMany({ where });
    await db.hall.deleteMany({ where });
    await db.user.deleteMany({ where });
    await db.settings.deleteMany({ where });
    await db.cafe.delete({ where: { id: cafe.id } });
    await db.$disconnect();
  }
});
