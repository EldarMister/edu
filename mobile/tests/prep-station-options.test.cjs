const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../src/services/api/prepStations.ts'), 'utf8');
const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const moduleValue = { exports: {} };
const modules = { '@tanstack/react-query': {}, '@/lib/api': { api: {} } };
vm.runInNewContext(output, { module: moduleValue, exports: moduleValue.exports, require: name => modules[name] });
const plain = value => JSON.parse(JSON.stringify(value));
const prepStationOptions = (...args) => plain(moduleValue.exports.prepStationOptions(...args));

const stations = [
  { id: 'kitchen', name: 'Кухня', isActive: true, isBuiltIn: true },
  { id: 'grill', name: 'Гриль', isActive: false, isBuiltIn: false },
];

test('station options mirror PWA routingOptions: archived and unavailable selections stay visible', () => {
  assert.deepEqual(prepStationOptions(stations).map(({ value }) => value), ['kitchen', 'none']);
  const archived = prepStationOptions(stations, 'grill');
  assert.deepEqual(archived.map(({ label }) => label), ['Кухня', 'Гриль (архив)', 'Без отправки']);
  const missing = prepStationOptions(stations, 'removed');
  assert.deepEqual(missing.map(({ value, label }) => [value, label]),
    [['kitchen', 'Кухня'], ['removed', 'Недоступная станция'], ['none', 'Без отправки']]);
  assert.deepEqual(prepStationOptions(stations, 'none').map(({ value }) => value), ['kitchen', 'none']);
});

const { ticketDishes, hasTickets } = moduleValue.exports;
const modes = [
  { id: 'kitchen', name: 'Кухня', isActive: true, isBuiltIn: true, orderMode: 'screen' },
  { id: 'grill', name: 'Гриль', isActive: true, isBuiltIn: false, orderMode: 'tickets' },
  { id: 'bar', name: 'Бар', isActive: true, isBuiltIn: true, orderMode: 'both' },
];
const order = (items, patch) => ({ status: 'cooking', source: 'waiter', items: items.map(([prepStation, status = 'cooking']) => ({ prepStation, status })), ...patch });

test('dishes of a station with tickets only are served without waiting for the kitchen', () => {
  const dishes = (...args) => plain(ticketDishes(...args));
  assert.deepEqual(dishes(order([['grill'], ['kitchen']]), modes), { any: true, servable: true });
  assert.deepEqual(dishes(order([['kitchen'], ['bar']]), modes), { any: false, servable: false });
  // Taken away or delivered: everything goes out together, so the tablet's dishes are waited for.
  assert.deepEqual(dishes(order([['grill'], ['kitchen']], { source: 'pickup' }), modes), { any: true, servable: false });
  assert.deepEqual(dishes(order([['grill'], ['kitchen', 'ready']], { source: 'delivery' }), modes), { any: true, servable: true });
  // Not sent to the kitchen yet, or already served.
  assert.deepEqual(dishes(order([['grill', 'new']], { status: 'new' }), modes), { any: false, servable: false });
  assert.deepEqual(dishes(order([['grill', 'served']]), modes), { any: false, servable: false });
});

test('an order has tickets when a dish that still stands goes to a printer; a server before them has none', () => {
  assert.equal(hasTickets(order([['bar', 'served']]), modes), true);
  assert.equal(hasTickets(order([['bar', 'cancelled'], ['grill', 'rejected'], ['kitchen']]), modes), false);
  assert.equal(hasTickets(order([['kitchen'], [null]]), stations), false);
  assert.deepEqual(plain(ticketDishes(order([['kitchen']]))), { any: false, servable: false });
  assert.equal(hasTickets(order([['kitchen']])), false);
});
