require('ts-node/register/transpile-only');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Prisma } = require('@prisma/client');
const {
  assertWaiterCanReprint, assertWaiterRefundDay, isWaiterRefundDay, sortWaiterRequests, waiterReprintableOrderIds,
  waiterRequestFromCancellation, waiterRequestFromPrint, waiterRequestFromRefund, WAITER_REPRINT_LIMIT,
} = require('../src/orders/waiter-requests.ts');

test('a refund is asked only for an order closed today in Bishkek', () => {
  const now = new Date('2026-12-06T10:00:00Z'); // 16:00 in Bishkek
  assert.equal(isWaiterRefundDay({ closedAt: new Date('2026-12-05T18:30:00Z'), createdAt: new Date('2026-12-05T17:00:00Z') }, now), true);
  assert.equal(isWaiterRefundDay({ closedAt: new Date('2026-12-05T17:59:00Z'), createdAt: new Date('2026-12-05T17:00:00Z') }, now), false);
  assert.equal(isWaiterRefundDay({ closedAt: null, createdAt: new Date('2026-12-06T01:00:00Z') }, now), true);
  assert.throws(() => assertWaiterRefundDay({ closedAt: new Date('2026-12-04T10:00:00Z'), createdAt: new Date('2026-12-04T09:00:00Z') }, now),
    /только по заказам за сегодня/);
});

test('the receipt is printed again only for the waiter\'s five latest paid orders', async () => {
  let query;
  const db = { order: { findMany: async (args) => { query = args; return [{ id: 'a' }, { id: 'b' }]; } } };
  assert.deepEqual(await waiterReprintableOrderIds(db, 'waiter'), ['a', 'b']);
  assert.deepEqual(query.where, { waiterId: 'waiter', status: 'paid' });
  assert.equal(query.take, WAITER_REPRINT_LIMIT);
  assert.equal(WAITER_REPRINT_LIMIT, 5);
  await assertWaiterCanReprint(db, 'waiter', 'b');
  await assert.rejects(assertWaiterCanReprint(db, 'waiter', 'old'), /5 последних заказов/);
});

test('the requests of the profile keep their kind, the pending ones first', () => {
  const order = { orderNumber: '12', source: 'pos', table: { number: 4 } };
  const print = waiterRequestFromPrint({
    id: 'p', orderId: 'o1', orderNumber: '11', tableNumber: 3, amount: new Prisma.Decimal('500'), type: 'receipt', status: 'printed',
    createdAt: new Date('2026-12-06T08:00:00Z'), decidedAt: new Date('2026-12-06T08:01:00Z'), order: { source: 'pos' },
  });
  const refund = waiterRequestFromRefund({
    id: 'r', orderId: 'o2', amount: new Prisma.Decimal('120.5'), status: 'pending', reason: 'Гость передумал', quantity: 1,
    items: [{ name: 'Чай' }], createdAt: new Date('2026-12-06T07:00:00Z'), decidedAt: null, order,
  });
  const cancellation = waiterRequestFromCancellation({
    id: 'c', orderId: 'o2', itemName: 'Плов', quantity: 2, reason: 'Долго', status: 'rejected',
    createdAt: new Date('2026-12-06T09:00:00Z'), decidedAt: null, order,
  });
  assert.equal(print.kind, 'receipt');
  assert.equal(refund.itemName, 'Чай');
  assert.equal(refund.amount, '120.5');
  assert.equal(cancellation.tableNumber, 4);
  assert.deepEqual(sortWaiterRequests([print, refund, cancellation]).map(({ id }) => id), ['refund:r', 'cancellation:c', 'print:p']);
});
