const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

function load(relative) {
  const filename = path.join(__dirname, '..', relative);
  const compiled = new Module(filename, module);
  compiled.filename = filename;
  compiled.paths = Module._nodeModulePaths(path.dirname(filename));
  compiled._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText, filename);
  return compiled.exports;
}

const { useOrderUpdates, waiterOrdersBadge } = load('src/store/orderUpdates.ts');
const store = () => useOrderUpdates.getState();

test('a change counts once per order, and a push and its realtime twin count once', () => {
  store().reset();
  store().setWatching(false);
  store().changed('order-a', 'n1');
  store().changed('order-a', 'n1');
  store().changed('order-a', 'n2');
  store().changed('order-b');
  store().changed(undefined, 'n3');
  const orders = [{ id: 'order-a', status: 'cooking' }, { id: 'order-b', status: 'cooking' }, { id: 'order-c', status: 'cooking' }];
  assert.deepEqual(store().unread['order-a'], ['n1', 'n2']);
  assert.equal(waiterOrdersBadge(orders, store().unread), 2);
});

test('orders that wait for the waiter count with the changed ones, each once; closed orders drop out', () => {
  store().reset();
  store().changed('order-a', 'n1');
  store().changed('closed', 'n2');
  const orders = [
    { id: 'order-a', status: 'ready' },
    { id: 'order-b', status: 'rejected' },
    { id: 'order-c', status: 'cooking', requiresWaiterDecision: true },
    { id: 'order-d', status: 'cooking' },
  ];
  assert.equal(waiterOrdersBadge(orders, store().unread), 3);
});

test('opening the orders tab sees everything, and changes while it is open are not counted', () => {
  store().reset();
  store().changed('order-a', 'n1');
  store().setWatching(true);
  assert.deepEqual(store().unread, {});
  store().changed('order-a', 'n2');
  assert.deepEqual(store().unread, {});
  store().setWatching(false);
  store().changed('order-a', 'n3');
  store().changed('order-b', 'n4');
  store().seen('order-a');
  assert.deepEqual(Object.keys(store().unread), ['order-b']);
});

test('a long swipe switches sections; short, slow-back or vertical drags do not', () => {
  const { swipeDirection, swipeTarget, swipeThreshold } = load('src/lib/swipe.ts');
  assert.equal(swipeThreshold(390), 97.5);
  assert.equal(swipeThreshold(200), 90);
  assert.equal(swipeThreshold(1200), 180);
  assert.equal(swipeDirection(120, 400, 390), 1);
  assert.equal(swipeDirection(-120, -400, 390), -1);
  assert.equal(swipeDirection(60, 2000, 390), 1, 'a quick flick counts from 60% of the distance');
  assert.equal(swipeDirection(40, 2000, 390), 0);
  assert.equal(swipeDirection(80, 200, 390), 0, 'too short');
  assert.equal(swipeDirection(120, -800, 390), 0, 'the finger came back before lifting');
  const halls = ['main', 'terrace', 'vip'];
  assert.equal(swipeTarget(halls, 'main', 1), 'terrace', 'left to right is the next one');
  assert.equal(swipeTarget(halls, 'terrace', -1), 'main', 'right to left is the previous one');
  assert.equal(swipeTarget(halls, 'vip', 1), null, 'no wrap-around');
  assert.equal(swipeTarget(halls, 'main', -1), null);
  assert.equal(swipeTarget(halls, 'gone', 1), null);
});
