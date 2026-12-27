const test = require('node:test');
const assert = require('node:assert/strict');
const { loadPosModel, order, table } = require('./helpers/pos-model.cjs');

const pos = loadPosModel();
const same = (actual, expected) => assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected);
const keys = (actions) => Array.from(actions, ({ key }) => key).join();
const item = (values = {}) => ({ id: 'soup', status: 'cooking', takeaway: false, packed: false, ...values });

test('the dishes come from the picked category or by name, the ones out of the menu last', () => {
  const dish = (name, categoryId, isAvailable = true) => ({ name, categoryId, isAvailable });
  const dishes = [dish('Борщ', 'soup', false), dish('Плов', 'hot'), dish('Лагман', 'soup'), dish('Уха', 'fish')];
  const names = (...args) => Array.from(pos.menuDishes(dishes, ...args), ({ name }) => name).join();
  assert.equal(names(null, ''), 'Плов,Лагман,Уха,Борщ');
  assert.equal(names(new Set(['soup', 'fish']), ''), 'Лагман,Уха,Борщ');
  assert.equal(names(null, ' ЛА '), 'Лагман');
});

test('a dish is out of stock when it, or every one of its sizes, has run out', () => {
  const out = (values) => pos.dishOutOfStock({ trackInventory: true, stock: 0, variants: [], ...values });
  assert.equal(out(), true);
  assert.equal(out({ trackInventory: false }), false);
  assert.equal(out({ stock: null }), false);
  assert.equal(out({ variants: [{ stock: 0 }, { stock: 2 }] }), false);
  assert.equal(out({ stock: 5, variants: [{ stock: 0 }, { stock: 0 }] }), true);
});

test('the menu stands beside the order until nothing can be added; the tiles of a dish leave with it', () => {
  const side = (chosen, values) => pos.orderSide(chosen, { line: false, hasDetails: true, menuEnabled: true, ...values });
  assert.equal(side('menu'), 'menu');
  assert.equal(side('menu', { menuEnabled: false }), 'details');
  assert.equal(side('menu', { menuEnabled: false, hasDetails: false }), 'menu');
  assert.equal(side('details'), 'details');
  assert.equal(side('details', { hasDetails: false }), 'menu');
  assert.equal(side('line', { line: true }), 'line');
  assert.equal(side('line'), 'menu');
});

test('a touch on a sent dish opens its actions alone, the next ones pick more', () => {
  same(pos.toggleSentItem(['tea'], 'soup', false), ['soup']);
  same(pos.toggleSentItem(['tea'], 'soup', true), ['tea', 'soup']);
  same(pos.toggleSentItem(['tea', 'soup'], 'tea', true), ['soup']);
});

test('the actions of the picked dishes: cancelling while the order is open, a refund once it is closed', () => {
  const tiles = (chosen, values) => pos.detailTiles({ chosen, actionable: 3, closed: false, offsite: false, canPack: true, canMove: true,
    fixedComposition: false, cancelPending: false, ...values });
  const tile = (chosen, key, values) => tiles(chosen, values).find((entry) => entry.key === key);
  assert.equal(keys(tiles([item()])), 'takeaway,pack,cancel,move,all,none');
  assert.equal(keys(tiles([item()], { closed: true, canMove: false })), 'takeaway,pack,refund,all,none');
  assert.equal(keys(tiles([item()], { fixedComposition: true, canPack: false, canMove: false })), 'takeaway,all,none');
  assert.equal(tiles([]).filter(({ disabled }) => !disabled).length, 2);
  assert.equal(tile([item({ takeaway: true })], 'takeaway').kind, 'accent');
  assert.equal(tile([item({ packed: true })], 'pack').label, 'Упаковано');
  assert.equal(tile([item(), item()], 'cancel').label, 'Отменить блюда');
  assert.equal(tile([item()], 'cancel', { cancelPending: true }).disabled, true);
  assert.equal(tile([item(), item()], 'refund', { closed: true }).disabled, true, 'a refund is for one dish or for all');
  assert.equal(tile([item(), item(), item()], 'refund', { closed: true }).disabled, false);
});

test('the actions of the whole order follow its state', () => {
  const actions = (values) => pos.orderActions({ editing: false, closed: false, ownsDraft: true, menuEnabled: true, dineIn: true, atlas: false,
    table: true, printable: true, canPrint: true, canPrintBill: false, printing: false, sources: true,
    lines: 0, allTakeaway: false, submitting: false, draftLocked: false, ...values });
  assert.equal(keys(actions()), 'source,move,transfer,close');
  assert.equal(keys(actions({ lines: 2 })), 'source,takeaway,move,transfer,close,clear');
  assert.equal(actions({ lines: 2 })[0].disabled, true, 'the source sets the prices, so it is chosen before the dishes');
  assert.equal(keys(actions({ dineIn: false, table: false, lines: 1, sources: false })), 'clear');
  const cooking = { status: 'cooking' };
  assert.equal(keys(actions({ order: cooking })), 'precheck,edit,move,transfer,close,cancel');
  assert.equal(keys(actions({ order: cooking, printable: false, atlas: true, table: false })), 'cancel');
  assert.equal(keys(actions({ order: cooking, editing: true, lines: 3 })), 'cancel-edit,takeaway');
  const paid = { order: { status: 'paid' }, closed: true, ownsDraft: false, menuEnabled: false };
  assert.equal(keys(actions(paid)), 'print-receipt');
  assert.equal(keys(actions({ ...paid, canPrintBill: true })), 'print-bill,print-receipt', 'a cashier has both, printing or asking for them');
  assert.ok(keys(actions({ order: cooking, tickets: { busy: false } })).includes('tickets'), 'a kitchen of paper tickets can print them again');
  assert.equal(keys(actions({ order: cooking, editing: true, tickets: { busy: false } })), 'cancel-edit');
  assert.equal(keys(actions({ ...paid, canPrint: false })), '');
});

test('two actions stand on the row, more of them go behind «Ещё» after the first', () => {
  const { shown, more } = pos.shownActions([{ key: 'a' }, { key: 'b' }, { key: 'c' }]);
  assert.equal(keys(shown) + '|' + keys(more), 'a|b,c');
  assert.equal(keys(pos.shownActions([{ key: 'a' }, { key: 'b' }]).shown), 'a,b');
});

test('the bill is printed while a waiter has the order in work', () => {
  assert.equal(pos.billPrintable(order()), true);
  assert.equal(pos.billPrintable(order({ status: 'paid' })), false);
  assert.equal(pos.billPrintable(order({ requiresWaiterDecision: true })), false);
  assert.equal(pos.billPrintable(order({ source: 'qr', waiter: null })), false);
});

test('payment is offered to the one who takes the money, once every dish is with the guests', () => {
  const payable = (values, rights) => pos.orderPayable(order(values), { canTakePayment: true, paidOutside: false, owned: true, ...rights });
  assert.equal(payable({ status: 'waiting_payment' }), true);
  assert.equal(payable({ status: 'served', items: [item({ status: 'served' }), item({ status: 'cancelled' })] }), true);
  assert.equal(payable({ status: 'served', items: [item()] }), false);
  assert.equal(payable({ status: 'cooking' }), false);
  for (const rights of [{ canTakePayment: false }, { paidOutside: true }, { owned: false }]) assert.equal(payable({ status: 'waiting_payment' }, rights), false);
});

test('the total adds the picked dishes to the sent order and rounds as the order does', () => {
  assert.equal(pos.orderTotal(undefined, { count: 2, final: 150.5 }), 150.5);
  assert.equal(pos.orderTotal(order({ finalAmount: '99.5' }), { count: 0, final: 0 }), 99.5);
  assert.equal(pos.orderTotal(order({ finalAmount: '99.5' }), { count: 1, final: 10 }), 109.5);
  assert.equal(pos.orderTotal(order({ finalAmount: '99', roundOrderTotal: true, roundingAmount: '0.6' }), { count: 1, final: 10.5 }), 110);
});

test('the number pad replaces the number it opened with and keeps one decimal mark', () => {
  assert.equal(pos.pressDigit('12', '5', { untouched: true }), '5');
  assert.equal(pos.pressDigit('12', '5', { untouched: false }), '125');
  assert.equal(pos.pressDigit('1234', '5', { untouched: false }), null);
  assert.equal(pos.pressDigit('0', '7', { untouched: false }), '7');
  assert.equal(pos.pressDigit('', ',', { untouched: true }), '0,');
  assert.equal(pos.pressDigit('0,2', ',', { untouched: false }), null);
});

test('the arrows go round the checks and the halls', () => {
  assert.equal(pos.stepCheck(['a', 'b', 'c'], 0, -1), 'c');
  assert.equal(pos.stepCheck(['a', 'b', 'c'], 2, 1), 'a');
  const halls = [{ id: 'main' }, { id: 'terrace' }];
  assert.equal(pos.stepHall(halls, 'terrace', 1), 'main');
  assert.equal(pos.stepHall(halls, undefined, -1), 'terrace');
});

test('a category shows its own dishes and those of the categories inside it', () => {
  const categories = [{ id: 'drinks' }, { id: 'tea', ancestorIds: ['drinks'] }, { id: 'green', ancestorIds: ['drinks', 'tea'] }, { id: 'soups' }];
  assert.deepEqual([...pos.menuCategoryScope(categories, 'drinks')], ['drinks', 'tea', 'green']);
  assert.deepEqual([...pos.menuCategoryScope(categories, 'tea')], ['tea', 'green']);
  assert.deepEqual([...pos.menuCategoryScope(categories, 'soups')], ['soups']);
});
