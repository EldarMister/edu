// Port of the price cases of PWA frontend/tests/cart-modifiers.test.cjs, plus the order edit that relies on them.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

function load(file, modules = {}) {
  const { outputText } = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', outputText)((name) => {
    if (!(name in modules)) throw new Error(`Unexpected dependency ${name}`);
    return modules[name];
  }, module, module.exports);
  return module.exports;
}
const dishUnitPrice = (price, type, value) => {
  const amount = Number(price);
  return type === 'percent' ? Math.max(0, amount - amount * Number(value) / 100) : type === 'fixed' ? Math.max(0, amount - Number(value)) : amount;
};
const set = load('src/utils/set.ts', { './format': {} });
const cart = load('src/store/cart.ts', { zustand: require('zustand'), '@/utils/format': { dishUnitPrice }, '@/utils/set': set });
const { cartLineAmounts, cartLineKeyFromParts, cartTotals, useCart } = cart;
const { currentModifiersForRepeat } = load('src/services/api/dishModifiers.ts', { '@tanstack/react-query': { queryOptions: (options) => options }, '@/lib/api': { api: {} } });
const policy = load('src/lib/order-permissions.ts');
const { orderToCartLines } = load('src/utils/orderCart.ts', { '@/lib/order-permissions': policy, '@/store/cart': cart });
const dish = { id: 'pizza', name: 'Pizza', variants: [], price: '500', discountType: 'none', discountValue: '0' };
const total = (lines, round) => cartTotals(lines, round).total;

test('ordered portions keep the recorded price, new portions and changed additions take the price of today', () => {
  const line = { dish: { ...dish, price: '240' }, quantity: 2, orderItemId: 'posted',
    recordedPrice: { quantity: 2, baseUnit: 220, finalAmount: 396, configuration: cartLineKeyFromParts(dish.id) } };
  assert.equal(total([line]), 396);
  assert.equal(total([{ ...line, quantity: 1 }]), 198);
  assert.equal(total([{ ...line, quantity: 3 }]), 636);
  assert.equal(total([{ ...line, quantity: 1, modifierSelections: [{ optionId: 'cheese', quantity: 2, price: 50 }] }]), 340);
});

test('an addition gone from the menu blocks new portions until the line is configured again', () => {
  const saved = [{ optionId: 'sauce', name: 'Соус', quantity: 1, price: '20' }];
  const config = { groups: [{ minSelections: 0, maxSelections: 1, options: [{ id: 'sauce', price: 40, maxQuantity: 1 }] }], excludableIngredients: [{ id: 'onion', name: 'Лук' }] };
  assert.deepEqual(currentModifiersForRepeat(config, saved, ['onion']), { modifierSelections: [{ ...saved[0], price: 40 }], repeatUnavailable: false });
  assert.equal(currentModifiersForRepeat(config, saved, ['garlic']).repeatUnavailable, true);
  assert.equal(currentModifiersForRepeat({ ...config, groups: [{ ...config.groups[0], minSelections: 2, maxSelections: null }] }, saved, []).repeatUnavailable, true);
  const gone = currentModifiersForRepeat({ groups: [], excludableIngredients: [] }, saved, []);
  assert.equal(gone.repeatUnavailable, true);

  const store = useCart.getState();
  store.selectTable({ id: 'table', number: 1 });
  store.replaceLines([{ dish, quantity: 2, lineId: 'saved', ...gone,
    recordedPrice: { quantity: 2, baseUnit: 520, finalAmount: 1040, configuration: cartLineKeyFromParts(dish.id, null, null, { modifierSelections: saved }) } }]);
  const quantity = () => useCart.getState().lines[0].quantity;
  store.setQuantity(0, 3);
  assert.equal(quantity(), 2);
  store.setQuantity(0, 1);
  assert.equal(cart.canIncreaseCartLine(useCart.getState().lines[0]), true);
  store.setQuantity(0, 2);
  assert.equal(quantity(), 2);
  assert.equal(cart.canIncreaseCartLine(useCart.getState().lines[0]), false);
  assert.equal(total(useCart.getState().lines), 1040);
  store.setLineModifiers(cart.cartLineKey(useCart.getState().lines[0]), { modifierSelections: [] });
  store.setQuantity(0, 3);
  assert.equal(quantity(), 3);
  assert.equal(total(useCart.getState().lines), 1500);
});

test('weighted portions keep their extended price, and the whole-som rounding covers the check only once', () => {
  const weighted = { ...dish, price: '129.09', isWeighted: true, weightedPriceBase: 1000, discountType: 'percent', discountValue: '10' };
  const line = { dish: weighted, weightGrams: 333, quantity: 3 };
  const saved = { ...line, recordedPrice: { configuration: cartLineKeyFromParts(dish.id, undefined, 333), quantity: 3, baseUnit: 42.99, discountAmount: 12.90, finalAmount: 116.06 } };
  for (const entry of [line, saved]) {
    assert.deepEqual(cartLineAmounts(entry), { total: 128.96, discount: 12.90, final: 116.06 });
    assert.deepEqual(cartTotals([entry], true), { total: 116, rounding: 0.06 });
  }
});

test('changes of a set are applied after the discount of its dish', () => {
  const component = { quantity: 2, action: 'replaced', originalPrice: '30', finalPrice: '60' };
  const line = { dish: { ...dish, price: '250', isSet: true, discountType: 'percent', discountValue: '10' }, quantity: 1,
    set: { components: [component] }, modifierSelections: [{ optionId: 'sauce', quantity: 1, price: 20 }] };
  assert.deepEqual(cartLineAmounts(line), { total: 330, discount: 27, final: 303 });
  assert.equal(total([{ ...line, set: { components: [{ ...component, action: 'removed' }] } }]), 183);
  assert.equal(total([{ ...line, set: { components: [{ ...component, originalPrice: '200', action: 'removed' }] } }]), 0);
});

test('an opened order edit totals what the order costs, whatever the menu says today', () => {
  const modifiers = [{ optionId: 'cheese', name: 'Сыр', price: '30', quantity: 1 }];
  const item = { id: 'item', dishId: dish.id, dishNameSnapshot: 'Pizza', status: 'new', quantity: 2, priceSnapshot: '330', discountAmount: '66', finalPrice: '594', modifierSelections: modifiers };
  const order = { id: 'order', status: 'cooking', payments: [], items: [item] };
  const repeat = new Map([['item', { modifierSelections: [{ ...modifiers[0], price: 45 }], repeatUnavailable: true }]]);
  const [line] = orderToCartLines(order, [dish], undefined, repeat);
  assert.equal(line.repeatUnavailable, true);
  assert.equal(line.modifierSelections[0].price, 45);
  assert.deepEqual(cartLineAmounts(line), { total: 660, discount: 66, final: 594 });
  assert.equal(orderToCartLines({ ...order, items: [{ ...item, quantity: 0 }] }, [dish])[0].recordedPrice, undefined);
});

test('a replaced dish of a set keeps the name of its size', () => {
  const setDish = { ...dish, isSet: true, setComponents: [{ id: 'def', dish, quantity: 1, removable: false, replaceable: true }] };
  const component = { id: 'c', originalDishId: dish.id, originalNameSnapshot: 'Pizza', quantity: 1, action: 'replaced',
    finalDishId: 'cola', finalNameSnapshot: 'Кола', finalVariantId: 'big', finalVariantNameSnapshot: '1 л', finalPriceSnapshot: '90' };
  const lines = orderToCartLines({ id: 'order', status: 'new', payments: [], items: [{ id: 'set', dishId: dish.id, status: 'new', quantity: 1, setComponents: [component] }] }, [setDish]);
  assert.equal(lines[0].set.components[0].finalName, 'Кола 1 л');
});
