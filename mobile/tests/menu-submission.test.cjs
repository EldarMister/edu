const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const React = require('react');
const { nativeThemeModules } = require('./helpers/native-theme.cjs');
const flush = () => new Promise(resolve => setImmediate(resolve));
function load(file, modules = {}) {
  const source = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(source, { module, exports: module.exports, require(name) { assert.ok(name in modules, name); return modules[name]; } });
  return module.exports;
}
const dish = { id: 'tea', name: 'Tea', price: '100', isAvailable: true, variants: [] };
const first = { id: 'table-a', number: 1 }, second = { id: 'table-b', number: 2 };
function harness({ deliveryAllowed = false, roundOrderTotal = false, orders = [], stations = { hasPrep: true, kitchen: true } } = {}) {
  const cells = []; let cursor = 0, effects = [], tree;
  const differs = (a, b) => !a || !b || a.length !== b.length || b.some((v, i) => !Object.is(v, a[i]));
  const hooks = { ...React,
    useState(initial) { const cell = cells[cursor++] ??= { value: typeof initial === 'function' ? initial() : initial }; return [cell.value, value => { cell.value = typeof value === 'function' ? value(cell.value) : value; }]; },
    useRef(initial) { return (cells[cursor++] ??= { value: { current: initial } }).value; },
    useMemo(fn, deps) { const i = cursor++; if (!cells[i] || differs(cells[i].deps, deps)) cells[i] = { value: fn(), deps }; return cells[i].value; },
    useCallback(fn, deps) { return hooks.useMemo(() => fn, deps); },
    useEffect(fn, deps) { const i = cursor++; if (!cells[i] || differs(cells[i].deps, deps)) { const previous = cells[i]; cells[i] = { deps }; effects.push(() => { previous?.cleanup?.(); cells[i].cleanup = fn(); }); } },
  };
  const cartModule = load('src/store/cart.ts', { zustand: require('zustand'),
    '@/utils/format': { dishUnitPrice: Number, makeIdempotencyKey: () => 'configured-line' }, '@/utils/set': { calcSetPrice: Number } });
  const cart = cartModule.useCart;
  const useCart = selector => selector(cart.getState()); useCart.getState = cart.getState;
  const replacement = { target: null, clear() { replacement.target = null; } };
  const useReplacement = selector => selector(replacement); useReplacement.getState = () => replacement;
  const auth = { user: { id: 'waiter-1' } };
  const useAuth = selector => selector(auth); useAuth.getState = () => auth;
  const requests = [], navigations = [], notices = [], returned = [];
  const terminal = { cartRequested: false };
  const useTerminalUi = selector => selector(terminal); useTerminalUi.setState = next => Object.assign(terminal, next);
  const mutation = kind => ({ isPending: false, mutateAsync(payload) {
    let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
    requests.push({ kind, payload, resolve, reject }); return promise;
  } });
  const mutations = { create: mutation('create'), add: mutation('add'), edit: mutation('edit'), replace: mutation('replace') };
  const native = { useWindowDimensions: () => ({ width: 390, height: 844 }), FlatList: 'FlatList', ScrollView: 'ScrollView', View: 'View', StyleSheet: { create: x => x } };
  const safeArea = { SafeAreaView: 'SafeAreaView' };
  const orderRules = load('src/screens/waiter/orderRules.ts', { '@/lib/order-permissions': {}, '@/utils/format': { hallSuffix: () => '' } });
  const fields = load('src/screens/waiter/OrderFulfillmentFields.tsx', {
    react: hooks, 'react-native': native, ...nativeThemeModules(native, safeArea),
    '@/components/typography': { Text: 'Text', TextInput: 'TextInput' }, '@/components/FastPressable': { FastPressable: 'FastPressable' },
    '@/components/PwaIcon': {}, '@/components/ui': {}, '@/components/Select': { Select: 'Select' }, '@/lib/api': {}, '@/lib/i18n': { useT: () => (value) => value },
    '@/services/api/orderSources': { usePosOrderSources: () => ({ data: [] }) }, '@/store/cart': { useCart },
    '@/services/api/waiter': {}, './orderRules': orderRules,
    '@/utils/floorPlan': { tableLabel: (table, prefix = 'Стол') => table.name || prefix + ' ' + table.number },
  });
  const { MenuScreen } = load('src/screens/waiter/MenuScreen.tsx', {
    react: hooks,
    '@/lib/layout': load('src/lib/layout.ts'),
    'react-native': native,
    'react-native-gesture-handler': {}, 'react-native-reanimated': {},
    'react-native-safe-area-context': safeArea,
    '@react-navigation/native': { useNavigation: () => ({ navigate: (...args) => navigations.push(args) }) },
    '@/components/typography': { Text: 'Text', TextInput: 'TextInput' },
    '@/lib/i18n': { useT: () => (value) => value },
    '@/components/FastPressable': { FastPressable: 'FastPressable' },
    '@/components/ui': { Button: 'Button', EmptyState: 'EmptyState', Loading: 'Loading', PillTabs: 'PillTabs' },
    '@/features/splash/SplashHold': { SplashHold: 'SplashHold' },
    '@/components/SlidingTabs': { SlidingTabs: 'SlidingTabs' },
    '@/components/SwipeSwitch': { SwipeSwitch: 'SwipeSwitch' }, '@/lib/swipe': load('src/lib/swipe.ts'),
    '@/components/BottomSheet': { BottomSheet: 'BottomSheet', SheetScrollView: 'SheetScrollView' },
    '@/components/FullscreenSheet': { FullscreenSheet: 'FullscreenSheet' },
    '@/components/motion': {}, '@/components/PwaIcon': { PwaIcon: 'PwaIcon' }, '@/components/NumberTicker': { NumberTicker: 'NumberTicker' },
    ...nativeThemeModules(native, safeArea),
    '@/services/api/waiter': {
      useCategories: () => ({ data: [] }), useDishes: () => ({ data: [dish] }), useActiveOrders: () => ({ data: orders, isFetched: true }),
      useCreateOrder: () => mutations.create, useAddItems: () => mutations.add, useEditOrder: () => mutations.edit, useReplaceRejectedItem: () => mutations.replace,
    },
    '@/services/api/settings': { usePublicSettings: () => ({ data: { roundOrderTotal } }) },
    '@/hooks/usePermissions': { usePermissions: () => ({ canAction: permission => permission === 'createDeliveryOrders' && deliveryAllowed }) },
    '@/store/cart': { ...cartModule, useCart }, '@/store/auth': { useAuth }, '@/features/ptt/radioVisibility': { useRadioVisibility: { setState() {} } }, '@/store/replacement': { useReplacement },
    '@/store/notifications': { useNotifications: selector => selector({ push: x => notices.push(x) }) },
    '@/utils/set': {}, '@/utils/format': { makeIdempotencyKey: () => 'key', displayOrderNumber: String }, '@/utils/floorPlan': { tableLabel: (table, prefix = 'Стол') => table.name || prefix + ' ' + table.number },
    '@/utils/prepStation': { cartStations: () => stations },
    '@/lib/api': { apiError: error => error.message }, '@/services/socket': { useConnectionStatus: () => true },
    './CartSheet': { CartSheet: 'CartSheet' },
    './GuestParts': { GuestStrip: 'GuestStrip', lineGuestNumber: line => line.guestNumber ?? 1 },
    '@/theme/pos': { usePosPalette: () => null }, './pos/PosParts': { SplitLine: 'SplitLine' }, './pos/PosReplaceDish': { PosReplaceDish: 'PosReplaceDish' },
    './pos/PosVariants': { PosVariants: 'PosVariants', PosOneVariant: 'PosOneVariant' },
    './PickSheet': { DialogTitleRow: 'DialogTitleRow' },
    './VariantPickerSheet': { VariantPickerSheet: 'VariantPickerSheet', VariantQuantitySheet: 'VariantQuantitySheet' },
    '@/screens/admin/menuImage': { resolveApiImage: value => value },
    './OrderFulfillmentFields': fields,
    './ModifierPickerSheet': { ModifierPickerSheet: 'ModifierPickerSheet' },
    './TablePickerSheet': { TablePickerSheet: 'TablePickerSheet', useReturnDraft: () => id => {
      returned.push(id);
      if (id !== first.id) return false;
      cart.getState().moveDraftTo(first); return true;
    } },
    '@/store/terminal': { useTerminalUi },
    './WeightPickerSheet': { WeightPickerSheet: 'WeightPickerSheet' },
    './orderRules': orderRules,
  });
  const all = node => !node || typeof node !== 'object' ? [] : Array.isArray(node) ? node.flatMap(all) : [node, ...all(node.props?.children)];
  cart.getState().selectTable(first); cart.getState().add(dish);
  return { returned, terminal, cart, auth, replacement, requests, navigations, notices, cartModule, orders,
    find(type) { return all(tree).find(x => x.type === type)?.props; },
    render(pos) { cursor = 0; effects = []; tree = MenuScreen({ pos }); effects.forEach(fn => fn()); return tree; },
    submit() { all(tree).find(x => x.type === 'CartSheet').props.onSubmit(); },
    tablePicker() { return all(tree).find(x => x.type === 'TablePickerSheet').props; },
    label() { return all(tree).find(x => x.type === 'Button').props.title; },
    cartSheet() { return all(tree).find(x => x.type === 'CartSheet')?.props; },
    modifierPicker() { const props = all(tree).find(x => x.type === 'ModifierPickerSheet').props; return props.line ? props : undefined; },
    replace(item = dish) { const grid = all(tree).find(x => x.type === 'FlatList'); grid.props.renderItem({ item }).props.onAdd(item); },
    unmount() { cells.forEach(cell => cell.cleanup?.()); },
  };
}

test('a configurable dish waits for choices and merges only matching additions and exclusions', async () => {
  const h = harness();
  const coffee = { ...dish, id: 'coffee', hasModifiers: true, allowIngredientExclusions: true };
  const add = { modifierSelections: [{ optionId: 'syrup', name: 'Syrup', price: 30, quantity: 2 }],
    excludedIngredientIds: ['milk'], excludedIngredientNames: ['Milk'] };
  h.render(); h.replace(coffee); h.render();
  assert.ok(h.modifierPicker());
  assert.equal(h.modifierPicker().portions, true);
  assert.equal(h.cart.getState().lines.length, 1);
  h.modifierPicker().onConfirm(add, undefined, 1);
  h.render(); assert.equal(h.modifierPicker(), undefined);
  h.replace(coffee); h.render(); h.modifierPicker().onConfirm(add, undefined, 1);
  h.render(); h.replace(coffee); h.render();
  h.modifierPicker().onConfirm({ ...add, excludedIngredientIds: [], excludedIngredientNames: [] }, undefined, 3);
  const lines = h.cart.getState().lines;
  assert.deepEqual(Array.from(lines, line => line.quantity), [1, 2, 3]);
  assert.equal(h.cartModule.linePrice(lines[1]), 320);
  h.render(); h.submit();
  assert.equal(h.requests[0].payload.lines[1].excludedIngredientIds[0], 'milk');
  h.requests[0].resolve({ id: 'created-a' }); await flush();
});

test('confirming modifiers after switching tables cannot insert into the new draft', () => {
  const h = harness();
  h.render(); h.replace({ ...dish, hasModifiers: true }); h.render();
  const confirm = h.modifierPicker().onConfirm;
  h.cart.getState().selectTable(second);
  confirm({ modifierSelections: [{ optionId: 'mint', name: 'Mint', price: 10, quantity: 1 }] }, undefined, 1);
  assert.equal(h.cart.getState().lines.length, 0);
  assert.equal(h.cart.getState().carts[first.id].lines.length, 1);
});

test('editing a configuration preserves the identity and restriction of an existing order position', () => {
  const h = harness();
  const changed = { modifierSelections: [], excludedIngredientIds: ['lemon'], excludedIngredientNames: ['Lemon'] };
  const editable = { lineId: 'edit-1', orderItemId: '1', dish, quantity: 2 };
  const locked = { lineId: 'edit-2', orderItemId: '2', dish, quantity: 1, cancelAllowed: false };
  h.cart.getState().replaceLines([editable, locked]);
  h.cart.getState().setLineModifiers('edit-1', changed);
  h.cart.getState().setLineModifiers('edit-2', changed);
  assert.equal(h.cart.getState().lines[0].orderItemId, '1');
  assert.equal(h.cart.getState().lines[0].excludedIngredientIds[0], 'lemon');
  assert.equal(h.cart.getState().lines[1], locked);
});

test('a sized configurable dish picks its size in the modifier picker; only a new cart line may change it', () => {
  const h = harness();
  const small = { id: 'small', name: 'S', price: '100', sortOrder: 0 }, large = { id: 'large', name: 'L', price: '150', sortOrder: 1 };
  const latte = { ...dish, id: 'latte', hasModifiers: true, variants: [small, large] };
  h.render(); h.replace(latte); h.render();
  assert.equal(h.modifierPicker().line.variant, undefined);
  h.modifierPicker().onConfirm({ modifierSelections: [] }, large, 1);
  const added = h.cart.getState().lines.find(line => line.dish.id === 'latte');
  assert.equal(added.variant, large);
  h.cart.getState().setLineModifiers(h.cartModule.cartLineKey(added), { modifierSelections: [] }, small);
  assert.equal(h.cart.getState().lines.find(line => line.dish.id === 'latte').variant, small);
  h.cart.getState().replaceLines([{ lineId: 'edit-1', orderItemId: '1', dish: latte, variant: large, quantity: 1 }]);
  h.cart.getState().setLineModifiers('edit-1', { modifierSelections: [] }, small);
  assert.equal(h.cart.getState().lines[0].variant, large);
});

test('sizes picked together go to the cart at once, and never more than the stock', () => {
  const small = { id: 'small', name: 'S', price: '100', stock: 3 }, large = { id: 'large', name: 'L', price: '150' };
  const juice = { ...dish, id: 'juice', name: 'Juice', trackInventory: true, variants: [small, large] };
  const added = h => Array.from(h.cart.getState().lines.filter(line => line.dish.id === 'juice'), line => line.variant.name + line.quantity).join();
  const h = harness();
  h.render(); h.replace(juice); h.render();
  assert.equal(h.find('VariantPickerSheet'), undefined);
  h.find('VariantQuantitySheet').onAdd([{ variant: small, quantity: 2 }, { variant: large, quantity: 4 }]);
  h.render();
  assert.equal(h.find('VariantQuantitySheet').dish, null);
  assert.equal(added(h), 'S2,L4');
  assert.equal(h.notices.at(-1).message, 'Juice · S ×2, L ×4 добавлено');
  h.replace(juice); h.render();
  assert.equal(h.find('VariantQuantitySheet').inCart.small, 2);
  h.find('VariantQuantitySheet').onAdd([{ variant: large, quantity: 1 }, { variant: small, quantity: 2 }]);
  h.render();
  assert.equal(h.notices.at(-1).message, 'Недостаточно на складе. Остаток: 3');
  assert.equal(added(h), 'S2,L4', 'nothing of the choice is added by halves');
  assert.equal(h.find('VariantQuantitySheet').dish, juice, 'the choice stays on screen');
  h.find('VariantQuantitySheet').onAdd([{ variant: small, quantity: 1 }]);
  assert.equal(added(h), 'S3,L4');
});

test('a rejected dish is replaced by one size and one portion', () => {
  const small = { id: 'small', name: 'S', price: '100' };
  const juice = { ...dish, id: 'juice', variants: [small] }, coffee = { ...dish, id: 'coffee', hasModifiers: true };
  for (const pos of [undefined, { render: () => null, onDone() {} }]) {
    const h = harness();
    h.replacement.target = { orderId: 'order-a', table: first, item: { id: 'rejected-a', dishNameSnapshot: 'Tea' } };
    let menu;
    const host = pos && { ...pos, render: api => { menu = api; return null; } };
    const pick = item => { if (host) menu.addDish(item); else h.replace(item); h.render(host); };
    h.render(host); pick(coffee);
    assert.equal(h.modifierPicker().portions, false);
    h.modifierPicker().onClose(); h.render(host);
    pick(juice);
    assert.equal(h.find(host ? 'PosVariants' : 'VariantQuantitySheet'), undefined);
    const sheet = h.find(host ? 'PosOneVariant' : 'VariantPickerSheet');
    assert.equal(sheet.dish, juice);
    (sheet.onPick ?? sheet.onAdd)(small);
    assert.equal(h.requests[0].kind, 'replace');
    assert.equal(h.requests[0].payload.line.variant, small);
    assert.equal(h.requests[0].payload.line.quantity, 1);
  }
});

test('same-frame submit runs once and late response only clears the submitted table', async () => {
  const h = harness(); h.render(); h.submit(); h.submit();
  assert.equal(h.requests.length, 1);
  assert.equal(h.requests[0].payload.tableId, first.id);
  h.cart.getState().selectTable(second); h.cart.getState().add(dish);
  const next = h.cart.getState().lines;
  h.requests[0].resolve({ id: 'created-a' }); await flush();
  assert.equal(h.cart.getState().lines, next);
  assert.equal(h.cart.getState().tableId, second.id);
  assert.equal(h.cart.getState().pendingTables[first.id], undefined);
  assert.equal(h.navigations.length, 0);
});

test('manual delivery requires only dishes and isolates its checkout from table drafts', async () => {
  const h = harness({ deliveryAllowed: true, roundOrderTotal: true });
  const { NEW_DELIVERY_CART, orderCartDestination, cartTotals } = h.cartModule;
  const tableLines = h.cart.getState().lines;
  h.cart.getState().selectTable(NEW_DELIVERY_CART); h.cart.getState().add(dish);
  h.render();
  assert.equal(h.cartSheet().delivery, true);
  assert.equal(h.cartSheet().roundTotal, true);
  assert.equal(h.cartSheet().customerFields, undefined);
  h.submit();
  assert.deepEqual({ ...h.requests[0].payload.delivery }, { type: 'delivery' });
  assert.equal(h.requests[0].payload.tableId, undefined);
  h.requests[0].reject(new Error('Таймаут')); await flush(); h.render();
  assert.ok(h.notices.some(notice => notice.message === 'Таймаут'));
  h.submit();
  assert.equal(h.requests[1].payload.idempotencyKey, h.requests[0].payload.idempotencyKey);
  h.requests[1].resolve({ id: 'delivery-order' }); await flush();
  assert.equal(h.cart.getState().tableId, null);
  h.cart.getState().selectTable(first);
  assert.equal(h.cart.getState().lines, tableLines);
  assert.ok(h.notices.some(notice => notice.message === 'Заказ создан'));

  const serviceTable = { id: 'service-table', number: 0 };
  const firstDelivery = orderCartDestination({ id: 'delivery-a', source: 'delivery', table: serviceTable });
  const secondDelivery = orderCartDestination({ id: 'delivery-b', source: 'delivery', table: serviceTable });
  assert.notEqual(firstDelivery.id, secondDelivery.id);
  const rounded = cartTotals([{ dish: { ...dish, price: '10.60' }, quantity: 1 }], true);
  assert.equal(rounded.total, 10);
  assert.equal(rounded.rounding, 0.6);
});

test('submission captures fresh store state and completes after the menu unmounts', async () => {
  const h = harness(); h.render(); h.cart.getState().add(dish); h.submit(); h.unmount();
  assert.equal(h.requests[0].payload.lines[0].quantity, 2);
  h.requests[0].resolve({ id: 'created-a' }); await flush();
  assert.equal(h.cart.getState().lines.length, 0);
  assert.equal(h.cart.getState().activeOrderId, 'created-a');
  assert.equal(h.cart.getState().pendingTables[first.id], undefined);
  assert.equal(h.navigations.length, 0);
});

test('a late previous-session completion never touches a newer same-account draft', async () => {
  const h = harness(); h.render(); h.submit();
  h.cart.getState().resetAll(); h.cart.getState().selectTable(first); h.cart.getState().add(dish);
  const next = h.cart.getState().lines;
  h.requests[0].resolve({ id: 'previous-order' }); await flush();
  assert.equal(h.cart.getState().lines, next);
  assert.equal(h.cart.getState().activeOrderId, null);
  assert.equal(h.navigations.length, 0);
});

test('replacement suppresses duplicate press and does not clear a newer replacement target', async () => {
  const h = harness();
  h.replacement.target = { orderId: 'order-a', table: first, item: { id: 'rejected-a', dishNameSnapshot: 'Tea' } };
  h.render(); h.replace(); h.replace();
  assert.equal(h.requests.length, 1);
  const next = { orderId: 'order-b', table: second, item: { id: 'rejected-b', dishNameSnapshot: 'Coffee' } };
  h.replacement.target = next;
  h.requests[0].resolve({ id: 'order-a' }); await flush();
  assert.equal(h.replacement.target, next);
  assert.equal(h.navigations.length, 0);
});

test('switching a table draft to delivery keeps its dishes without customer fields', async () => {
  const h = harness({ deliveryAllowed: true });
  const lines = h.cart.getState().lines;
  h.render();
  h.cartSheet().typeControl.props.onChange('delivery');
  h.render();
  h.submit();
  const { delivery, tableId } = h.requests[0].payload;
  assert.equal(tableId, undefined);
  assert.deepEqual({ ...delivery }, { type: 'delivery' });
  assert.equal(h.cart.getState().lines, lines);
  h.requests[0].resolve({ id: 'delivery-order' });
  await flush();
});

const plain = value => JSON.parse(JSON.stringify(value));

test('a new or an edited order opens the list of orders, added dishes open their order', async () => {
  const LIST = ['Orders', { screen: 'OrdersList', pop: true }];
  const created = harness(); created.render(); created.submit();
  created.requests[0].resolve({ id: 'created-a' }); await flush();
  assert.deepEqual(plain(created.navigations), [LIST]);

  const added = harness({ orders: [{ id: 'order-a', items: [], table: first }] });
  added.cart.getState().selectTable(first, 'order-a'); added.cart.getState().add(dish);
  added.render(); assert.equal(added.label(), 'Добавить к заказу');
  added.submit();
  added.requests[0].resolve({ id: 'order-a' }); await flush();
  assert.equal(added.requests[0].kind, 'add');
  assert.deepEqual(plain(added.navigations), [['Orders', { screen: 'OrderDetail', params: { orderId: 'order-a' } }]]);

  const edited = harness({ orders: [{ id: 'order-a', items: [], table: first }] });
  edited.cart.getState().startEditing(first, { id: 'order-a', orderNumber: '1' }, [{ dish, quantity: 1, orderItemId: 'one', lineId: 'edit-one' }]);
  edited.render(); edited.submit();
  assert.equal(edited.requests[0].kind, 'edit');
  assert.equal(edited.requests[0].payload.lines[0].orderItemId, 'one');
  edited.requests[0].resolve({ id: 'order-a' }); await flush();
  assert.deepEqual(plain(edited.navigations), [LIST]);
});

test('a table opened with unsent dishes of its order shows the cart', () => {
  const h = harness();
  h.render(); assert.equal(h.cartSheet().visible, false);
  h.terminal.cartRequested = true;
  h.render(); h.render();
  assert.equal(h.cartSheet().visible, true);
  assert.equal(h.terminal.cartRequested, false);
});

test('«В зале» returns the draft of a delivery to its table, and asks for a table when that one is taken', () => {
  const h = harness({ deliveryAllowed: true });
  const { NEW_DELIVERY_CART } = h.cartModule;
  h.render(); h.cartSheet().typeControl.props.onChange('delivery');
  assert.equal(h.cart.getState().tableId, NEW_DELIVERY_CART.id);
  h.render(); h.cartSheet().typeControl.props.onChange('dine_in'); h.render();
  assert.equal(h.cart.getState().tableId, first.id);
  assert.equal(h.cart.getState().lines.length, 1);
  assert.equal(h.tablePicker().visible, false);

  h.cart.getState().moveDraftTo(second);
  h.render(); h.cartSheet().typeControl.props.onChange('delivery');
  h.render(); h.cartSheet().typeControl.props.onChange('dine_in'); h.render();
  assert.deepEqual(h.returned, [first.id, second.id]);
  assert.equal(h.tablePicker().visible, true);
  assert.equal(h.tablePicker().newOrderOnly, true);
});

test('the send button names the kitchen for any cart with kitchen dishes, then the bar or the own workshop', () => {
  const label = stations => { const h = harness({ stations }); h.render(); return h.label(); };
  assert.equal(label({ hasPrep: true, kitchen: true, bar: true, multipleOrCustom: true }), 'Отправить на кухню');
  assert.equal(label({ hasPrep: true, kitchen: false, bar: true, multipleOrCustom: false }), 'Отправить в бар');
  assert.equal(label({ hasPrep: true, kitchen: false, bar: false, multipleOrCustom: true }), 'Отправить на приготовление');
  assert.equal(label({ hasPrep: false, kitchen: false, bar: false, multipleOrCustom: false }), 'Добавить в заказ');
});

test('the wide cash desk draws the menu itself, sends the same order and gets its own screen of sizes', async () => {
  const h = harness();
  const sent = [];
  let menu;
  const pos = { render: api => { menu = api; return React.createElement('Till'); }, onDone: mode => sent.push(mode) };
  h.render(pos);
  assert.equal(h.cartSheet(), undefined, 'no cart sheet and no phone header beside the till');
  assert.equal(menu.submitLabel, 'Отправить на кухню');
  menu.addDish(dish);
  h.render(pos);
  assert.equal(menu.quantities[dish.id], 2);
  assert.equal(h.notices.length, 0, 'the order beside the menu shows the dish, there is no toast');
  const sized = { ...dish, id: 'sized', variants: [{ id: 'small', name: 'S', price: '10', sortOrder: 0 }] };
  menu.addDish(sized);
  assert.equal(h.find('PosVariants').dish, null);
  h.render(pos);
  assert.equal(h.find('PosVariants').dish.id, 'sized');
  menu.submit();
  h.requests[0].resolve({ id: 'created' });
  await flush();
  assert.deepEqual(sent, ['create']);
  assert.equal(h.navigations.length, 0, 'the till goes to its board by itself');
});

test('dishes added to an open order leave it on the screen of the wide cash desk', async () => {
  const h = harness();
  const sent = [];
  let menu;
  const pos = { render: api => { menu = api; return null; }, onDone: mode => sent.push(mode) };
  h.cart.getState().clear();
  h.cart.getState().selectTable(first, 'order-active');
  h.cart.getState().add(dish);
  h.orders.push({ id: 'order-active', source: 'pos', items: [] });
  h.render(pos);
  assert.equal(menu.submitLabel, 'Добавить к заказу');
  menu.submit();
  assert.equal(h.requests[0].payload.orderId, 'order-active');
  h.requests[0].resolve({ id: 'order-active' });
  await flush();
  assert.deepEqual(sent, []);
  assert.equal(h.cart.getState().activeOrderId, 'order-active');
  assert.equal(h.cart.getState().lines.length, 0);
});

test('a named order table keeps its name and hall in the terminal title', () => {
  const { orderLocation } = load('src/screens/waiter/orderRules.ts', {
    '@/lib/order-permissions': {},
    '@/utils/format': { hallSuffix: table => table.hall?.name ? ' · ' + table.hall.name : '' },
  });
  assert.equal(orderLocation({ table: { number: 6, name: 'У окна', hall: { name: 'Зал' } } }), 'У окна · Зал');
  assert.equal(orderLocation({ table: { number: 6 } }, () => 'Столдун аты'), 'Столдун аты 6');
});
