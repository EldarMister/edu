require('ts-node/register/transpile-only');
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { runWithTenant, tenantPrismaMiddleware } = require('../src/tenant/tenant-context.ts');
const { OrdersService } = require('../src/orders/orders.service.ts');
const { OrdersController } = require('../src/orders/orders.controller.ts');
const { PaymentsService } = require('../src/payments/payments.service.ts');
const { PaymentsController } = require('../src/payments/payments.controller.ts');
const { SettingsService } = require('../src/settings/settings.service.ts');
const { IngredientStockService } = require('../src/warehouse/ingredient-stock.service.ts');
const { AtlasService } = require('../src/atlas/atlas.service.ts');
const { AtlasTillController } = require('../src/atlas/atlas-till.controller.ts');
const { AtlasApiError, sealSecret } = require('../src/atlas/atlas-client.ts');
const { buildTerminalReport, terminalReportOrderSelect } = require('../src/admin/terminal-report.ts');
const { getDefaultPermissionsByRole } = require('../src/common/permissions.ts');
const { projectWorkspaceUser } = require('../src/common/workspace-access.ts');

const url = process.env.ORDER_FEATURE_TEST_DATABASE_URL;
if (url && (!['localhost', '127.0.0.1'].includes(new URL(url).hostname) || !new URL(url).pathname.includes('test'))) {
  throw new Error('Only a dedicated local test database is allowed');
}

test('PostgreSQL: an Atlas order at the till — the courier marks the delivery, Atlas brings the payment, the till takes none', { skip: !url }, async (t) => {
  const db = new PrismaClient({ datasourceUrl: url });
  db.$use(tenantPrismaMiddleware);
  const cafe = await db.cafe.create({ data: { name: 'Atlas till QA ' + randomUUID() } });
  try {
    await runWithTenant({ cafeId: cafe.id }, async () => {
      const events = new Proxy({}, { get: () => () => {} });
      const audit = { log: async () => {} };
      const push = { notifyRole: async () => {}, notifyUser: async () => {}, notifyWaiter: async () => {} };
      const settings = new SettingsService(db, audit, events);
      const orders = new OrdersService(db, events, { shiftForTerminalOrder: async () => null }, push, settings,
        { recalculateDishes: async () => {} }, audit, new IngredientStockService());
      const atlas = new AtlasService(db, orders, events, audit);
      const till = new AtlasTillController(atlas, orders);
      const paymentsController = new PaymentsController(new PaymentsService(db, orders, settings));
      const ordersController = new OrdersController(orders, settings);
      await settings.ensure();
      // Cash shifts are on and no shift is open: Atlas money does not go through the till, so it does not need one.
      await db.settings.updateMany({ data: { cashShiftsEnabled: true } });

      const ownerUser = await db.user.create({ data: { role: 'OWNER', phone: randomUUID(), name: 'Владелец', passwordHash: 'fixture' } });
      const cashierUser = await db.user.create({ data: { role: 'WAITER', phone: randomUUID(), name: 'Кассир', passwordHash: 'fixture' } });
      const permissions = getDefaultPermissionsByRole('WAITER');
      Object.assign(permissions.actions, { viewAllOrders: true, acceptOrderPayments: true, createDeliveryOrders: true });
      const cashier = projectWorkspaceUser({ id: cashierUser.id, role: 'WAITER', name: cashierUser.name, phone: cashierUser.phone, cafeId: cafe.id, permissions }, 'terminal');

      const category = await db.category.create({ data: { name: 'Горячее', prepStation: 'kitchen' } });
      const plov = await db.dish.create({ data: { name: 'Плов', categoryId: category.id, price: '350' } });
      const lagman = await db.dish.create({ data: { name: 'Лагман', categoryId: category.id, price: '320' } });
      const source = await db.orderSource.create({ data: { name: 'Atlas', visibleOnPos: false } });
      await db.atlasLink.create({ data: {
        cafeId: cafe.id, apiUrl: 'http://127.0.0.1:9/api', keyCipher: sealSecret('atlaspos_' + randomUUID()), keyPrefix: 'atlaspos_x',
        restaurantId: 'r1', restaurantName: 'Кафе', orderSourceId: source.id, connectedAt: new Date(Date.now() - 3_600_000),
      } });
      const link = await db.atlasLink.findUniqueOrThrow({ where: { cafeId: cafe.id } });

      // Atlas itself is faked: an action moves the order in Atlas, as the Atlas server does.
      const remote = new Map();
      /** Handover codes Atlas gave the couriers: code → Atlas order. */
      const codes = new Map();
      atlas.client = () => ({
        handover: async (code) => {
          const order = remote.get(codes.get(code));
          if (!order) throw new AtlasApiError(404, 'Код не подошёл. Проверьте код у курьера.');
          Object.assign(order, { status: 'DELIVERING', updatedAt: new Date().toISOString() });
          return { order: { ...order } };
        },
        action: async (atlasOrderId, { action }) => {
          const order = remote.get(atlasOrderId);
          const status = { READY: 'READY', COMPLETE: 'COMPLETED', CANCEL: 'CANCELLED', ACCEPT: 'CONFIRMED' }[action];
          Object.assign(order, { status, updatedAt: new Date().toISOString(), completedAt: status === 'COMPLETED' ? new Date().toISOString() : null });
          return { order: { ...order } };
        },
      });

      let atlasNumber = 0;
      const atlasOrder = async ({ paymentMethod, fulfillment = 'DELIVERY', deliveryMethod = 'ATLAS' }) => {
        const id = randomUUID();
        const now = new Date().toISOString();
        const line = (dish, price) => ({ dishId: randomUUID(), name: dish.name, portion: '', quantity: 1, unitPrice: price, lineTotal: price, options: [],
          pos: { dishId: dish.id, variantId: null, modifierOptionIds: [], weightBase: null } });
        const payload = {
          id, number: `№AT${++atlasNumber}`, status: 'CONFIRMED', fulfillment, paymentMethod,
          paymentClaimedAt: paymentMethod === 'ONLINE' ? now : null, paymentConfirmedAt: paymentMethod === 'ONLINE' ? now : null,
          subtotal: 670, deliveryFee: 150, total: 820, address: 'улица Ленина, 1', comment: '', client: { name: 'Клиент', phone: '+996500000000' },
          estimatedReadyAt: null, createdAt: now, updatedAt: now, completedAt: null, deliveryMethod: fulfillment === 'DELIVERY' ? deliveryMethod : null,
          courier: null, cancelReason: null, items: [line(plov, 350), line(lagman, 320)], history: [{ status: 'CONFIRMED', reason: null, createdAt: now }],
        };
        remote.set(id, payload);
        const row = await atlas.store(cafe.id, payload);
        const sent = await atlas.sendToKitchen(link, row);
        assert.equal(sent.kitchenError, null);
        return { row: sent, payload };
      };
      /** Atlas moved the order (the courier picked it up, delivered it): the next sync brings it to the till. */
      const atlasMoves = async ({ row, payload }, status) => {
        Object.assign(payload, { status, updatedAt: new Date().toISOString(), completedAt: status === 'COMPLETED' ? new Date().toISOString() : null });
        await atlas.store(cafe.id, { ...payload }, await db.atlasOrder.findUniqueOrThrow({ where: { id: row.id } }));
        await atlas.followAtlas(link);
      };
      const order = (row) => db.order.findUniqueOrThrow({ where: { id: row.orderId }, include: { payments: true } });
      const salesOf = (orderRow) => db.financeEntry.findMany({
        where: { sourceKey: { in: orderRow.payments.map(({ id }) => 'sale:' + id) } }, include: { account: true },
      });

      // A paid bag goes on every delivery order, but not on an Atlas order: there only the containers of the dishes are used.
      const bag = await db.ingredient.create({ data: { name: 'Пакет', kind: 'packaging', unitType: 'count', displayUnit: 'pcs', stock: 10, avgCost: 2, orderPacking: 1, chargePrice: 20 } });
      // The container of a dish (from its card) is still written off, but its price is not added either.
      const box = await db.ingredient.create({ data: { name: 'Контейнер', kind: 'packaging', unitType: 'count', displayUnit: 'pcs', stock: 10, avgCost: 3, chargePrice: 15 } });
      await db.recipeItem.create({ data: { dishId: plov.id, ingredientId: box.id, amount: 1 } });
      const online = await atlasOrder({ paymentMethod: 'ONLINE' });
      const courier = await atlasOrder({ paymentMethod: 'CASH' });

      await t.test('the kitchen order knows how Atlas is paid', async () => {
        assert.equal((await order(online.row)).externalPayment, 'online');
        assert.equal((await order(courier.row)).externalPayment, 'courier');
        assert.equal((await order(courier.row)).finalAmount.toString(), '670');
        assert.equal((await order(courier.row)).packagingFee.toString(), '0');
        assert.equal((await db.ingredient.findUniqueOrThrow({ where: { id: bag.id } })).stock.toString(), '10');
        assert.equal((await db.ingredient.findUniqueOrThrow({ where: { id: box.id } })).stock.toString(), '8');
      });

      await t.test('the cashier can neither mark the delivery nor take a payment, even through the API', async () => {
        for (const { row } of [online, courier]) await orders.kitchenReady(row.orderId, ownerUser.id);
        const ready = await order(courier.row);
        assert.equal(ready.status, 'ready');
        await assert.rejects(ordersController.pickedUp(ready.id, cashier), { status: 400, message: /курьер в Atlas/ });
        await assert.rejects(ordersController.served(ready.id, cashier), { status: 400, message: /курьер в Atlas/ });
        await assert.rejects(ordersController.toPayment(ready.id, cashier), { status: 409, message: /Курьер оплатил/ });
        await assert.rejects(paymentsController.pay(cashier, { orderId: ready.id, method: 'cash', expectedAmount: 670 }), { status: 409 });
        await assert.rejects(paymentsController.pay(cashier, { orderId: online.row.orderId, method: 'cash', expectedAmount: 670 }), { status: 409, message: /оплачен онлайн/ });
        // A delivery of the Atlas courier is not completed from the till either.
        await assert.rejects(till.complete(ready.id, cashier), { status: 400, message: /курьер в Atlas/ });
        const still = await order(courier.row);
        assert.equal(still.status, 'ready');
        assert.equal(still.payments.length, 0);
      });

      await t.test('the composition of an Atlas order is not changed at the till: no adding, editing, cancelling dishes or splitting', async () => {
        const ownerPermissions = getDefaultPermissionsByRole('OWNER');
        const owner = projectWorkspaceUser({ id: ownerUser.id, role: 'OWNER', name: ownerUser.name, phone: ownerUser.phone, cafeId: cafe.id, permissions: ownerPermissions }, 'terminal');
        const current = await order(online.row);
        const item = (await db.orderItem.findFirstOrThrow({ where: { orderId: current.id } }));
        const fixed = { status: 400, message: /Состав заказа Atlas/ };
        await assert.rejects(orders.addItems(current.id, owner, [{ dishId: plov.id, quantity: 1 }]), fixed);
        await assert.rejects(orders.editOrder(current.id, owner, [{ dishId: plov.id, quantity: 1 }]), fixed);
        await assert.rejects(ordersController.cancelItem(current.id, item.id, owner, { reason: 'Закончилось' }), fixed);
        await assert.rejects(orders.requestItemCancellation(current.id, item.id, cashier, 'Закончилось'), fixed);
        await assert.rejects(orders.splitCheck(current.id, owner, { idempotencyKey: randomUUID(), expectedUpdatedAt: current.updatedAt.toISOString(),
          items: [{ itemId: item.id, quantity: 1 }] }), fixed);
        const after = await order(online.row);
        assert.equal(after.finalAmount.toString(), current.finalAmount.toString());
        assert.equal(await db.orderItem.count({ where: { orderId: current.id, status: { not: 'cancelled' } } }), 2);
      });

      await t.test('the courier picks the order up in Atlas → «Забран» at the till', async () => {
        await atlasMoves(courier, 'DELIVERING');
        assert.equal((await order(courier.row)).status, 'picked_up');
      });

      await t.test('the courier delivers before paying the till → «Выдан», the order waits for the money', async () => {
        await atlasMoves(courier, 'COMPLETED');
        await atlas.followAtlas(link);
        const served = await order(courier.row);
        assert.equal(served.status, 'served');
        assert.equal(served.payments.length, 0);
        await assert.rejects(paymentsController.pay(cashier, { orderId: served.id, method: 'cash', expectedAmount: 670 }), { status: 409, message: /Курьер оплатил/ });
        await assert.rejects(till.courierPaid(online.row.orderId, cashier), { status: 400, message: /не оплачивается курьеру/ });
      });

      await t.test('the courier pays the cashier → cash into the drawer of this till, once', async () => {
        // With cash shifts on, the money needs an open shift of the till, as any cash payment.
        await assert.rejects(till.courierPaid(courier.row.orderId, cashier), { status: 409, message: /кассовую смену/ });
        await db.settings.updateMany({ data: { cashShiftsEnabled: false } });
        const paid = await till.courierPaid(courier.row.orderId, cashier);
        const again = await till.courierPaid(courier.row.orderId, cashier);
        await db.settings.updateMany({ data: { cashShiftsEnabled: true } });
        assert.equal(paid.status, 'paid');
        assert.equal(paid.paymentMethod, 'cash');
        assert.equal(again.id, paid.id);
        const closed = await order(courier.row);
        assert.equal(closed.payments.length, 1);
        assert.equal(closed.payments[0].amount.toString(), '670');
        assert.equal(closed.payments[0].cashierId, cashierUser.id);
        const sales = await salesOf(closed);
        assert.equal(sales.length, 1);
        assert.equal(sales[0].account.name, 'Касса');
        assert.equal(sales[0].amount.toString(), '670');
        // After closing, a payment from the till is still refused.
        await assert.rejects(paymentsController.pay(cashier, { orderId: closed.id, method: 'cash', expectedAmount: 670 }), { status: 409 });
      });

      await t.test('paid online → closes as QR on the settlement account, even straight from «Готов»', async () => {
        await atlasMoves(online, 'COMPLETED');
        const paid = await order(online.row);
        assert.equal(paid.status, 'paid');
        assert.equal(paid.paymentMethod, 'qr');
        const sales = await salesOf(paid);
        assert.equal(sales.length, 1);
        assert.equal(sales[0].account.type, 'noncash');
        assert.equal(sales[0].paymentMethod, 'qr');
      });

      await t.test('a pickup order is handed over from the till: the mark goes to Atlas; paid online it closes by itself', async () => {
        const pickup = await atlasOrder({ paymentMethod: 'ONLINE', fulfillment: 'PICKUP' });
        const kitchenOrder = await order(pickup.row);
        assert.equal(kitchenOrder.source, 'pickup');
        assert.equal(kitchenOrder.externalPayment, 'online');
        await assert.rejects(till.complete(kitchenOrder.id, cashier), { status: 409, message: /не готов/ });
        await orders.kitchenReady(kitchenOrder.id, ownerUser.id);
        await atlasMoves(pickup, 'READY');
        await assert.rejects(ordersController.served(kitchenOrder.id, cashier), { status: 400, message: /Выдан клиенту/ });
        const closed = await till.complete(kitchenOrder.id, cashier);
        assert.equal(closed.status, 'paid');
        assert.equal(closed.paymentMethod, 'qr');
        assert.equal(remote.get(pickup.payload.id).status, 'COMPLETED');
      });

      await t.test('a pickup paid in cash is paid at the till as usual, after it is handed over through Atlas', async () => {
        const pickup = await atlasOrder({ paymentMethod: 'CASH', fulfillment: 'PICKUP' });
        const kitchenOrder = await order(pickup.row);
        assert.equal(kitchenOrder.externalPayment, null);
        await orders.kitchenReady(kitchenOrder.id, ownerUser.id);
        await atlasMoves(pickup, 'READY');
        const handed = await till.complete(kitchenOrder.id, cashier);
        assert.equal(handed.status, 'served');
        await atlas.followAtlas(link);
        assert.equal((await order(pickup.row)).status, 'served', 'the sync does not close it without the money');
        // Cash shifts are not what this checks: the till takes this payment as any other.
        await db.settings.updateMany({ data: { cashShiftsEnabled: false } });
        const paid = await paymentsController.pay(cashier, { orderId: kitchenOrder.id, method: 'cash', expectedAmount: 670 });
        await db.settings.updateMany({ data: { cashShiftsEnabled: true } });
        assert.equal(paid.status, 'paid');
        const sales = await salesOf(await order(pickup.row));
        assert.equal(sales.length, 1);
        assert.equal(sales[0].account.name, 'Касса');
      });

      await t.test('the reports count every Atlas order once, at the amount of its dishes', async () => {
        const paid = await db.order.findMany({ where: { externalOrderId: { startsWith: 'atlas:' }, status: 'paid' }, select: terminalReportOrderSelect });
        assert.equal(paid.length, 4);
        const report = buildTerminalReport(paid, []);
        assert.equal(report.totals.revenue, 670 * 4);
        assert.equal(report.totals.checks, 4);
        assert.equal(report.totals.qr, 670 * 2);
        assert.equal(report.totals.cash, 670 * 2);
        assert.equal(await db.payment.count({ where: { order: { externalOrderId: { startsWith: 'atlas:' } } } }), 4);
        assert.equal(await db.financeEntry.count({ where: { kind: 'sale' } }), 4);
      });

      await t.test('an Atlas order cancelled before delivery is not closed as paid', async () => {
        const lost = await atlasOrder({ paymentMethod: 'CASH' });
        await assert.rejects(till.courierPaid(lost.row.orderId, cashier), { status: 400, message: /ещё готовится/ });
        await orders.cancelOrder(lost.row.orderId, { id: ownerUser.id, role: 'OWNER', name: 'Владелец' }, 'Нет продуктов');
        await atlasMoves(lost, 'COMPLETED');
        const cancelled = await order(lost.row);
        assert.equal(cancelled.status, 'cancelled');
        assert.equal(cancelled.payments.length, 0);
      });

      await t.test('the courier names his code: the order goes to him and his cash into the drawer of this till in one step', async () => {
        const byCode = await atlasOrder({ paymentMethod: 'CASH' });
        await atlasMoves(byCode, 'READY');
        codes.set('4821', byCode.payload.id);
        // Cash shifts are on and none is open: the till could not take his money, so the order does not go to him.
        await assert.rejects(till.handover({ code: '4821' }, cashier), { status: 409, message: /кассовую смену/ });
        assert.equal(remote.get(byCode.payload.id).status, 'READY');
        await db.settings.updateMany({ data: { cashShiftsEnabled: false } });
        await assert.rejects(till.handover({ code: '1111' }, cashier), { status: 400, message: /Код не подошёл/ });
        // The kitchen has not marked it ready yet: the meal is with the courier anyway.
        assert.notEqual((await order(byCode.row)).status, 'ready');
        const result = await till.handover({ code: '4821' }, cashier);
        await db.settings.updateMany({ data: { cashShiftsEnabled: true } });
        assert.equal(result.cash, 670);
        assert.equal(result.paymentError, null);
        assert.equal(result.tillOrderId, byCode.row.orderId);
        assert.equal(remote.get(byCode.payload.id).status, 'DELIVERING');
        assert.equal((await db.atlasOrder.findUniqueOrThrow({ where: { id: byCode.row.id } })).status, 'DELIVERING');
        const paid = await order(byCode.row);
        assert.equal(paid.status, 'paid');
        assert.equal(paid.paymentMethod, 'cash');
        assert.equal(paid.payments.length, 1);
        assert.equal(await db.orderItem.count({ where: { orderId: paid.id, status: { not: 'served' } } }), 0);
        const sales = await salesOf(paid);
        assert.equal(sales.length, 1);
        assert.equal(sales[0].account.name, 'Касса');
        // Atlas completes the delivery later: nothing changes at the till.
        await atlasMoves(byCode, 'COMPLETED');
        assert.equal((await order(byCode.row)).payments.length, 1);
      });

      await t.test('an order paid online goes to the courier by code without a cash shift and closes as QR when Atlas completes it', async () => {
        const byCode = await atlasOrder({ paymentMethod: 'ONLINE' });
        await orders.kitchenReady(byCode.row.orderId, ownerUser.id);
        await atlasMoves(byCode, 'READY');
        codes.set('5555', byCode.payload.id);
        const result = await till.handover({ code: '5555' }, cashier);
        assert.equal(result.cash, null);
        assert.equal((await order(byCode.row)).status, 'picked_up');
        await atlasMoves(byCode, 'COMPLETED');
        const paid = await order(byCode.row);
        assert.equal(paid.status, 'paid');
        assert.equal(paid.paymentMethod, 'qr');
      });

      await t.test('a waiter without the right to take payments cannot hand over while a courier owes cash', async () => {
        const byCode = await atlasOrder({ paymentMethod: 'CASH' });
        await atlasMoves(byCode, 'READY');
        codes.set('7007', byCode.payload.id);
        const waiterPermissions = getDefaultPermissionsByRole('WAITER');
        Object.assign(waiterPermissions.actions, { viewAllOrders: true, acceptOrderPayments: false });
        const waiter = projectWorkspaceUser({ id: cashierUser.id, role: 'WAITER', name: 'Официант', phone: cashierUser.phone, cafeId: cafe.id, permissions: waiterPermissions }, 'terminal');
        await assert.rejects(till.handover({ code: '7007' }, waiter), { status: 403 });
        assert.equal(remote.get(byCode.payload.id).status, 'READY');
        await orders.cancelOrder(byCode.row.orderId, { id: ownerUser.id, role: 'OWNER', name: 'Владелец' }, 'Проверка');
        await atlasMoves(byCode, 'CANCELLED');
      });
    });
  } finally {
    await db.cafe.delete({ where: { id: cafe.id } }).catch(() => undefined);
    await db.$disconnect();
  }
});
