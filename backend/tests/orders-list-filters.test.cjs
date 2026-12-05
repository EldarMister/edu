require('ts-node/register/transpile-only');
const assert = require('node:assert/strict');
const test = require('node:test');
const { AdminOrdersService } = require('../src/admin/admin-orders.service.ts');

const ACTIVE = ['sent_to_kitchen', 'accepted_by_kitchen', 'cooking', 'ready', 'picked_up', 'served', 'waiting_payment', 'partially_rejected'];
const tender = (method) => ({ OR: [
  { payments: { some: { method, status: { in: ['paid', 'refunded'] } } } },
  { paymentMethod: method, payments: { none: {} } },
] });

async function listWhere(query) {
  let where;
  const orders = new AdminOrdersService({ order: { findMany: async (args) => { where = args.where; return []; }, count: async () => 0 } });
  await orders.list(query);
  return where;
}

test('one value per filter keeps the filter it always was', async () => {
  assert.deepEqual(await listWhere({ tab: 'paid' }), { status: 'paid' });
  assert.deepEqual(await listWhere({ tab: 'active' }), { status: { in: ACTIVE } });
  assert.deepEqual(await listWhere({ orderType: 'dine_in' }), { source: { in: ['pos', 'qr'] } });
  assert.deepEqual(await listWhere({ orderType: 'delivery' }), { source: 'delivery' });
  assert.deepEqual(await listWhere({ paymentMethod: 'cash' }), { AND: [tender('cash')] });
  assert.deepEqual(await listWhere({ paymentMethod: 'mixed' }), { AND: [{ paymentMethod: 'mixed' }] });
  assert.deepEqual(await listWhere({ waiterId: 'alice' }), { waiterId: 'alice' });
  assert.deepEqual(await listWhere({ tab: 'all' }), {});
});

test('several values match a check that fits any of them', async () => {
  assert.deepEqual(await listWhere({ tab: 'paid,cancelled' }), { status: { in: ['paid', 'cancelled', 'rejected'] } });
  assert.deepEqual(await listWhere({ orderType: 'dine_in,pickup' }), { source: { in: ['pos', 'qr', 'pickup'] } });
  assert.deepEqual(await listWhere({ paymentMethod: 'qr,mixed' }), { AND: [{ OR: [tender('qr'), { paymentMethod: 'mixed' }] }] });
  assert.deepEqual(await listWhere({ waiterId: 'alice,bob' }), { waiterId: { in: ['alice', 'bob'] } });
  assert.deepEqual(await listWhere({ tab: 'paid,unknown', paymentMethod: 'cash,bitcoin' }), { status: 'paid', AND: [tender('cash')] },
    'unknown values are ignored');
});

test('the tender total adds up the chosen tenders and is left out once a mixed check is chosen', async () => {
  const calls = [];
  const db = {
    order: { count: async () => 0, aggregate: async (args) => { calls.push(['order', args.where]); return { _sum: { finalAmount: 0, refundedAmount: 0 } }; } },
    payment: { aggregate: async (args) => { calls.push(['payment', args.where]); return { _sum: { amount: 0, refundedAmount: 0 } }; } },
  };
  const orders = new AdminOrdersService(db);
  const summary = await orders.summary({ paymentMethod: 'cash,qr' });
  assert.equal(summary.tenderRevenue, 0);
  const payment = calls.find(([kind]) => kind === 'payment')[1];
  assert.deepEqual(payment.method, { in: ['cash', 'qr'] });
  const legacy = calls.filter(([kind]) => kind === 'order').map(([, where]) => where).find((where) => where.payments);
  assert.deepEqual([legacy.paymentMethod, legacy.payments], [{ in: ['cash', 'qr'] }, { none: {} }]);

  calls.length = 0;
  assert.equal((await orders.summary({ paymentMethod: 'cash,mixed' })).tenderRevenue, null);
  assert.equal(calls.some(([kind]) => kind === 'payment'), false);
});
