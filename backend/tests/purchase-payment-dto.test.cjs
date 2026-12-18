require('ts-node/register/transpile-only');
require('reflect-metadata');
const assert = require('node:assert/strict');
const test = require('node:test');
const { plainToInstance } = require('class-transformer');
const { validateSync } = require('class-validator');
const { PurchasePaymentsDto } = require('../src/warehouse/purchase-settlement.dto.ts');

const errors = (accountId) => validateSync(plainToInstance(PurchasePaymentsDto, {
  requestKey: 'supply-payment-1', payments: [{ accountId, amount: 200 }],
}));

test('a supply is paid from the default «Касса» and «Расчётный счёт», whose ids are not UUIDs', () => {
  assert.deepEqual(errors('finance:cash:cafe-1'), []);
  assert.deepEqual(errors('finance:noncash:cafe-1'), []);
  assert.deepEqual(errors('6f1c2b8e-3d4a-4f5b-9c6d-7e8f9a0b1c2d'), []);
});

test('an empty or overlong account is still refused', () => {
  assert.equal(errors('').length, 1);
  assert.equal(errors('x'.repeat(121)).length, 1);
});
