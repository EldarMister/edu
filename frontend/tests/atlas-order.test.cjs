const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');

const code = ts.transpileModule(readFileSync(resolve(__dirname, '../src/lib/atlas-order.ts'), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const api = {};
new Function('exports', code)(api);

test('a ready order paid to the courier always has one working way to be closed', () => {
  const order = { externalOrderId: 'atlas:1', source: 'delivery', externalPayment: 'courier', status: 'ready' };
  assert.notEqual(api.awaitsAtlasCourier(order), api.courierMayPay(order));
  assert.equal(api.courierMayPay({ ...order, status: 'picked_up' }), true);
  assert.equal(api.courierMayPay({ ...order, externalPayment: 'online' }), false);
});
