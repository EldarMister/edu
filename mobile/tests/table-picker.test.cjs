// screens/waiter/TablePickerSheet against PWA WaiterApp pickMenuTable / confirmMoveCart / returnDraftToTable.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const React = require('react');
const { nativeThemeModules } = require('./helpers/native-theme.cjs');

function load(file, modules) {
  const { outputText } = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
  });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', outputText)((name) => {
    assert.ok(name in modules, `Unexpected dependency ${name}`);
    return modules[name];
  }, module, module.exports);
  return module.exports;
}

const dish = { id: 'tea', name: 'Чай', price: '100', variants: [] };
const table = (id, number, occupiedBy = null) => ({ id, number, status: occupiedBy ? 'occupied' : 'free', occupiedBy });
const halls = [{ id: 'hall', name: 'Зал', tables: [table('a', 1), table('b', 2), table('c', 3), table('d', 4, { id: 'other', name: 'Асан' })] }];

function harness({ orders = [], props = {} } = {}) {
  const { useCart, NEW_DELIVERY_CART } = load('src/store/cart.ts', { zustand: require('zustand'),
    '@/utils/format': { dishUnitPrice: Number }, '@/utils/set': { calcSetPrice: Number } });
  const store = (selector) => selector(useCart.getState());
  store.getState = useCart.getState;
  const cells = [];
  let cursor = 0, tree, closed = 0;
  const hooks = { ...React,
    useState(initial) { const cell = cells[cursor++] ??= { value: initial }; return [cell.value, (value) => { cell.value = value; }]; },
    useRef(initial) { return (cells[cursor++] ??= { value: { current: initial } }).value; },
    useMemo: (factory) => factory(),
  };
  const native = { StyleSheet: { create: (value) => value }, View: 'View', ScrollView: 'ScrollView', useWindowDimensions: () => ({ width: 390, height: 844 }) };
  const notices = [];
  const { TablePickerSheet, useReturnDraft } = load('src/screens/waiter/TablePickerSheet.tsx', {
    react: hooks, 'react-native': native, ...nativeThemeModules(native),
    './orderRules': { isOffsite: (source) => source === 'delivery' || source === 'pickup' },
    '@/components/typography': { Text: 'Text' }, '@/components/BottomSheet': { BottomSheet: 'BottomSheet', SheetScrollView: 'SheetScrollView' },
    '@/components/FastPressable': { FastPressable: 'FastPressable' }, '@/components/ui': { Button: 'Button', DialogNote: 'DialogNote' }, '@/theme/pos': { usePosPalette: () => null },
    '@/theme/status': { TABLE_STATUS: { free: { dot: 'green' } }, waiterTableStatus: () => 'free' },
    '@/services/api/waiter': { useActiveOrders: () => ({ data: orders }), useHalls: () => ({ data: halls }) },
    '@/services/api/settings': { usePublicSettings: () => ({ data: { useFloorPlan: false } }) },
    '@/store/auth': { useAuth: (selector) => selector({ user: { id: 'me', role: 'WAITER' } }) },
    '@/hooks/useTerminalRoles': { useSeesAllOrders: () => false },
    '@/store/cart': { useCart: store }, './WaiterTablesGrid': { WaiterTablesGrid: 'WaiterTablesGrid' },
    '@/store/notifications': { useNotifications: (selector) => selector({ push: ({ message }) => notices.push(message) }) },
  });
  const all = (node) => !node || typeof node !== 'object' ? [] : Array.isArray(node) ? node.flatMap(all) : [node, ...all(node.props?.children), ...all(node.props?.footer)];
  const cart = useCart.getState();
  cart.selectTable({ id: 'a', number: 1 }); cart.add(dish);
  return { useCart, NEW_DELIVERY_CART, useReturnDraft, notices,
    get closed() { return closed; },
    render() { cursor = 0; tree = TablePickerSheet({ visible: true, onClose: () => { closed++; }, ...props }); },
    pick(number) {
      all(tree).filter((node) => node.type === 'FastPressable').find((node) => all(node).some(({ props: own }) => own?.children === number)).props.onPress();
    },
    sheets() { return all(tree).filter((node) => node.type === 'BottomSheet').map((node) => node.props); },
    press(title) { all(tree).find((node) => node.type === 'Button' && node.props.title === title).props.onPress(); },
  };
}

test('a filled cart asks before it moves, in a window of its own after the picker has closed', () => {
  const h = harness();
  h.render(); h.pick(2); h.render();
  assert.equal(h.closed, 1);
  assert.equal(h.useCart.getState().tableId, 'a');
  assert.equal(h.sheets()[1].visible, false);
  h.sheets()[0].onDismiss(); h.render();
  assert.equal(h.sheets()[1].visible, true);
  h.press('Отмена'); h.render();
  assert.deepEqual([h.sheets()[1].visible, h.useCart.getState().tableId], [false, 'a']);

  h.pick(2); h.sheets()[0].onDismiss(); h.render(); h.press('Перенести'); h.render();
  assert.equal(h.sheets()[1].visible, false);
  assert.deepEqual([h.useCart.getState().tableId, h.useCart.getState().lines.length], ['b', 1]);
});

test('an empty cart changes the table at once, a table of another waiter is refused', () => {
  const h = harness({ orders: [{ id: 'order-c', table: { id: 'c' } }] });
  h.useCart.getState().clear();
  h.render(); h.pick(4);
  assert.deepEqual([h.closed, h.notices], [0, ['Этот стол занят другим официантом: Асан']]);
  h.pick(3);
  assert.deepEqual([h.closed, h.useCart.getState().tableId, h.useCart.getState().activeOrderId], [1, 'c', 'order-c']);
});

test('the draft of a delivery goes back only to a table without orders, drafts and other waiters', () => {
  const h = harness({ orders: [{ id: 'order-c', table: { id: 'c' } }, { id: 'delivery', source: 'delivery', table: { id: 'a' } }], props: { newOrderOnly: true } });
  const cart = h.useCart.getState();
  cart.selectTable({ id: 'b', number: 2 }); cart.add(dish);
  cart.selectTable({ id: 'a', number: 1 }); cart.moveDraftTo(h.NEW_DELIVERY_CART);
  h.render();
  for (const number of [2, 3, 4]) h.pick(number);
  assert.deepEqual([h.closed, h.notices.length, h.useCart.getState().tableId], [0, 3, h.NEW_DELIVERY_CART.id]);
  h.pick(1);
  assert.deepEqual([h.closed, h.useCart.getState().tableId, h.useCart.getState().lines.length, h.useCart.getState().hallName], [1, 'a', 1, 'Зал']);
  assert.equal(h.useReturnDraft()('gone'), false);
  assert.equal(h.notices.length, 3);
});
