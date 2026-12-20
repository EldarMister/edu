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

/** The list the menu shows: the store's guests with the sent items of the order and the dishes picked. */
function shown(cart, sent = []) {
  const s = cart.useCart.getState();
  return cart.tableGuestNumbers(sent, s.lines, s.guests);
}

test('a new guest keeps the guests shown: «Гость 1» stays when «Гость 2» is added', () => {
  const cart = loadCart();
  assert.deepEqual(plain(cart.withNewGuest([1])), { guest: 2, guests: [1, 2] });
  assert.deepEqual(plain(cart.withNewGuest([1, 2, 5], [3])), { guest: 6, guests: [1, 2, 3, 5, 6] });
  const store = cart.useCart;
  store.getState().setGuestMode(true);
  store.getState().selectTable(table);
  assert.deepEqual(plain(shown(cart)), [1]);
  store.getState().addGuest(shown(cart));
  assert.deepEqual(plain(shown(cart)), [1, 2]);
  store.getState().addGuest(shown(cart));
  assert.deepEqual(plain(shown(cart)), [1, 2, 3]);
  assert.equal(store.getState().guest, 3);
});

test('empty guests stay after the order is sent and come back with the same order, not with the next one', () => {
  const cart = loadCart();
  const store = cart.useCart;
  store.getState().setGuestMode(true);
  store.getState().selectTable(table);
  store.getState().addGuest(shown(cart));
  store.getState().addGuest(shown(cart));
  store.getState().add(dish);
  assert.equal(store.getState().lines[0].guestNumber, 3);
  const lines = store.getState().lines;
  assert.equal(store.getState().beginSubmission(table.id), true);
  assert.equal(store.getState().completeSubmission(table.id, lines, 'order-1'), true);
  // Only guest 3 has a sent dish; guests 1 and 2 were empty and still stay.
  assert.deepEqual(plain(shown(cart, [{ guestNumber: 3 }])), [1, 2, 3]);
  store.getState().selectTable(other);
  store.getState().selectTable(table, 'order-1');
  assert.deepEqual(plain(shown(cart, [{ guestNumber: 3 }])), [1, 2, 3]);
  // The order is closed: the table starts again from «Гость 1».
  store.getState().selectTable(other);
  store.getState().selectTable(table, null);
  assert.deepEqual(plain(shown(cart)), [1]);
});

test('a guest goes with their picked dishes; one with dishes sent or the only guest cannot go', () => {
  const cart = loadCart();
  const store = cart.useCart;
  store.getState().setGuestMode(true);
  store.getState().selectTable(table);
  store.getState().addGuest(shown(cart));
  store.getState().add(dish);
  store.getState().removeGuest(2);
  assert.deepEqual(plain(shown(cart)), [1]);
  assert.equal(store.getState().lines.length, 0);
  assert.equal(cart.guestRemovable([1], new Set(), 1), false);
  assert.equal(cart.guestRemovable([1, 2], new Set([1]), 1), false);
  assert.equal(cart.guestRemovable([1, 2], new Set([1]), 2), true);
  assert.equal(cart.guestRemovable([1, 2], new Set(), 4), false);
  // The first guest can go too.
  store.getState().addGuest(shown(cart));
  store.getState().removeGuest(1);
  assert.deepEqual(plain(shown(cart)), [2]);
});

test('«Очистить» takes the dishes and keeps the guests', () => {
  const cart = loadCart();
  const store = cart.useCart;
  store.getState().setGuestMode(true);
  store.getState().selectTable(table);
  store.getState().addGuest(shown(cart));
  store.getState().add(dish);
  store.getState().clear();
  assert.equal(store.getState().lines.length, 0);
  assert.deepEqual(plain(shown(cart)), [1, 2]);
  store.getState().selectTable(other);
  store.getState().selectTable(table);
  assert.deepEqual(plain(shown(cart)), [1, 2]);
});

test('a closed order lets go of an empty table, never of a draft or an edit', () => {
  const cart = loadCart();
  const store = cart.useCart;
  store.getState().selectTable(table, 'order-1');
  assert.equal(store.getState().leaveClosedOrder('order-2'), false);
  assert.equal(store.getState().tableId, table.id);
  assert.equal(store.getState().leaveClosedOrder('order-1'), true);
  assert.equal(store.getState().tableId, null);
  store.getState().selectTable(table, 'order-1');
  store.getState().add(dish);
  assert.equal(store.getState().leaveClosedOrder('order-1'), false);
  assert.equal(store.getState().tableId, table.id);
  store.getState().startEditing(table, { id: 'order-1', orderNumber: '7' }, []);
  assert.equal(store.getState().leaveClosedOrder('order-1'), false);
});

test('keptTableGuests keeps the guests of the same order only', () => {
  const cart = loadCart();
  const saved = { guests: [1, 2], guest: 2, guestsOrderId: 'order-1' };
  assert.deepEqual(plain(cart.keptTableGuests(saved, 'order-1')), { guest: 2, guests: [1, 2] });
  assert.deepEqual(plain(cart.keptTableGuests(saved, null)), { guest: null, guests: [] });
  assert.deepEqual(plain(cart.keptTableGuests(undefined, null)), { guest: null, guests: [] });
});
