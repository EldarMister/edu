const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(file, modules = {}) {
  const source = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(source, { module, exports: module.exports, require(name) {
    if (!(name in modules)) throw new Error(`Unexpected dependency: ${name}`);
    return modules[name];
  } });
  return module.exports;
}

const loadCart = () => load('src/store/cart.ts', {
  zustand: require('zustand'),
  '@/utils/format': { dishUnitPrice: Number, makeIdempotencyKey: () => 'line-key' },
  '@/utils/set': { calcSetPrice: Number },
});
const dish = { id: 'tea', name: 'Tea', price: '100', isAvailable: true, variants: [] };
const table = { id: 'table-a', number: 1 }, other = { id: 'table-b', number: 2 };
const plain = (value) => JSON.parse(JSON.stringify(value));

const { orderSourceConflict } = load('src/screens/waiter/orderRules.ts', { '@/lib/order-permissions': {}, '@/utils/format': {} });

test('the order source is picked before the first dish and stays with the table draft', () => {
  const store = loadCart().useCart;
  store.getState().selectTable(table);
  store.getState().setOrderSource('glovo');
  store.getState().add(dish);
  store.getState().setOrderSource('yandex');
  assert.equal(store.getState().orderSourceId, 'glovo');
  store.getState().selectTable(other);
  assert.equal(store.getState().orderSourceId, null);
  store.getState().selectTable(table);
  assert.equal(store.getState().orderSourceId, 'glovo');
  store.getState().clear();
  assert.equal(store.getState().orderSourceId, null);
});

test('a sent draft and a moved draft: the source goes with the dishes', () => {
  const store = loadCart().useCart;
  store.getState().selectTable(table);
  store.getState().setOrderSource('glovo');
  store.getState().add(dish);
  store.getState().moveDraftTo(other);
  assert.equal(store.getState().orderSourceId, 'glovo');
  const lines = store.getState().lines;
  assert.equal(store.getState().beginSubmission(other.id), true);
  store.getState().setOrderSource('yandex');
  assert.equal(store.getState().orderSourceId, 'glovo');
  assert.equal(store.getState().completeSubmission(other.id, lines, 'order-1'), true);
  assert.equal(store.getState().orderSourceId, null);
});

test('editing an order takes its source', () => {
  const store = loadCart().useCart;
  store.getState().startEditing(table, { id: 'o', orderNumber: '1', orderSourceId: 'glovo' }, [{ dish, quantity: 1 }]);
  assert.equal(store.getState().orderSourceId, 'glovo');
  store.getState().cancelEditing();
  store.getState().selectTable(table, 'o');
  assert.equal(store.getState().orderSourceId, null);
});

test('a draft of another source cannot join the open order', () => {
  assert.equal(orderSourceConflict({ orderSourceId: 'glovo' }, 1, null), true);
  assert.equal(orderSourceConflict({}, 1, null), false);
  assert.equal(orderSourceConflict({ orderSourceId: 'glovo' }, 0, null), false);
  assert.equal(orderSourceConflict(undefined, 1, 'glovo'), false);
});
