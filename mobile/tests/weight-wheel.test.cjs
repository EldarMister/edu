const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const mod = { exports: {} };
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/screens/waiter/weightWheel.ts', 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
}).outputText, { module: mod, exports: mod.exports });
const {
  DEFAULT_WEIGHT, MAX_WEIGHT, WHEEL_ROW, WEIGHT_STEPS, clampWeight, wheelRow, wheelRowOpacity, typedAmount, weightWithLarge, weightWithSmall,
} = mod.exports;

test('the picker opens at 500 and holds a weight from 0 to 99 990 in steps of 10', () => {
  assert.equal(DEFAULT_WEIGHT, 500);
  assert.equal(MAX_WEIGHT, 99_990);
  assert.equal(clampWeight(-50), 0);
  assert.equal(clampWeight(504), 500);
  assert.equal(clampWeight(505), 510);
  assert.equal(clampWeight(1_000_000), 99_990);
  assert.deepEqual([...WEIGHT_STEPS], [-100, -50, 50, 100, 200]);
});

test('the step buttons carry between the wheels and stop at the ends', () => {
  assert.equal(clampWeight(950 + 100), 1050);
  assert.equal(clampWeight(1000 - 50), 950);
  assert.equal(clampWeight(30 - 100), 0);
  assert.equal(clampWeight(99_900 + 200), 99_990);
});

test('the row in the middle follows the scroll and never leaves the wheel', () => {
  assert.equal(WHEEL_ROW, 44);
  assert.equal(wheelRow(0, 100), 0);
  assert.equal(wheelRow(21, 100), 0);
  assert.equal(wheelRow(23, 100), 1);
  assert.equal(wheelRow(50 * 44, 100), 50);
  assert.equal(wheelRow(-80, 100), 0);
  assert.equal(wheelRow(1e6, 100), 99);
});

test('rows fade away from the middle as under the PWA mask', () => {
  assert.equal(wheelRowOpacity(0), 1);
  assert.ok(wheelRowOpacity(1) < 1 && wheelRowOpacity(1) > wheelRowOpacity(2));
  assert.ok(wheelRowOpacity(2) > wheelRowOpacity(3));
  assert.equal(wheelRowOpacity(3), 0.18);
});

test('a typed number counts only when it is an amount', () => {
  assert.equal(typedAmount('750'), 750);
  assert.equal(typedAmount('2,5'), 2.5);
  assert.equal(typedAmount('0'), 0);
  for (const text of ['', '  ', '.', '1.2.3', '-5']) assert.equal(typedAmount(text), null, JSON.stringify(text));
});

test('kilograms typed into the left wheel keep the grams of the right one', () => {
  assert.equal(weightWithLarge(500, 3), 3500);
  assert.equal(weightWithLarge(12_340, 0), 340);
  assert.equal(weightWithLarge(500, 150), 99_500);
  assert.equal(weightWithLarge(990, 99), 99_990);
});

test('grams typed into the right wheel keep the kilograms; a thousand or more is the whole weight', () => {
  assert.equal(weightWithSmall(2500, 750), 2750);
  assert.equal(weightWithSmall(2500, 0), 2000);
  assert.equal(weightWithSmall(2500, 999), 3000);
  assert.equal(weightWithSmall(2500, 1250), 1250);
  assert.equal(weightWithSmall(500, 123_456), 99_990);
  // The typed number is counted from the weight the typing began at, so correcting it does not pile up.
  assert.equal(weightWithSmall(500, 125), 130);
});
