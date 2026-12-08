require('ts-node/register/transpile-only');
const assert = require('node:assert/strict');
const test = require('node:test');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { Reflector } = require('@nestjs/core');
const { AdminOrdersController } = require('../src/admin/admin-orders.controller.ts');
const { AdminOrdersService } = require('../src/admin/admin-orders.service.ts');
const { PermissionsGuard } = require('../src/common/guards/permissions.guard.ts');
const { RolesGuard } = require('../src/common/guards/roles.guard.ts');
const { HISTORY_ITEM_CHANGE } = require('../src/orders/order-history-events.ts');

const url = process.env.ORDER_FEATURE_TEST_DATABASE_URL;
if (url && (!['localhost', '127.0.0.1'].includes(new URL(url).hostname) || !new URL(url).pathname.includes('test'))) {
  throw new Error('Only a dedicated local test database is allowed');
}

test('order history requires orders access and a back-office role', () => {
  const reflector = new Reflector();
  const roles = new RolesGuard(reflector);
  const permissions = new PermissionsGuard(reflector);
  const context = (user) => ({
    getClass: () => AdminOrdersController,
    getHandler: () => AdminOrdersController.prototype.history,
    switchToHttp: () => ({ getRequest: () => ({ method: 'GET', user }) }),
  });
  const admin = { role: 'ADMIN', permissions: { sections: { orders: true, warehouse: false, journal: false }, readOnlySections: ['orders'] } };
  assert.equal(roles.canActivate(context(admin)), true);
  assert.equal(permissions.canActivate(context(admin)), true);
  assert.throws(() => roles.canActivate(context({ ...admin, role: 'WAITER' })), { status: 403 });
  assert.throws(() => permissions.canActivate(context({ ...admin, permissions: { sections: { orders: false, journal: true } } })), { status: 403 });
});

test('PostgreSQL: history merges order records without duplicate or foreign events', { skip: !url }, async () => {
  const db = new PrismaClient({ datasourceUrl: url });
  const cafes = [];
  const at = (minute) => new Date(Date.UTC(2026, 11, 8, 8, minute));
  try {
    for (const label of ['Order history QA', 'Foreign history QA']) {
      cafes.push(await db.cafe.create({ data: { name: `${label} ${randomUUID()}` } }));
    }
    const [{ id: cafeId }, { id: foreignCafeId }] = cafes;
    const actor = await db.user.create({ data: { cafeId, name: 'Test cashier', role: 'ADMIN', phone: randomUUID(), passwordHash: 'fixture' } });
    const hall = await db.hall.create({ data: { cafeId, name: 'Test hall' } });
    const table = await db.table.create({ data: { cafeId, hallId: hall.id, number: 1 } });
    const order = await db.order.create({ data: { cafeId, tableId: table.id, orderNumber: '1', status: 'paid', createdAt: at(0), closedAt: at(11) } });
    const scope = { cafeId, orderId: order.id };
    const item = await db.orderItem.create({ data: { ...scope, dishNameSnapshot: 'Чай', priceSnapshot: 100, finalPrice: 100, quantity: 1 } });
    await db.orderAction.createMany({ data: [
      { ...scope, type: 'add_items', idempotencyKey: randomUUID(), createdAt: at(2), details: { name: 'technical duplicate' } },
      { ...scope, type: HISTORY_ITEM_CHANGE, idempotencyKey: randomUUID(), userId: actor.id, createdAt: at(2),
        details: { action: 'added', name: 'Чай', quantity: 2, actorName: 'Waiter snapshot', itemId: item.id } },
      { ...scope, type: HISTORY_ITEM_CHANGE, idempotencyKey: randomUUID(), userId: actor.id, createdAt: at(7),
        details: { action: 'quantity_changed', name: 'Чай', previousQuantity: 2, quantity: 1, itemId: item.id } },
    ] });
    const kitchen = { ...scope, orderItemId: item.id, createdById: actor.id };
    await db.kitchenEvent.createMany({ data: [
      { ...kitchen, type: 'change', createdAt: at(4), comment: 'sensitive legacy comment' },
      { ...kitchen, type: 'change', createdAt: at(4) },
      { ...kitchen, type: 'change', createdAt: at(7) },
      { ...kitchen, type: 'cancel', createdAt: at(7), reason: 'sensitive reason' },
      { ...kitchen, type: 'ready_item', createdAt: at(9) },
    ] });
    await db.payment.create({ data: { ...scope, paidAt: at(10), amount: 100, method: 'cash', cashierId: actor.id } });
    await db.orderRefund.create({ data: { ...scope, status: 'approved', reason: 'sensitive refund reason', amount: 10,
      quoteVersion: 'fixture', items: [], paymentParts: [], taxReversals: [], requestedById: actor.id, requestedByName: actor.name,
      decidedById: actor.id, decidedByName: actor.name, createdAt: at(12), decidedAt: at(13) } });
    await db.auditLog.createMany({ data: [
      { ...scope, createdAt: at(1), actionType: 'ORDER_CREATED', entityType: 'ORDER', userName: 'Opener snapshot' },
      { ...scope, createdAt: at(3), actionType: 'ORDER_ITEM_ADDED', entityType: 'ORDER', metadata: { orderHistoryRecorded: true } },
      { ...scope, createdAt: at(8), actionType: 'TABLE_MOVED', entityType: 'ORDER', description: 'private note' },
      { ...scope, createdAt: at(11), actionType: 'ORDER_PAID', entityType: 'ORDER', userName: 'Cashier snapshot' },
      { ...scope, cafeId: foreignCafeId, createdAt: at(14), actionType: 'TABLE_TRANSFERRED', entityType: 'ORDER' },
    ] });

    const service = new AdminOrdersService(db);
    const { events } = await service.history(order.id, { cafeId });
    assert.deepEqual(events.map(({ action }) => action), [
      'Провели возврат', 'Закрыли заказ', 'Приняли оплату', 'Отметили готовность блюда',
      'Перенесли заказ на другой стол', 'Изменили количество товаров', 'Изменили заказ', 'Добавили товар', 'Открыли заказ',
    ]);
    assert.deepEqual(events.filter(({ detail }) => detail?.startsWith('Чай')).map(({ detail }) => detail), ['Чай', 'Чай · 2 → 1', 'Чай × 2']);
    assert.equal(events.at(-1).at, at(0).toISOString());
    assert.equal(events.at(-1).actor, 'Opener snapshot');
    assert.equal(events[1].actor, 'Cashier snapshot');
    assert.doesNotMatch(JSON.stringify(events), /sensitive|private note|technical duplicate/);
    await assert.rejects(service.history(order.id, { cafeId: foreignCafeId }), { status: 404 });
    await assert.rejects(service.history(order.id, { cafeId: null }), { status: 404 });
  } finally {
    for (const { id: cafeId } of cafes) {
      await db.auditLog.deleteMany({ where: { cafeId } });
      await db.order.deleteMany({ where: { cafeId } });
      await db.table.deleteMany({ where: { cafeId } });
      await db.hall.deleteMany({ where: { cafeId } });
      await db.user.deleteMany({ where: { cafeId } });
      await db.cafe.delete({ where: { id: cafeId } });
    }
    await db.$disconnect();
  }
});
