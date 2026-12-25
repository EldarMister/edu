require('ts-node/register/transpile-only');
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeWaiterOrderPermissions, validateWaiterOrderPermissions, waiterItemStage, aggregateOrderStatus, assertWaiterItemOperation, orderPermissionsFor } = require('../src/orders/order-policy.ts');
const { getDefaultPermissionsByRole } = require('../src/common/permissions.ts');

test('default waiter policy retains existing early-stage permissions and independently validates cancel/edit', () => {
  const policy = normalizeWaiterOrderPermissions(null);
  assert.deepEqual(policy.cooking, { cancel: true, edit: true });
  assert.deepEqual(policy.ready, { cancel: false, edit: false });
  policy.cooking.cancel = false;
  assert.deepEqual(validateWaiterOrderPermissions(policy).cooking, { cancel: false, edit: true });
  assert.throws(() => validateWaiterOrderPermissions({ cooking: { cancel: true } }));
  assert.throws(() => validateWaiterOrderPermissions({ ...policy, paid: { cancel: true, edit: true } }));
});

test('a power of the till lifts the stages only for what it allows, and never for a paid order', () => {
  const till = (...powers) => {
    const permissions = getDefaultPermissionsByRole('WAITER');
    for (const power of powers) permissions.actions[power] = true;
    return { role: 'WAITER', permissions };
  };
  const strict = normalizeWaiterOrderPermissions(null);
  strict.sent_to_kitchen = { cancel: false, edit: false };
  assert.deepEqual(orderPermissionsFor(till(), strict), strict);
  const cancels = orderPermissionsFor(till('tillCancel'), strict);
  assert.deepEqual(cancels.ready, { cancel: true, edit: false });
  assert.deepEqual(cancels.sent_to_kitchen, { cancel: true, edit: false });
  assert.doesNotThrow(() => assertWaiterItemOperation(cancels, 'served', { status: 'served' }, 'cancel'));
  assert.throws(() => assertWaiterItemOperation(cancels, 'served', { status: 'served' }, 'edit'), { status: 403 });
  assert.deepEqual(orderPermissionsFor(till('tillEdit'), strict).waiting_payment, { cancel: false, edit: true });
  assert.deepEqual(orderPermissionsFor({ role: 'ADMIN' }, strict), strict);
});

test('mixed orders use each line stage; collection/payment stages override only appropriate lines', () => {
  assert.equal(waiterItemStage('cooking', 'ready'), 'ready');
  assert.equal(waiterItemStage('cooking', 'new'), 'sent_to_kitchen');
  assert.equal(waiterItemStage('picked_up', 'ready'), 'picked_up');
  assert.equal(waiterItemStage('picked_up', 'cooking'), 'cooking');
  assert.equal(waiterItemStage('waiting_payment', 'served'), 'waiting_payment');
});

test('readiness is aggregated across active positions without losing partial or cancelled state', () => {
  const state = (...statuses) => aggregateOrderStatus(statuses.map(status => ({ status })));
  assert.equal(state('ready', 'cooking', 'new'), 'cooking');
  assert.equal(state('served', 'ready', 'cancelled'), 'ready');
  assert.equal(state('served', 'served'), 'served');
  assert.equal(state('cancelled', 'rejected'), 'cancelled');
  assert.equal(state('rejected'), 'rejected');
});
