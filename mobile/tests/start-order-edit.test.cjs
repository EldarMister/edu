// screens/waiter/useStartOrderEdit against PWA WaiterApp.startEditOrder.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const { outputText } = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/screens/waiter/useStartOrderEdit.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});

function harness({ allowed = true, dishes = [{ id: 'tea' }], lines = [{ orderItemId: 'one' }], failure, onFetch } = {}) {
  const toasts = [], fetched = [], edits = [], built = [];
  const cart = { tableId: 'table-a', startEditing: (...args) => edits.push(args) };
  const useCart = (selector) => selector(cart);
  useCart.getState = () => cart;
  const modules = {
    react: { useCallback: (callback) => callback },
    '@tanstack/react-query': { useQueryClient: () => ({ fetchQuery: async (query) => {
      fetched.push(query.queryKey);
      onFetch?.(cart);
      if (failure) throw failure;
      return query.queryKey[0] === 'menu' ? dishes : { groups: [] };
    } }) },
    '@/lib/api': { apiError: (error) => error.message },
    '@/lib/i18n': { useT: () => (value) => value },
    '@/lib/order-permissions': { waiterOrderPermission: () => ({ allowed, reason: 'Заказ уже готов' }) },
    '@/services/api/dishModifiers': {
      dishModifiersQuery: (dishId, variantId) => ({ queryKey: ['modifiers', dishId, variantId] }),
      currentModifiersForRepeat: () => ({ modifierSelections: [], repeatUnavailable: false }),
    },
    '@/services/api/settings': { usePublicSettings: () => ({ data: {} }) },
    '@/services/api/waiter': { posDishesQuery: (source, order) => ({ queryKey: ['menu', source, order] }) },
    '@/store/cart': { useCart, orderCartDestination: (order) => ({ id: order.tableId }) },
    '@/store/notifications': { useNotifications: (selector) => selector({ push: ({ message, type }) => toasts.push([type, message]) }) },
    '@/utils/format': { displayOrderNumber: (value) => `№${value}` },
    '@/utils/orderCart': { orderToCartLines: (...args) => { built.push(args); return lines; } },
  };
  const module = { exports: {} };
  new Function('require', 'module', 'exports', outputText)((name) => {
    if (!(name in modules)) throw new Error(`Unexpected dependency ${name}`);
    return modules[name];
  }, module, module.exports);
  return { start: module.exports.useStartOrderEdit(), toasts, fetched, edits, built };
}
const order = { id: 'order', orderNumber: '7', tableId: 'table-b', orderSourceId: 'partner', items: [
  { id: 'one', dishId: 'tea', dishVariantId: 'big', status: 'new' },
  { id: 'two', dishId: 'soup', status: 'new', modifierSelections: [{ optionId: 'x' }] },
  { id: 'three', dishId: 'bread', status: 'new' },
  { id: 'four', dishId: 'tea', status: 'cancelled' },
] };

test('the edit opens with the fresh menu of the source and the additions of configurable dishes', async () => {
  const h = harness({ dishes: [{ id: 'tea', hasModifiers: true }, { id: 'soup' }, { id: 'bread' }] });
  assert.equal(await h.start(order), true);
  assert.deepEqual(h.fetched, [['menu', 'partner', 'order'], ['modifiers', 'tea', 'big'], ['modifiers', 'soup', undefined]]);
  assert.deepEqual([...h.built[0][3].keys()], ['one', 'two']);
  assert.equal(h.edits[0][0].id, 'table-b');
  assert.deepEqual(h.toasts, [['info', 'Редактирование №7']]);
});

test('a refused edit tells the reason and leaves the cart alone', async () => {
  const denied = harness({ allowed: false });
  assert.equal(await denied.start(order), false);
  assert.deepEqual([denied.fetched, denied.edits, denied.toasts], [[], [], [['error', 'Заказ уже готов']]]);
  const offline = harness({ failure: new Error('Нет сети') });
  assert.equal(await offline.start(order), false);
  assert.deepEqual([offline.edits, offline.toasts], [[], [['error', 'Нет сети']]]);
  const deleted = harness({ lines: [] });
  assert.equal(await deleted.start(order), false);
  assert.match(deleted.toasts[0][1], /удалённое из меню блюдо/);
});

test('an edit that loads while another table is opened does not take its place', async () => {
  const h = harness({ onFetch: (cart) => { cart.tableId = 'table-c'; } });
  assert.equal(await h.start(order), false);
  assert.deepEqual([h.edits, h.toasts], [[], []]);
});
