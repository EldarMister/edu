const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(relative, imports = {}) {
  const source = fs.readFileSync(path.join(__dirname, relative), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const exports = {};
  vm.runInNewContext(code, { exports, require: (name) => imports[name] ?? require(name) });
  return exports;
}
const format = load('../src/lib/format.ts');
const { useCart, cartLineKey, cartLineKeyFromParts, cartTotals, portionsLeft } = load('../src/features/waiter/cart.ts', { '@/lib/format': format });
const dish = { id: 'pizza', name: 'Pizza', price: '500', discountType: 'none', discountValue: '0' };
const cheese = { modifierSelections: [{ optionId: 'cheese', name: 'Cheese', quantity: 2, price: 50 }], excludedIngredientIds: ['onion'], excludedIngredientNames: ['Onion'] };

test('source and catalogue price belong to a single draft, including a move between order types', () => {
  const cart = useCart.getState();
  cart.selectTable('source-a');
  cart.clear();
  cart.setOrderSource('partner');
  assert.equal(cart.moveNewOrderDraft({ kind: 'delivery' }), true);
  assert.equal(useCart.getState().orderSourceId, 'partner');
  cart.add({ ...dish, price: '220' });
  cart.setOrderSource(null);
  assert.equal(useCart.getState().orderSourceId, 'partner');
  assert.equal(cartTotals(useCart.getState().lines).final, 220);
  cart.selectTable('source-b');
  assert.equal(useCart.getState().orderSourceId, null);
  cart.add({ ...dish, price: '200' });
  assert.equal(cartTotals(useCart.getState().lines).final, 200);
  cart.select({ kind: 'delivery' });
  assert.equal(cartTotals(useCart.getState().lines).final, 220);
  cart.clear();
  assert.equal(useCart.getState().orderSourceId, null);
});

test('saved source price covers the recorded quantity, with new units and modified items at the current price', () => {
  const line = { dish: { ...dish, price: '240' }, quantity: 2, orderItemId: 'posted',
    recordedPrice: { quantity: 2, baseUnit: 220, finalAmount: 396, configuration: cartLineKeyFromParts(dish.id) } };
  assert.equal(cartTotals([line]).final, 396);
  assert.equal(cartTotals([{ ...line, quantity: 1 }]).final, 198);
  assert.equal(cartTotals([{ ...line, quantity: 3 }]).final, 636);
  assert.equal(cartTotals([{ ...line, quantity: 1, ...cheese }]).final, 340);
});

test('reopened order uses the recorded amount for kept servings, then current variant and modifier prices', () => {
  const { currentModifiersForRepeat } = load('../src/features/waiter/modifier-configuration.ts', { '@/lib/api': {} });
  const config = { groups: [{ minSelections: 0, maxSelections: 1, options: [{ id: 'sauce', price: 40, maxQuantity: 1 }] }], excludableIngredients: [] };
  const savedModifiers = [{ optionId: 'sauce', name: 'Соус', quantity: 1, price: '20' }];
  const variant = { id: 'large', name: 'Большая', price: '200' };
  const line = { dish: { ...dish, discountType: 'percent', discountValue: '10' }, variant, quantity: 1,
    recordedPrice: { quantity: 1, baseUnit: 200, finalAmount: 180, configuration: cartLineKeyFromParts(dish.id, variant.id, undefined, { modifierSelections: savedModifiers }) },
    ...currentModifiersForRepeat(config, savedModifiers, []) };
  assert.equal(cartTotals([line]).final, 180);
  const expanded = cartTotals([{ ...line, quantity: 2 }]);
  assert.deepEqual([expanded.total, expanded.discount, expanded.final], [440, 44, 396]);
  const unavailable = currentModifiersForRepeat({ groups: [], excludableIngredients: [] }, savedModifiers, []);
  const cart = useCart.getState();
  cart.selectTable('unavailable-repeat');
  cart.replaceLines([{ ...line, ...unavailable, lineId: 'saved-only' }], '');
  cart.inc('saved-only');
  assert.equal(useCart.getState().lines[0].quantity, 1);
  assert.equal(cartTotals(useCart.getState().lines).final, 180);
  cart.setLineModifiers('saved-only', { modifierSelections: [] });
  cart.inc('saved-only');
  assert.equal(cartTotals(useCart.getState().lines).final, 360);
});

test('weighted portions retain their extended price when reopened from a rounded unit snapshot', () => {
  const weighted = { ...dish, price: '129.09', isWeighted: true, weightedPriceBase: 1000, discountType: 'percent', discountValue: '10' };
  const line = { dish: weighted, weightGrams: 333, quantity: 3 };
  const saved = { ...line, recordedPrice: { configuration: cartLineKeyFromParts(dish.id, undefined, 333),
    quantity: 3, baseUnit: 42.99, discountAmount: 12.90, finalAmount: 116.06 } };
  for (const entry of [line, saved]) {
    const amounts = cartTotals([entry], true);
    assert.deepEqual([amounts.total, amounts.discount, amounts.final, amounts.roundingAmount], [128.96, 12.90, 116, 0.06]);
  }
});

test('set composition changes are applied after the EDU discount on the source and modifier prices', () => {
  const set = { ...dish, price: '250', isSet: true, discountType: 'percent', discountValue: '10' };
  const component = { quantity: 2, action: 'replaced', originalPrice: '30', finalPrice: '60' };
  const line = { dish: set, quantity: 1, set: { components: [component] },
    modifierSelections: [{ optionId: 'sauce', quantity: 1, price: 20 }] };
  const totals = cartTotals([line]);
  assert.deepEqual([totals.total, totals.discount, totals.final], [330, 27, 303]);
  assert.equal(cartTotals([{ ...line, set: { components: [{ ...component, action: 'removed' }] } }]).final, 183);
  assert.equal(cartTotals([{ ...line, set: { components: [{ ...component, originalPrice: '200', action: 'removed' }] } }]).final, 0);
});

test('separate variants round each payable line and keep historical recorded discounts', () => {
  const base = { ...dish, discountType: 'percent', discountValue: '10' };
  const lines = ['v1', 'v2'].map(id => ({ dish: base, variant: { id, price: '175.55' }, quantity: 1,
    modifierSelections: [{ optionId: 'sauce', quantity: 1, price: 20 }] }));
  for (const whole of [false, true]) {
    const totals = cartTotals(lines, whole);
    assert.deepEqual([totals.total, totals.discount, totals.final], [391.1, 39.1, 352]);
  }
  const one = cartTotals([{ ...lines[0], quantity: 2 }]);
  assert.deepEqual([one.total, one.discount, one.final], [391.1, 39.11, 351.99]);
  const old = lines[0];
  const historical = { ...old, recordedPrice: { quantity: 1, baseUnit: 195.55, finalAmount: 176, discountAmount: 19.56,
    configuration: cartLineKeyFromParts(base.id, old.variant.id, undefined, old) } };
  assert.equal(cartTotals([historical]).discount, 19.56);
});

test('reopening publishes the edit identity together with the posted lines', () => {
  const cart = useCart.getState();
  cart.selectTable('atomic-reopen');
  cart.clear();
  const states = [];
  const unsubscribe = useCart.subscribe(({ lines, editingOrderId }) => {
    if (lines.some((line) => line.orderItemId)) states.push(editingOrderId);
  });
  cart.replaceLines([{ dish, quantity: 1, orderItemId: 'saved' }], '', 'source', 'open-order');
  unsubscribe();
  assert.deepEqual(states, ['open-order']);
  cart.clear();
  cart.endEditing();
  assert.equal(useCart.getState().editingOrderId, null);
});

test('different selections remain distinct while identical choices merge and totals include add-ons', () => {
  useCart.getState().selectTable('modifiers'); useCart.getState().clear();
  useCart.getState().add(dish, undefined, undefined, cheese);
  useCart.getState().add(dish, undefined, undefined, cheese);
  useCart.getState().add(dish);
  const { lines } = useCart.getState();
  assert.equal(lines.length, 2); assert.equal(lines[0].quantity, 2);
  assert.notEqual(cartLineKey(lines[0]), cartLineKey(lines[1]));
  assert.equal(cartTotals(lines).final, 1700);
});

test('weighted add-on charge is per portion and customizations survive table draft switching', () => {
  useCart.getState().selectTable('weighted'); useCart.getState().clear();
  useCart.getState().add({ ...dish, isWeighted: true, weightedPriceBase: 100 }, undefined, 250, cheese);
  assert.equal(cartTotals(useCart.getState().lines).final, 1350);
  useCart.getState().selectTable('other'); useCart.getState().selectTable('weighted');
  assert.equal(useCart.getState().lines[0].modifierSelections[0].quantity, 2);
});

test('editing composition preserves existing order line identity and respects stage restrictions', () => {
  useCart.getState().selectTable('edit');
  useCart.getState().replaceLines([{ dish, quantity: 3, lineId: 'existing', orderItemId: 'server-line', ...cheese }, { dish, quantity: 1, lineId: 'locked', cancelAllowed: false, ...cheese }], '');
  useCart.getState().setLineModifiers('existing', { modifierSelections: [], excludedIngredientIds: [], excludedIngredientNames: [] });
  useCart.getState().setLineModifiers('locked', { modifierSelections: [] });
  const { lines } = useCart.getState();
  assert.equal(lines[0].orderItemId, 'server-line'); assert.equal(lines[0].quantity, 3);
  assert.equal(lines[0].modifierSelections.length, 0); assert.equal(lines[1].modifierSelections.length, 1);
});

test('the modifier picker changes the draft size without changing the size of a posted serving', () => {
  const small = { id: 'small', name: '30 см', price: '300' };
  const large = { id: 'large', name: '40 см', price: '420' };
  const cart = useCart.getState();
  cart.selectTable('size-edit');
  cart.replaceLines([
    { dish, variant: small, quantity: 1, lineId: 'draft', comment: 'Без соли' },
    { dish, variant: small, quantity: 2, lineId: 'posted', orderItemId: 'server-line' },
  ], '');
  cart.setLineModifiers('draft', cheese, large);
  cart.setLineModifiers('posted', cheese, large);
  const [draftLine, postedLine] = useCart.getState().lines;
  assert.equal(draftLine.variant.id, 'large');
  assert.equal(draftLine.lineId, 'draft');
  assert.equal(draftLine.comment, 'Без соли');
  assert.equal(postedLine.variant.id, 'small');
  assert.equal(postedLine.orderItemId, 'server-line');
  assert.equal(cartTotals([draftLine, postedLine]).final, 1320);
});

test('som amounts retain fractional losses and avoid a negative zero after rounding', () => {
  assert.equal(format.money(-12.34), '-12,34 с');
  assert.equal(format.money('-0.25'), '-0,25 с');
  assert.equal(format.money(-0.004), '0 с');
  assert.equal(format.money('-1.005'), '-1,01 с');
  assert.equal(format.money(12.3), '12,30 с');
  assert.equal(format.money(1200), (1200).toLocaleString('ru-RU') + ' с');
});

test('several portions of a size are added at once and join the ones already picked', () => {
  const cola = { id: 'cola', name: 'Кола', price: '60', discountType: 'none', discountValue: '0' };
  const [half, litre] = [{ id: 'half', name: '0,5 л', price: '60' }, { id: 'litre', name: '1 литр', price: '70' }];
  const cart = useCart.getState();
  cart.selectTable('sizes');
  cart.clear();
  cart.add(cola, half, undefined, undefined, 3);
  cart.add(cola, litre, undefined, undefined, 2);
  cart.add(cola, half);
  const { lines } = useCart.getState();
  assert.equal(lines.map((line) => `${line.variant.name}×${line.quantity}`).join(', '), '0,5 л×4, 1 литр×2');
  assert.equal(cartTotals(lines).final, 380);
  cart.clear();
});

test('a size is offered up to its stock, and a group of one option at most is a single choice', () => {
  assert.equal(portionsLeft({ ...dish, trackInventory: true }, { id: 'large', stock: 3 }), 3);
  assert.equal(portionsLeft({ ...dish, trackInventory: true }, { id: 'large', stock: -1 }), 0);
  assert.equal(portionsLeft({ ...dish, trackInventory: true }, { id: 'large' }), undefined);
  assert.equal(portionsLeft({ ...dish, trackInventory: false }, { id: 'large', stock: 0 }), undefined);
  const { isSingleChoice } = load('../src/features/waiter/modifier-configuration.ts', { '@/lib/api': {} });
  assert.equal(isSingleChoice({ selectionMode: 'single', maxSelections: null }), true);
  assert.equal(isSingleChoice({ selectionMode: 'multiple', maxSelections: 1 }), true);
  assert.equal(isSingleChoice({ selectionMode: 'multiple', maxSelections: 4 }), false);
  assert.equal(isSingleChoice({ maxSelections: null }), false);
});

test('a dish opens with the modifiers its sets choose at once, and one ingredient is replaced once', () => {
  const { defaultSelections } = load('../src/features/waiter/modifier-configuration.ts', { '@tanstack/react-query': {}, '@/lib/api': {} });
  const option = (id, extra) => ({ id, name: id, price: 0, maxQuantity: 1, ...extra });
  const groups = [{ options: [option('cow', { isDefault: true }), option('oat')] },
    { options: [option('ice', { isDefault: true, replacesIngredientId: 'water' }), option('hot', { isDefault: true, replacesIngredientId: 'water' })] }];
  assert.deepEqual({ ...defaultSelections(groups) }, { cow: 1, ice: 1 });
  assert.deepEqual({ ...defaultSelections([]) }, {});
});
