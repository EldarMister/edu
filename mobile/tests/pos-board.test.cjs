const test = require('node:test');
const assert = require('node:assert/strict');
const { loadPosModel, order, table } = require('./helpers/pos-model.cjs');

const pos = loadPosModel();
const same = (actual, expected) => assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected);
const all = { section: 'all', waiterId: null, attentionOnly: false, query: '', sort: 'time' };
const ids = (orders, filter = {}) => pos.boardOrders(orders, { ...all, ...filter }).map(({ id }) => id).join(',');

const anna = { id: 'anna', name: 'Анна' };
const boris = { id: 'boris', name: 'Борис' };
const orders = [
  order({ id: 'late', createdAt: '2026-12-22T12:00:00Z', table: table(7), waiter: boris }),
  order({ id: 'ready', createdAt: '2026-12-22T10:00:00Z', table: table(2), waiter: anna, status: 'ready' }),
  order({ id: 'early', createdAt: '2026-12-22T09:00:00Z', table: table(5, 'Терраса'), waiter: anna }),
  order({ id: 'home', createdAt: '2026-12-22T11:00:00Z', table: table(0), waiter: anna, source: 'delivery', orderNumber: 'A0042' }),
  order({ id: 'guest', createdAt: '2026-12-22T08:00:00Z', table: table(3), source: 'qr', waiter: null }),
];

test('the board sorts by time with the orders that wait for the waiter first, or by tables and waiters', () => {
  assert.equal(ids(orders), 'ready,late,home,early,guest');
  assert.equal(ids(orders, { sort: 'table' }), 'home,ready,guest,early,late');
  assert.equal(ids(orders, { sort: 'waiter' }), 'guest,home,ready,early,late');
  assert.equal([0, 1, 2].reduce((sort) => pos.nextSort(sort), 'time'), 'time');
});

test('sections, the waiter and the bell narrow the board down', () => {
  assert.equal(ids(orders, { section: 'delivery' }), 'home');
  assert.equal(ids(orders, { section: 'pickup' }), '');
  assert.equal(ids(orders, { waiterId: 'boris' }), 'late');
  // The bell counts what waits for the waiter; touching it also shows a guest's QR order nobody took yet.
  assert.equal(ids(orders, { attentionOnly: true }), 'ready,guest');
  assert.equal(pos.attentionCount(orders), 1);
  same(pos.sectionCounts(orders), { all: 5, dine_in: 4, delivery: 1, pickup: 0 });
});

test('the search reads the table, the order number without its zeros and the waiter', () => {
  assert.equal(ids(orders, { query: 'терр' }), 'early');
  assert.equal(ids(orders, { query: 'a42' }), 'home');
  assert.equal(ids(orders, { query: 'борис' }), 'late');
  assert.equal(ids(orders, { query: 'нет такого' }), '');
});

test('the waiters step round a ring with «Все официанты»', () => {
  const waiters = pos.boardWaiters(orders);
  same(waiters, [anna, boris]);
  assert.equal(pos.stepWaiter(waiters, null, 1), 'anna');
  assert.equal(pos.stepWaiter(waiters, 'boris', 1), null);
  assert.equal(pos.stepWaiter(waiters, null, -1), 'boris');
  // The waiter whose last order was closed is no longer in the list: the stepper starts over.
  assert.equal(pos.stepWaiter(waiters, 'gone', 1), 'anna');
});

test('the last closed order stays while nothing narrows the board to something else', () => {
  const closed = order({ id: 'closed', status: 'paid', waiter: anna });
  assert.equal(pos.showsLastClosed(closed, all), true);
  assert.equal(pos.showsLastClosed(null, all), false);
  assert.equal(pos.showsLastClosed(closed, { ...all, query: '1' }), false);
  assert.equal(pos.showsLastClosed(closed, { ...all, attentionOnly: true }), false);
  assert.equal(pos.showsLastClosed(closed, { ...all, section: 'delivery' }), false);
  assert.equal(pos.showsLastClosed(closed, { ...all, waiterId: 'boris' }), false);
  assert.equal(pos.orderTone(closed, true), 'dim');
});

test('the green tiles follow the section', () => {
  same(pos.newTiles('orders', 'all', '', true), ['new', 'quick']);
  same(pos.newTiles('orders', 'dine_in', '', true), ['new']);
  same(pos.newTiles('orders', 'delivery', '', true), ['quick']);
  same(pos.newTiles('orders', 'all', '', false), ['new']);
  same(pos.newTiles('orders', 'all', 'стол', true), []);
  same(pos.newTiles('tables', 'all', '', true), []);
});

test('the tiles take the colour of the status', () => {
  assert.equal(pos.orderTone(orders[1]), 'blue');
  assert.equal(pos.orderTone(orders[4]), 'green');
  assert.equal(pos.orderTone(order({ status: 'waiting_payment', waiter: anna })), 'pink');
  assert.equal(pos.orderTone(order({ status: 'cooking', waiter: anna, requiresWaiterDecision: true })), 'red');
  assert.equal(pos.placeNumber(orders[3]), 'A42');
  assert.equal(pos.orderOwner(orders[4], (text) => text), 'QR-заказ');
  assert.equal(pos.orderOwner(order({ source: 'delivery', waiter: null, orderSourceNameSnapshot: 'Atlas' }), (text) => text), 'Atlas');
});

test('a waiter sees a table of another waiter only as taken; the cashier sees everything', () => {
  const taken = { ...table(7), status: 'waiting_payment', occupiedBy: boris };
  const byTable = pos.ordersByTable([order({ id: 'new', table: taken }), order({ id: 'old', table: taken }), order({ id: 'home', table: table(0), source: 'delivery' })]);
  assert.equal(byTable.get(taken.id).id, 'new');
  assert.equal(byTable.has(table(0).id), false);
  const foreign = pos.tableTile(taken, byTable, 'anna');
  same([foreign.status, foreign.tone, foreign.foreign, foreign.order ?? null], ['occupied', 'red', true, null]);
  const own = pos.tableTile(taken, byTable, null);
  same([own.status, own.tone, own.order.id], ['waiting_payment', 'pink', 'new']);
  assert.equal(pos.tableTile(table(9), byTable, 'anna').tone, undefined);
  const hall = { tables: [table(1), table(12), table(5, 'Терраса')] };
  same(pos.boardTables(hall, ' 1 ').map(({ number }) => number), [1, 12]);
  same(pos.boardTables(hall, 'терр').map(({ number }) => number), [5]);
  same(pos.boardTables(undefined, ''), []);
});

test('the grid turns pages with arrows and loses no tile', () => {
  same(pos.gridPages(6, 6, true), [[0, 6]]);
  for (const paired of [true, false]) for (const [count, capacity] of [[7, 6], [40, 15], [16, 15], [3, 1]]) {
    const pages = pos.gridPages(count, capacity, paired);
    assert.equal(pages[0][0], 0);
    assert.equal(pages.at(-1)[1], count);
    pages.forEach(([start], index) => { if (index) assert.equal(start, pages[index - 1][1]); });
    if (capacity > 2) for (const [index, [start, end]] of pages.entries()) {
      const arrows = paired ? 2 : Number(index > 0) + Number(index < pages.length - 1);
      assert.ok(end - start + arrows <= capacity, `${count}/${capacity}: page ${index}`);
    }
  }
});

test('the tables of a small hall grow to fill the screen, a large one keeps the smallest tile', () => {
  const area = { width: 1000, height: 600, columns: 5, minRow: 104, gap: 10, fit: true };
  const one = pos.gridShape({ ...area, count: 1 });
  same([one.columns, one.rows, one.scale.toFixed(2)], [3, 2, '2.09']);
  assert.equal(pos.gridShape({ ...area, count: 200 }).columns, 5);
  assert.equal(pos.gridShape({ ...area, count: 200 }).scale, 1);
  assert.equal(pos.gridShape({ ...area, count: 0, height: 0 }).rows, 1);
});
