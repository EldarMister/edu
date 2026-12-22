const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../src/screens/admin/qr/rowOrder.ts'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const order = {};
vm.runInNewContext(compiled, { exports: order, Map, Math });
const plain = (value) => JSON.parse(JSON.stringify(value));

const even = [{ top: 0, height: 50 }, { top: 50, height: 50 }, { top: 100, height: 50 }];
const tall = [{ top: 0, height: 50 }, { top: 50, height: 300 }, { top: 350, height: 50 }];

test('a row takes the neighbour\'s place once its edge passes the neighbour\'s middle', () => {
  assert.deepEqual(plain(order.dragPlace(even, 0, 20)), { dy: 20, target: 0 });
  assert.deepEqual(plain(order.dragPlace(even, 0, 30)), { dy: 30, target: 1 });
  assert.deepEqual(plain(order.dragPlace(even, 2, -80)), { dy: -80, target: 0 });
});

test('the dragged row does not leave its list, and a tall one still reaches both ends', () => {
  assert.deepEqual(plain(order.dragPlace(even, 0, 900)), { dy: 100, target: 2 });
  assert.deepEqual(plain(order.dragPlace(even, 1, -900)), { dy: -50, target: 0 });
  assert.equal(order.dragPlace(tall, 1, 50).target, 2);
  assert.equal(order.dragPlace(tall, 1, -50).target, 0);
});

test('neighbours make room by the height of the dragged row', () => {
  assert.deepEqual([0, 1, 2].map((position) => order.neighbourShift(tall, 1, 2, position)), [0, 0, -300]);
  assert.deepEqual([0, 1, 2].map((position) => order.neighbourShift(even, 2, 0, position)), [50, 50, 0]);
});

test('the released row lands where it will stand in the new order', () => {
  assert.equal(order.settledShift(tall, 0, 1), 300);
  assert.equal(order.settledShift(tall, 2, 0), -350);
  assert.equal(order.settledShift(even, 1, 1), 0);
});

test('the saved order moves one id and keeps rows it does not name at the end', () => {
  assert.deepEqual(plain(order.reordered(['a', 'b', 'c'], 0, 2)), ['b', 'c', 'a']);
  const list = [{ id: 'a' }, { id: 'b' }, { id: 'new' }];
  assert.deepEqual(plain(order.inOrder(list, ['b', 'a'])).map((row) => row.id), ['b', 'a', 'new']);
  assert.deepEqual(plain(order.inOrder(list, null)), list);
});
