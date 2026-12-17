require('ts-node/register/transpile-only');
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { validate } = require('class-validator');
const { plainToInstance } = require('class-transformer');
const { runWithTenant, tenantPrismaMiddleware } = require('../src/tenant/tenant-context.ts');
const { OrdersService } = require('../src/orders/orders.service.ts');
const { OrdersController } = require('../src/orders/orders.controller.ts');
const { PaymentsService } = require('../src/payments/payments.service.ts');
const { PaymentsController } = require('../src/payments/payments.controller.ts');
const { SettingsService } = require('../src/settings/settings.service.ts');
const { UpdateSettingsDto } = require('../src/settings/dto.ts');
const { IngredientStockService } = require('../src/warehouse/ingredient-stock.service.ts');
const { getDefaultPermissionsByRole } = require('../src/common/permissions.ts');
const { projectWorkspaceUser } = require('../src/common/workspace-access.ts');

const url = process.env.ORDER_FEATURE_TEST_DATABASE_URL;
if (url && (!['localhost', '127.0.0.1'].includes(new URL(url).hostname) || !new URL(url).pathname.includes('test'))) {
  throw new Error('Only a dedicated local test database is allowed');
}

test('PostgreSQL: «Кто принимает оплату» — with the till chosen a waiter cannot take payment, even through the API', { skip: !url }, async (t) => {
  const db = new PrismaClient({ datasourceUrl: url });
  db.$use(tenantPrismaMiddleware);
  const cafe = await db.cafe.create({ data: { name: 'Payment taker QA ' + randomUUID() } });
  try {
    await runWithTenant({ cafeId: cafe.id }, async () => {
      const events = new Proxy({}, { get: () => () => {} });
      const audit = { log: async () => {} };
      const push = { notifyRole: async () => {}, notifyUser: async () => {}, notifyWaiter: async () => {} };
      const settings = new SettingsService(db, audit, events);
      const orders = new OrdersService(db, events, { shiftForTerminalOrder: async () => null }, push, settings,
        { recalculateDishes: async () => {} }, audit, new IngredientStockService());
      const paymentsController = new PaymentsController(new PaymentsService(db, orders, settings));
      const ordersController = new OrdersController(orders, settings);
      await settings.ensure();

      // Terminal sessions as JwtStrategy builds them: a plain waiter, a cashier (the seeded «Касса» rights) and the owner.
      const session = async (identityRole, grant = () => {}) => {
        const user = await db.user.create({ data: { role: identityRole, phone: randomUUID(), name: identityRole, passwordHash: 'fixture' } });
        const permissions = getDefaultPermissionsByRole(identityRole);
        grant(permissions);
        return projectWorkspaceUser({ id: user.id, role: identityRole, name: user.name, phone: user.phone, cafeId: cafe.id, permissions }, 'terminal');
      };
      const waiter = await session('WAITER');
      const cashier = await session('WAITER', (p) => Object.assign(p.actions, { printReceipts: true, createDeliveryOrders: true, viewAllOrders: true }));
      const owner = await session('OWNER');
      const admin = { id: owner.id, role: 'ADMIN', name: 'Администратор' };
      const ownerActor = { id: owner.id, role: 'OWNER', name: 'Владелец' };
      assert.equal(waiter.permissions.actions.acceptOrderPayments, true, 'the waiter position itself allows payment');

      const hall = await db.hall.create({ data: { name: 'Зал' } });
      const category = await db.category.create({ data: { name: 'Напитки', prepStation: 'none' } });
      const tea = await db.dish.create({ data: { name: 'Чай', categoryId: category.id, price: '60' } });
      let nextTable = 1;
      const servedOrder = async (actor) => {
        const table = await db.table.create({ data: { hallId: hall.id, number: nextTable++ } });
        const order = await orders.create(actor, { tableId: table.id, idempotencyKey: randomUUID(), items: [{ dishId: tea.id, quantity: 2 }] });
        return orders.served(order.id, actor.id);
      };
      const cash = (order) => ({ orderId: order.id, method: 'cash', expectedAmount: Number(order.finalAmount) });
      const split = (order) => ({ idempotencyKey: randomUUID(), expectedUpdatedAt: order.updatedAt.toISOString(),
        items: [{ itemId: order.items[0].id, quantity: 1 }] });
      const paymentsOf = (order) => db.payment.count({ where: { orderId: order.id } });

      await t.test('waiters take payment by default, as before; only the owner changes it', async () => {
        assert.equal((await settings.getPublic()).paymentTaker, 'waiter');
        assert.equal((await settings.getForAdmin()).paymentTaker, 'waiter');
        const order = await servedOrder(waiter);
        assert.equal((await paymentsController.pay(waiter, cash(order))).status, 'paid');
        await assert.rejects(settings.update({ paymentTaker: 'register' }, admin), { status: 403 });
        assert.equal((await settings.getPublic()).paymentTaker, 'waiter');
        const invalid = await validate(plainToInstance(UpdateSettingsDto, { paymentTaker: 'kitchen' }));
        assert.deepEqual(invalid.map(({ property }) => property), ['paymentTaker']);
      });

      await t.test('«Касса»: the waiter can neither take the money nor bring the bill to payment or split it', async () => {
        await settings.update({ paymentTaker: 'register' }, ownerActor);
        assert.equal((await settings.getPublic()).paymentTaker, 'register');
        const order = await servedOrder(waiter);
        const denied = { status: 403, message: /Оплату принимает касса/ };
        await assert.rejects(paymentsController.pay(waiter, cash(order)), denied);
        await assert.rejects(paymentsController.pay(waiter, { orderId: order.id, method: 'mixed', cashAmount: 60, cardAmount: 60 }), denied);
        await assert.rejects(paymentsController.pay(waiter, { orderId: order.id, method: 'cash', splitPayments: [
          { method: 'cash', amount: 60 }, { method: 'card', amount: 60 },
        ] }), denied);
        await assert.rejects(ordersController.toPayment(order.id, waiter), denied);
        await assert.rejects(ordersController.split(order.id, waiter, split(order)), denied);
        const unchanged = await db.order.findUniqueOrThrow({ where: { id: order.id } });
        assert.equal(unchanged.status, 'served');
        assert.equal(unchanged.paymentStatus, 'pending');
        assert.equal(await paymentsOf(order), 0);
        assert.equal(await db.order.count({ where: { splitFromOrderId: order.id } }), 0);
      });

      await t.test('«Касса»: the cashier and the owner at the till take payment', async () => {
        const cashierOrder = await servedOrder(cashier);
        assert.equal((await ordersController.toPayment(cashierOrder.id, cashier)).status, 'waiting_payment');
        assert.equal((await paymentsController.pay(cashier, cash(cashierOrder))).status, 'paid');
        const ownerOrder = await servedOrder(owner);
        assert.equal((await paymentsController.pay(owner, cash(ownerOrder))).status, 'paid');
      });

      await t.test('the till\'s cashier sees every waiter\'s order and closes it without a handover', async () => {
        const waiterOrder = await servedOrder(waiter);
        const cashierOrder = await servedOrder(cashier);
        const ids = async (actor) => (await ordersController.active(actor)).map(({ id }) => id);
        assert.ok((await ids(cashier)).includes(waiterOrder.id), 'the cashier sees the waiter\'s order');
        assert.ok(!(await ids(waiter)).includes(cashierOrder.id), 'a waiter still sees only his own');
        assert.equal((await ordersController.findOne(waiterOrder.id, cashier)).id, waiterOrder.id);
        await assert.rejects(ordersController.findOne(cashierOrder.id, waiter), { status: 403 });
        assert.equal((await ordersController.toPayment(waiterOrder.id, cashier)).status, 'waiting_payment');
        const paid = await paymentsController.pay(cashier, cash(await db.order.findUniqueOrThrow({ where: { id: waiterOrder.id } })));
        assert.equal(paid.status, 'paid');
        // The bill stays the waiter's: his sale, the cashier's payment.
        assert.equal(paid.waiterId, waiter.id);
        assert.equal((await db.payment.findFirstOrThrow({ where: { orderId: waiterOrder.id } })).cashierId, cashier.id);
        // The cashier prints the bill; the waiter cannot print someone else's.
        assert.ok((await paymentsController.receipt(cashier, waiterOrder.id, 'true')).items.length > 0);
        await assert.rejects(paymentsController.receipt(waiter, cashierOrder.id, 'true'), { status: 403 });
        await paymentsController.pay(cashier, cash(cashierOrder));
      });

      await t.test('«Официант»: the waiter closes the bill himself', async () => {
        await settings.update({ paymentTaker: 'waiter' }, ownerActor);
        assert.equal((await settings.getPublic()).paymentTaker, 'waiter');
        const order = await servedOrder(waiter);
        const divided = await ordersController.split(order.id, waiter, split(order));
        assert.equal(divided.newOrder.splitFromOrderId, order.id);
        assert.equal((await ordersController.toPayment(order.id, waiter)).status, 'waiting_payment');
        assert.equal((await paymentsController.pay(waiter, cash(divided.sourceOrder))).status, 'paid');
        assert.equal(await paymentsOf(order), 1);

        // Back to the till: the waiter is stopped again.
        await settings.update({ paymentTaker: 'register' }, ownerActor);
        await assert.rejects(paymentsController.pay(waiter, cash(divided.newOrder)), { status: 403 });
        assert.equal(await paymentsOf(divided.newOrder), 0);
      });
    });
  } finally {
    await db.$disconnect();
  }
});
