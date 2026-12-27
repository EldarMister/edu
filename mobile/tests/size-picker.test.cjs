// The windows where a dish is put together (PWA PickSheet, VariantPickerSheet, ModifierPicker, pos/PosPick): several
// sizes and portions at once, never more than the stock, additions of a dish, on the phone and on the cash desk.
const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { nativeThemeModules } = require('./helpers/native-theme.cjs');
const { createScreen, load } = require('./helpers/screen.cjs');

const format = load('src/utils/format.ts');
const set = load('src/utils/set.ts', { './format': format });
const cart = load('src/store/cart.ts', { zustand: require('zustand'), '@/utils/format': format, '@/utils/set': set });
const { cartTotals, portionsLeft, useCart } = cart;
const dishModifiers = load('src/services/api/dishModifiers.ts', { '@tanstack/react-query': { queryOptions: (options) => options }, '@/lib/api': { api: {} } });

/** Renders function components with working state; native parts stay opaque nodes with their props. */
function screen({ till = false, configs = {} } = {}) {
  const { hooks, all, text, act, show, content } = createScreen();

  const native = { useWindowDimensions: () => ({ width: till ? 1280 : 390, height: 844 }), Image: 'Image', View: 'View', StyleSheet: { create: (x) => x } };
  const posTheme = load('src/theme/pos.tsx', { react: React, '@/store/terminalLock': {}, './runtime': { TillSurfaceContext: React.createContext(null) } });
  const shared = {
    react: hooks, 'react-native': native, ...nativeThemeModules(native),
    '@/theme/pos': { posLayout: posTheme.posLayout, usePos: () => posTheme.posDark, usePosPalette: () => till ? posTheme.posDark : null },
    '@/components/BottomSheet': { BottomSheet: 'BottomSheet', SheetScrollView: 'SheetScrollView' },
    '@/components/FastPressable': { FastPressable: 'FastPressable' }, '@/components/NumberTicker': { NumberTicker: 'NumberTicker' },
    '@/components/PwaIcon': { PwaIcon: 'PwaIcon' }, '@/components/typography': { Text: 'Text' }, '@/components/ui': { Button: 'Button', RoundBtn: 'RoundBtn' },
    '@/lib/i18n': { useT: () => (value) => value }, '@/lib/api': { apiError: (error) => error.message },
    '@/store/cart': cart, '@/utils/format': format, '@/services/api/dishModifiers': dishModifiers,
    '@/screens/admin/menuImage': { resolveApiImage: (value) => value },
    '@tanstack/react-query': { useQuery: ({ queryKey, enabled }) => {
      const data = enabled ? configs[queryKey[3] ?? queryKey[1]] : undefined;
      return { data, isPending: !data, isFetching: false, isError: false };
    } },
  };
  const PickSheet = load('src/screens/waiter/PickSheet.tsx', shared);
  const VariantPickerSheet = load('src/screens/waiter/VariantPickerSheet.tsx', { ...shared, './PickSheet': PickSheet });
  const PosParts = { PosDialog: 'PosDialog', TileGrid: 'TileGrid', Tile: 'Tile' };
  const PosPick = load('src/screens/waiter/pos/PosPick.tsx', { ...shared, './PosParts': PosParts });
  const PosVariants = load('src/screens/waiter/pos/PosVariants.tsx', { ...shared, '../PickSheet': PickSheet, '../VariantPickerSheet': VariantPickerSheet,
    './PosParts': PosParts, './PosPick': PosPick });
  const { ModifierPickerSheet } = load('src/screens/waiter/ModifierPickerSheet.tsx', { ...shared, './PickSheet': PickSheet,
    './VariantPickerSheet': VariantPickerSheet, './pos/PosParts': PosParts, './pos/PosPick': PosPick });

  /** The touch area of a size or an addition: the one with its name. */
  const line = (name) => all().find((node) => node.type === 'FastPressable' && node.props.accessibilityState?.selected !== undefined
    && all(node.children).some((child) => child.type === 'Text' && text(child) === name));
  const counter = (name, kind) => all().find((node) => till ? node.type === 'FastPressable' && node.props.accessibilityLabel === `${kind === 'inc' ? 'Увеличить' : 'Уменьшить'} количество${name === 'Порций' ? '' : `: ${name}`}`
    : node.type === 'RoundBtn' && node.props.kind === kind && node.props.label.endsWith(`: ${name}`));
  const confirm = () => till ? all().find((node) => node.type === 'Tile' && node.props.kind === 'green') : all().find((node) => node.type === 'Button' && node.props.title !== 'Повторить');
  return { VariantQuantitySheet: VariantPickerSheet.VariantQuantitySheet, VariantPickerSheet: VariantPickerSheet.VariantPickerSheet, ...PosVariants, ModifierPickerSheet,
    show,
    sheet: () => all().find(({ type }) => type === 'BottomSheet' || type === 'PosDialog'),
    row: (name) => { const node = line(name); return { off: node.props.disabled, picked: node.props.accessibilityState.selected, text: text(node) }; },
    tap: (name) => act(line(name)), inc: (name) => act(counter(name, 'inc')), dec: (name) => act(counter(name, 'dec')),
    counter, button: () => ({ title: text(confirm()), off: !!confirm().props.disabled }), press: () => act(confirm()),
    text: content,
    total: () => all().find(({ type }) => type === 'NumberTicker')?.props.value,
  };
}

const sizes = [{ id: 'small', name: 'Маленькая', price: '395' }, { id: 'medium', name: 'Средняя', price: '495', stock: 3 }, { id: 'large', name: 'Большая', price: '595', stock: 0 }];
const pizza = { id: 'pizza', name: 'Пицца', price: '395', discountType: 'none', discountValue: '0', trackInventory: true, variants: sizes };
const picksOf = (picks) => picks.map(({ variant, quantity }) => `${variant.name} ×${quantity}`).join(', ');

test('several portions of a size are added at once and join the ones already picked, guest by guest', () => {
  const store = useCart.getState();
  store.selectTable({ id: 'sizes', number: 1 });
  store.add(pizza, sizes[0], undefined, undefined, 3);
  store.add(pizza, sizes[1], undefined, undefined, 2);
  store.add(pizza, sizes[0]);
  assert.equal(useCart.getState().lines.map((line) => `${line.variant.name}×${line.quantity}`).join(', '), 'Маленькая×4, Средняя×2');
  assert.equal(cartTotals(useCart.getState().lines).total, 4 * 395 + 2 * 495);
  store.setGuestMode(true); store.setGuest(2);
  store.add(pizza, sizes[0], undefined, undefined, 2);
  store.add(pizza, sizes[0], undefined, undefined, 2);
  assert.deepEqual(useCart.getState().lines.map((line) => [line.guestNumber, line.quantity]), [[undefined, 4], [undefined, 2], [2, 4]]);
  store.setGuestMode(false); store.resetAll();
});

test('a size is offered up to its stock, and a group of one option at most is a single choice', () => {
  assert.equal(portionsLeft({ ...pizza }, { id: 'large', stock: 3 }), 3);
  assert.equal(portionsLeft({ ...pizza }, { id: 'large', stock: 2.6 }), 2);
  assert.equal(portionsLeft({ ...pizza }, { id: 'large', stock: -1 }), 0);
  assert.equal(portionsLeft({ ...pizza }, { id: 'large' }), undefined);
  assert.equal(portionsLeft({ ...pizza, trackInventory: false }, { id: 'large', stock: 0 }), undefined);
  const { isSingleChoice } = dishModifiers;
  assert.equal(isSingleChoice({ selectionMode: 'single', maxSelections: null }), true);
  assert.equal(isSingleChoice({ selectionMode: 'multiple', maxSelections: 1 }), true);
  assert.equal(isSingleChoice({ selectionMode: 'multiple', maxSelections: 4 }), false);
  assert.equal(isSingleChoice({ maxSelections: null }), false);
});

for (const till of [false, true]) {
  const where = till ? 'cash desk' : 'phone';

  test(`${where}: a touch picks a size, only a picked one shows its counter, and the stock is the limit`, () => {
    const added = [];
    const s = screen({ till });
    s.show(till ? s.PosVariants : s.VariantQuantitySheet, { dish: pizza, inCart: { small: 2 }, onClose() {}, onAdd: (picks) => added.push(picks) });
    for (const { name } of sizes) assert.equal(s.counter(name, 'inc'), undefined, `${name} has no − and + before it is picked`);
    assert.deepEqual(s.button(), { title: 'Добавить', off: true });
    assert.equal(s.row('Большая').off, true);
    assert.match(s.row('Большая').text, /Нет в наличии/);
    if (!till) assert.match(s.row('Маленькая').text, /В заказе: 2/);

    s.tap('Средняя');
    assert.equal(s.row('Средняя').picked, true);
    assert.equal(s.counter('Маленькая', 'inc'), undefined);
    s.inc('Средняя');
    assert.match(s.row('Средняя').text, /2 × 495 с = 990 с/);
    s.tap('Маленькая');
    assert.deepEqual(s.button(), { title: 'Добавить · 3 шт.', off: false });
    s.tap('Средняя');
    assert.equal(s.counter('Средняя', 'inc').props.disabled, true, 'three portions are all there is');
    assert.equal(s.row('Средняя').off, true);
    assert.match(s.row('Средняя').text, /Осталось: 3/);
    if (till) assert.match(s.text(), new RegExp(`Итого\\|?${format.money(1880)}`));
    else assert.equal(s.total(), 1880);

    s.dec('Маленькая');
    assert.equal(s.counter('Маленькая', 'inc'), undefined, 'the last portion taken back hides the counter');
    s.press();
    assert.equal(added.map(picksOf).join(), 'Средняя ×3');
  });

  test(`${where}: a window keeps its dish while it slides away and opens again with a clean choice`, () => {
    const s = screen({ till });
    const type = till ? s.PosVariants : s.VariantQuantitySheet;
    const props = { inCart: {}, onClose() {}, onAdd() {} };
    s.show(type, { ...props, dish: pizza });
    s.tap('Средняя');
    s.show(type, { ...props, dish: null });
    assert.equal(s.sheet().props.visible, false);
    assert.equal(s.row('Средняя').picked, true);
    s.sheet().props.onDismiss();
    s.show(type, { ...props, dish: null });
    assert.equal(s.sheet(), undefined);
    s.show(type, { ...props, dish: pizza });
    assert.equal(s.sheet().props.visible, true);
    assert.equal(s.row('Средняя').picked, false);
  });
}

test('a dish of a set and the replacement of a rejected dish take one size', () => {
  const added = [];
  const phone = screen();
  phone.show(phone.VariantPickerSheet, { dish: pizza, actionLabel: 'Заменить', onClose() {}, onAdd: ({ name }) => added.push(name) });
  assert.deepEqual(phone.button(), { title: 'Заменить', off: true });
  phone.tap('Маленькая'); phone.tap('Средняя'); phone.tap('Средняя');
  assert.equal(phone.row('Маленькая').picked, false);
  assert.equal(phone.row('Средняя').picked, true);
  assert.equal(phone.counter('Средняя', 'inc'), undefined);
  phone.press();
  const till = screen({ till: true });
  till.show(till.PosOneVariant, { dish: pizza, onClose() {}, onPick: ({ name }) => added.push(name) });
  assert.equal(till.row('Большая').off, true);
  till.tap('Маленькая');
  assert.deepEqual(added, ['Средняя', 'Маленькая']);
});

const steak = { id: 'steak', name: 'Стейк', price: '900', discountType: 'none', discountValue: '0', trackInventory: true, hasModifiers: true, allowIngredientExclusions: true,
  variants: [{ id: 'g200', name: '200 г', price: '900', stock: 2 }, { id: 'g300', name: '300 г', price: '1200' }] };
const option = (id, name, price = 0, maxQuantity = 1) => ({ id, name, price, maxQuantity });
const config = { excludableIngredients: [{ id: 'onion', name: 'Лук' }], groups: [
  { id: 'roast', name: 'Прожарка', selectionMode: 'single', minSelections: 1, maxSelections: 1, options: [option('rare', 'С кровью'), option('well', 'Полная')] },
  { id: 'side', name: 'Гарнир', selectionMode: 'multiple', minSelections: 0, maxSelections: 1, options: [option('fries', 'Картофель', 100), option('rice', 'Рис', 80)] },
  { id: 'sauce', name: 'Соусы', selectionMode: 'multiple', minSelections: 0, maxSelections: 3, options: [option('cheese', 'Сырный', 50, 2), option('hot', 'Острый', 40, 2)] },
] };

for (const till of [false, true]) {
  const where = till ? 'cash desk' : 'phone';

  test(`${where}: the button names what is still to be chosen, one-of groups replace, counted ones stop at their limits`, () => {
    const added = [];
    const s = screen({ till, configs: { g200: config, g300: config } });
    s.show(s.ModifierPickerSheet, { line: { dish: steak, quantity: 1 }, portions: true, onClose() {}, onConfirm: (...result) => added.push(result) });
    assert.deepEqual(s.button(), { title: 'Выберите размер', off: true });
    assert.equal(s.counter('Порций', 'inc'), undefined);
    s.tap('200 г');
    assert.deepEqual(s.button(), { title: 'Выберите: Прожарка', off: true });
    s.tap('С кровью'); s.tap('Полная');
    assert.equal(s.row('С кровью').picked, false);
    s.tap('Полная');
    assert.equal(s.row('Полная').picked, true, 'the only choice of a required group is not taken back');

    s.tap('Картофель'); s.tap('Рис');
    assert.equal(s.row('Картофель').picked, false, 'a group of one option replaces the choice');
    s.tap('Рис');
    assert.equal(s.row('Рис').picked, false, 'an optional choice is taken back by a second touch');
    s.tap('Картофель');
    assert.equal(s.counter('Картофель', 'inc'), undefined, 'an addition taken once has no counter');

    s.tap('Сырный'); s.inc('Сырный');
    assert.equal(s.counter('Сырный', 'inc').props.disabled, true, 'its own limit');
    s.tap('Острый');
    assert.equal(s.counter('Острый', 'inc').props.disabled, true, 'the limit of the group');
    s.dec('Острый');

    s.tap('Лук');
    assert.equal(s.row('Лук').picked, true);
    s.inc('Порций');
    assert.equal(s.counter('Порций', 'inc').props.disabled, true, 'two portions of 200 g are left');
    const total = 2 * (900 + 100 + 2 * 50);
    assert.deepEqual(s.button(), { title: till ? 'Добавить' : `Добавить · ${format.money(total)}`, off: false });
    s.press();
    const [[modifiers, variant, quantity]] = added;
    assert.deepEqual(modifiers.modifierSelections.map(({ optionId, quantity: count }) => [optionId, count]), [['well', 1], ['fries', 1], ['cheese', 2]]);
    assert.deepEqual(modifiers.excludedIngredientNames, ['Лук']);
    assert.deepEqual([variant.id, quantity], ['g200', 2]);
  });

  test(`${where}: an ordered line keeps its size and portions and is saved`, () => {
    const added = [];
    const s = screen({ till, configs: { g200: config } });
    const line = { dish: steak, variant: steak.variants[0], orderItemId: 'item', quantity: 3, modifierSelections: [{ optionId: 'well', name: 'Полная', quantity: 1, price: 0 }] };
    s.show(s.ModifierPickerSheet, { line, editing: true, onClose() {}, onConfirm: (...result) => added.push(result) });
    assert.match(s.text(), /Размер: 200 г/);
    assert.doesNotMatch(s.text(), /300 г/);
    assert.equal(s.counter('Порций', 'inc'), undefined);
    if (!till) assert.equal(s.total(), 2700);
    assert.deepEqual(s.button(), { title: 'Сохранить', off: false });
    s.press();
    assert.equal(added[0][1], line.variant);
  });
}

test('every word of the windows is in the Kyrgyz dictionary', () => {
  const { translate } = load('src/lib/i18n.ts', { '@/store/locale': {} });
  for (const word of ['Выберите размер', 'Выберите размер и количество', 'Выбор варианта', 'Выберите размер и добавки', 'Выберите размер, чтобы настроить добавки.',
    'Нет в наличии', 'Осталось', 'В заказе', 'шт.', 'Порций', 'Итого', 'Добавить', 'Сохранить', 'Отменить', 'Заменить', 'Выберите', 'Размер', 'Модификаторы', 'модификаторы',
    'По желанию', 'Не менее', 'не более', 'Выберите один вариант', 'Нет доступных модификаторов', 'Загружаем добавки…', 'Убрать из блюда', 'Повторить',
    'Уменьшить количество', 'Увеличить количество', 'Закрыть', 'добавлено']) assert.notEqual(translate(word, 'ky'), word, word);
});

test('what a set chooses at once is picked when a dish is new, and only then', () => {
  const option = (id, extra) => ({ id, name: id, price: 10, maxQuantity: 1, isDefault: true, ...extra });
  const groups = [
    { id: 'milk', name: 'Молоко', minSelections: 1, maxSelections: 1, options: [option('oat', { replacesIngredientId: 'cow' }), option('soy', { isDefault: false })] },
    { id: 'extra', name: 'Добавки', minSelections: 0, maxSelections: 3, options: [option('almond', { replacesIngredientId: 'cow' }), option('syrup')] },
  ];
  assert.deepEqual(dishModifiers.defaultSelections(groups), { oat: 1, syrup: 1 }, 'an ingredient is replaced only once');
  const dish = { id: 'latte', name: 'Латте', price: '200', discountType: 'none', discountValue: '0', variants: [], hasModifiers: true };
  for (const till of [false, true]) {
    const s = screen({ till, configs: { latte: { groups, excludableIngredients: [] } } }), added = [];
    s.show(s.ModifierPickerSheet, { line: { dish, quantity: 1 }, portions: true, onClose() {}, onConfirm: ({ modifierSelections }) => added.push(modifierSelections.map(({ optionId }) => optionId)) });
    s.press();
    s.tap('syrup');
    s.press();
    s.show(s.ModifierPickerSheet, { key: 'saved', line: { dish, quantity: 1, modifierSelections: [{ optionId: 'soy', name: 'soy', price: 10, quantity: 1 }] }, editing: true, onClose() {},
      onConfirm: ({ modifierSelections }) => added.push(modifierSelections.map(({ optionId }) => optionId)) });
    s.press();
    assert.deepEqual(added, [['oat', 'syrup'], ['oat'], ['soy']]);
  }
});
