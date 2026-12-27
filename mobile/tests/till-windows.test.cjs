// Windows of the cash desk against the PWA: CashShiftScreen, LeaveFormQuestion, the choices drawn as tiles and
// pos/PosReplaceDish.
const assert = require('node:assert/strict');
const test = require('node:test');
const React = require('react');
const { createScreen, load } = require('./helpers/screen.cjs');
const { appModules } = require('./helpers/opaque.cjs');

const palette = new Proxy({}, { get: (_, name) => String(name) });
const inkTile = { Tile: 'Tile', Choice: 'Choice', PosRow: 'PosRow', DialogList: 'DialogList', dialogListTile: {} };

function harness(sources, { width = 1280, height = 800, wide = true, known = {} } = {}) {
  const screen = createScreen();
  const surface = wide ? palette : null, dialogs = React.createContext(wide);
  const modules = appModules({ ...screen.hooks, useContext: (context) => context === dialogs ? wide : undefined }, {
    'react-native': { StyleSheet: { create: (value) => value }, useWindowDimensions: () => ({ width, height }), BackHandler: {} },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ bottom: 0 }) },
    'react-native-reanimated': { __esModule: true, default: { View: 'AnimatedView' }, useAnimatedStyle: () => ({}), useReducedMotion: () => true, useSharedValue: (value) => ({ value }) },
    '@/theme/pos': { usePos: () => palette, usePosPalette: () => surface, posLayout: {}, POS_DISH_TONES: ['blue', 'green'] },
    '@/theme/runtime': { TillDialogsContext: dialogs },
    '@/theme': { colors: {}, spacing: {}, fontSize: {}, radius: {}, useTillBlock: () => surface },
    '@/screens/waiter/pos/PosParts': inkTile, './pos/PosParts': inkTile,
    ...known,
  }, { '@/utils/format': 'src/utils/format.ts', './paymentAmounts': 'src/screens/waiter/paymentAmounts.ts', ...sources }, width);
  const pressable = (label) => screen.all().filter(({ type }) => type === 'FastPressable' || type === 'Button' || type === 'Tile')
    .find((node) => node.props.accessibilityLabel === label || screen.text(node) === label);
  return { ...screen, modules, pressable, press: (...labels) => labels.forEach((label) => screen.act(pressable(label))) };
}

function shift({ current = null, staff = true, height, fail, till = true } = {}) {
  const posted = [], closed = [], alerts = [];
  const h = harness({
    './components': 'src/features/finance/components.tsx', '@/screens/waiter/CashShiftScreen': 'src/screens/waiter/CashShiftScreen.tsx',
    './PaymentKeypad': 'src/screens/waiter/PaymentKeypad.tsx', '@/screens/waiter/LeaveFormQuestion': 'src/screens/waiter/LeaveFormQuestion.tsx',
  }, { height, known: {
    axios: { isAxiosError: (error) => !!error.response }, '@tanstack/react-query': { useQueryClient: () => ({ invalidateQueries: async () => {} }), useQuery: () => ({}) },
    '@/lib/api': { apiError: (error) => error.message, api: { post: async (...args) => { if (fail) throw fail; posted.push(args); } } },
    '@/hooks/usePermissions': { usePermissions: () => ({ canAction: () => staff }) },
    '@/features/cash-shifts/state': { useCashShift: () => ({ data: { registers: [{ id: 'a' }, { id: 'b' }] } }), cashRegisterName: () => 'Бар' },
    '@/components/EditorNavigationGuard': { useEditorDirty: () => ({ markSaved() {}, confirmClose() {} }) },
    '@/components/typography': { Text: 'Text', TextInput: 'TextInput', Alert: { alert: (...args) => alerts.push(args) } },
    '@/store/notifications': { useNotifications: (select) => select({ push() {} }) },
    './api': { shiftEndpoint: '/admin/shifts', cashShiftKey: ['shift'], financeKey: ['finance'] }, './format': { financeMoney: String },
  } });
  h.show(load('src/features/finance/CashShifts.tsx', h.modules).CashShiftForm, { till, current, endpoint: '/cash-shifts', onClose: () => closed.push(true) });
  return { ...h, posted, closed, alerts, async settle() { await new Promise((resolve) => setImmediate(resolve)); h.draw(); },
    sheets: () => h.all().filter(({ type }) => type === 'BottomSheet').map(({ props }) => props) };
}

test('a cash shift opens on the whole screen: «Размена нет» is one touch, the keys type the sum', async () => {
  const s = shift();
  assert.equal(s.sheets()[0].title, 'Открытие кассовой смены · Бар');
  assert.equal(s.sheets()[0].fullScreen, true);
  assert.equal(s.pressable('Открыть смену').props.disabled, true);
  s.press('Размена нет');
  assert.equal(s.all().find(({ type }) => type === 'TextInput').props.value, '0');
  s.press('7', '5', '.', '5');
  assert.equal(s.all().find(({ type }) => type === 'TextInput').props.value, '75.5');
  s.press('Открыть смену');
  await s.settle();
  assert.deepEqual(s.posted, [['/cash-shifts/open', { amount: 75.5 }]]);
  assert.equal(s.closed.length, 1);
});

test('closing a shift says what is missing while the cash is typed in', async () => {
  const s = shift({ current: { id: 'shift', expectedAmount: '1000' } });
  assert.match(s.content(), /По расчёту в кассе.*Разница\|?—/);
  s.press('9', '5', '0');
  assert.match(s.content(), /Недостача\|?50 с/);
  s.press('Очистить сумму', '1', '2', '0', '0');
  assert.match(s.content(), /Излишек\|?200 с/);
  s.press('По расчёту');
  assert.match(s.content(), /Разница\|?0 с/);
  s.all().find(({ type }) => type === 'Toggle').props.onChange(true);
  s.draw();
  s.press('Закрыть смену');
  await s.settle();
  assert.deepEqual(s.posted, [['/cash-shifts/close', { amount: 1000, shiftId: 'shift', expectedAmount: '1000', closingComment: undefined, closeEmployeeShifts: true }]]);
});

test('leaving a started form asks in a window of the till; an error keeps the sum', async () => {
  const s = shift({ fail: Object.assign(new Error('Нет сети'), {}) });
  s.press('Отмена');
  assert.equal(s.closed.length, 1, 'nothing was typed, so nothing is asked');
  s.press('5', 'Открыть смену');
  await s.settle();
  assert.match(s.content(), /Нет сети/);
  s.press('Отмена');
  const question = () => s.sheets().find(({ title }) => title === 'Закрыть форму без сохранения?');
  assert.ok(question());
  assert.deepEqual(s.alerts, []);
  question().onClose(); s.draw();
  assert.equal(question(), undefined);
  assert.equal(s.closed.length, 1);
  s.press('Отмена', 'Закрыть');
  assert.equal(s.closed.length, 2);
});

test('a phone and a screen too low for the keypad keep the short form', () => {
  for (const options of [{ height: 390 }, { till: false }]) {
    const s = shift(options);
    assert.equal(s.sheets()[0].fullScreen, undefined);
    assert.equal(s.pressable('Размена нет'), undefined);
    assert.ok(s.pressable('Открыть'));
  }
});

test('a reason is a tile on the till and a radio card on a phone', () => {
  for (const wide of [true, false]) {
    const picked = [], h = harness({}, { wide });
    h.show(load('src/screens/waiter/ReasonList.tsx', h.modules).ReasonList, { reasons: ['Ошибка', 'Другое'], value: 'Ошибка', onChange: (value) => picked.push(value) });
    assert.equal(h.all().filter(({ type }) => type === (wide ? 'Tile' : 'FastPressable')).length, 2);
    h.press('Другое');
    assert.deepEqual(picked, ['Другое']);
  }
});

test('a dish of a set is replaced from the menu of the till: its categories, a search and a size', () => {
  const dish = (id, name, categoryId, extra) => ({ id, name, categoryId, price: '100', discountType: 'none', discountValue: '0', isAvailable: true, variants: [], ...extra });
  const dishes = [dish('tea', 'Чай', 'green'), dish('cola', 'Кола', 'drinks', { variants: [{ id: 'big', name: '1 л', price: '150' }] }), dish('soup', 'Суп', 'soups', { isAvailable: false })];
  const categories = [{ id: 'drinks', name: 'Напитки' }, { id: 'green', name: 'Чаи', parentId: 'drinks' }, { id: 'soups', name: 'Супы' }];
  const parts = { PagedGrid: ({ cells, label }) => React.createElement('Grid', { label }, cells.map(({ key, render }) => React.createElement(React.Fragment, { key }, render({}))) ), Tile: 'Tile', tileText: () => ({}) };
  const known = new Proxy(parts, { get: (own, name) => own[name] ?? String(name) });
  const h = harness({ './PosDish': 'src/screens/waiter/pos/PosDish.tsx', './posModel': 'src/screens/waiter/pos/posModel.ts' }, { known: { './PosParts': known } });
  const picked = [], back = [];
  h.show(load('src/screens/waiter/pos/PosReplaceDish.tsx', h.modules).PosReplaceDish, { instead: 'Морс', dishes, categories, onBack: () => back.push(true), onPick: (...args) => picked.push(args.map((part) => part?.id)) });
  const names = (label) => h.all().filter(({ type, props }) => type === 'Grid' && props.label === label).flatMap(({ children }) => children).map((node) => node.type === 'Tile' ? h.text(node) : '');
  assert.deepEqual(names('Категории'), ['Все блюда', 'Напитки', 'Чаи'], 'a category without anything to offer is left out');
  assert.deepEqual(names('Блюда').map((name) => name.slice(0, 4)), ['Чай1', 'Кола']);
  h.press('Чаи');
  assert.equal(names('Блюда').length, 1);
  h.act(h.all().find((node) => node.type === 'Tile' && h.text(node).startsWith('Чай1')));
  assert.deepEqual(picked, [['tea']]);
  h.act(h.all().find(({ props }) => props.label === 'Поиск блюда'));
  h.all().find(({ type }) => type === 'PosField').props.onChangeText('кол'); h.draw();
  h.act(h.all().find((node) => node.type === 'Tile' && h.text(node).startsWith('Кола')));
  const sizes = h.all().find(({ type }) => type === 'PosOneVariant').props;
  assert.equal(sizes.dish.id, 'cola');
  sizes.onPick(dishes[1].variants[0]); h.draw();
  assert.deepEqual(picked[1], ['cola', 'big']);
  h.press('Назад');
  assert.deepEqual(back, [], 'the first step back leaves the search');
  h.press('Назад');
  assert.deepEqual(back, [true]);
});
