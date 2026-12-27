const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const vm = require('node:vm');

const compiled = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/screens/admin/StatisticsReport.tsx'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true, target: ts.ScriptTarget.ES2022 },
}).outputText;

function loadPure(file) {
  const source = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/screens/admin', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const loaded = { exports: {} };
  vm.runInNewContext(source, { module: loaded, exports: loaded.exports });
  return loaded.exports;
}

function setup(canExport = true, showCosts = true) {
  const slots = [];
  let cursor = 0;
  const exports = [];
  const module = { exports: {} };
  const react = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    useState(initial) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = initial;
      return [slots[i], (value) => { slots[i] = value; }];
    },
    useRef(initial) {
      const i = cursor++;
      return slots[i] ??= { current: initial };
    },
    useEffect() {},
  };
  const dependencies = {
    react,
    'react-native': { StyleSheet: { create: (style) => style }, useWindowDimensions: () => ({ width: 411 }) },
    'expo-print': {},
    '@/components/themed': { View: 'View', ScrollView: 'Scroll' },
    '@/components/typography': { Text: 'Text', TextInput: 'TextInput' },
    '@/components/FastPressable': { FastPressable: 'Pressable' },
    '@/components/PwaIcon': { PwaIcon: 'Icon' },
    '@/components/Select': { Select: 'Select' },
    '@react-navigation/native': { useNavigation: () => ({ navigate: () => {} }) },
    '@/navigation/adminWorkspaceNavigation': { STATISTICS_LABELS: { products: 'Товары', categories: 'Категории', payments: 'Оплаты', sales: 'Продажи', staff: 'Сотрудники', modifiers: 'Модификаторы' } },
    './ColumnPopover': { ColumnMenu: 'Columns', ColumnCheckbox: 'Checkbox' },
    // The tests read the table; the phone blocks are the same cells laid out differently.
    './RecordCards': { RecordCard: 'RecordCard', RecordMetric: 'RecordMetric', RecordSort: 'RecordSort', recordText: {} },
    './reportSurface': { surfaceStyles: {}, useTableRoom: () => ({ room: 379, stretch: 0, cards: false, onLayout() {} }) },
    './WorkspaceSearch': { WorkspaceSearch: 'Search' },
    './WorkspaceHeader': { ToolButton: 'Tool', WorkspaceHeaderActions: 'Actions', WorkspaceHeaderCount: 'Count' },
    './MenuWorkspaceUi': { PartialCostText: 'PartialCost' },
    './productSalesReport': loadPure('productSalesReport.ts'),
    './tableLayout': loadPure('tableLayout.ts'),
    '@/hooks/useColumnPreference': { useColumnPreference: (_key, defaults) => [defaults, () => {}] },
    '@/hooks/usePermissions': { usePermissions: () => ({
      canAction: (key) => key === 'exportReports' ? canExport : showCosts,
      canSection: () => showCosts,
    }) },
    '@/lib/api': { apiError: String },
    '@/lib/i18n': { useT: () => (value) => value },
    '@/theme': { colors: {}, radius: {}, spacing: { lg: 16 } },
    '@/utils/warehouseBalance': { balanceMoney: (value) => `${value} с` },
    './nativePrintLifecycle': {},
    './print': { shareCsvText: async (filename, body) => exports.push({ filename, body }) },
  };
  vm.runInNewContext(compiled, { module, exports: module.exports, AbortController, require: (name) => dependencies[name] });
  function render(view, data, extra = {}) {
    cursor = 0;
    return module.exports.StatisticsReport({ view, data, ...extra });
  }
  function nodes(tree) {
    if (Array.isArray(tree)) return tree.flatMap(nodes);
    return tree && typeof tree === 'object' ? [tree, ...nodes(tree.props?.children)] : [];
  }
  const find = (tree, type, title) => nodes(tree).find((node) => node.type === type && (node.props.title ?? node.props.label) === title);
  return { render, find, nodes, exports };
}

test('products export follows the category filter and protects product names in spreadsheets', async () => {
  const app = setup();
  const products = [
    { id: 'meal', name: '=Menu', categoryId: 'food', category: 'Блюда', quantity: 2, gross: 100, discount: 20, revenue: 80, cost: null, profit: null },
    { id: 'drink', name: 'Чай', categoryId: 'drinks', category: 'Напитки', quantity: 3, gross: 90, discount: 0, revenue: 90, cost: 35, profit: 55 },
  ];
  app.find(app.render('products', { products }), 'Select', 'Категории').props.onChange('food');
  app.find(app.render('products', { products }), 'Tool', 'Экспорт CSV').props.onPress();
  await new Promise(setImmediate);
  const output = app.exports[0].body;
  assert.match(output, /^"Товар";"Категория";"Кол-во";"Скидка";"Выручка";"Себестоимость";"Прибыль";"Фудкост"/);
  assert.match(output, /"'=Menu"/);
  assert.doesNotMatch(output, /Чай/);
  // As in the PWA, a total that has no meaning (the category) stays empty; food cost counts the unknown cost as zero.
  assert.match(output, /"Итого";"";"2";"20,00 с";"80,00 с";"—";"—";"0,00%\*"/);
});

test('a product opened from ABC narrows «Товары» to it until «Сбросить всё»', async () => {
  const app = setup();
  const products = [
    { id: 'a', name: 'Лагман', productKey: '["dish-1","Лагман","food"]', categoryId: 'food', category: 'Блюда', quantity: 2, gross: 100, discount: 0, revenue: 100, cost: 40, profit: 60 },
    { id: 'b', name: 'Лагман большой', productKey: '["dish-10","Лагман большой","food"]', categoryId: 'food', category: 'Блюда', quantity: 1, gross: 90, discount: 0, revenue: 90, cost: 30, profit: 60 },
  ];
  let cleared = 0;
  const extra = { product: { id: 'dish-1', name: 'Лагман' }, onClearProduct: () => { cleared += 1; } };
  const tree = app.render('products', { products }, extra);
  const text = (node) => [].concat(node.props.children).join('');
  const texts = app.nodes(tree).filter((node) => node.type === 'Text').map(text);
  assert.ok(texts.some((children) => children === 'Лагман'));
  app.find(tree, 'Tool', 'Экспорт CSV').props.onPress();
  await new Promise(setImmediate);
  assert.match(app.exports[0].body, /"Лагман"/);
  assert.doesNotMatch(app.exports[0].body, /Лагман большой/);
  const reset = app.nodes(tree).find((node) => node.type === 'Pressable' && app.nodes(node.props.children)
    .some((child) => child.type === 'Text' && text(child) === 'Сбросить всё'));
  reset.props.onPress();
  assert.equal(cleared, 1);
  // Another report ignores the product.
  const categories = app.render('categories', { categories: [{ id: 'food', name: 'Блюда', quantity: 1, revenue: 10, cost: 1, profit: 9 }] }, extra);
  assert.equal(app.nodes(categories).some((node) => node.type === 'Text' && text(node) === 'Лагман'), false);
});

test('category totals count unknown cost as zero like Poster and obey export permissions', async () => {
  const categories = [
    { id: 'food', name: 'Блюда', quantity: 2, revenue: 100, cost: 40, profit: 60 },
    { id: 'drink', name: 'Напитки', quantity: 1, revenue: 50, cost: null, profit: null },
  ];
  const restricted = setup(false);
  assert.equal(restricted.find(restricted.render('categories', { categories }), 'Tool', 'Экспорт CSV'), undefined);
  const app = setup();
  app.find(app.render('categories', { categories }), 'Tool', 'Экспорт CSV').props.onPress();
  await new Promise(setImmediate);
  // A category without a known cost leaves the cost figures of the totals partial, marked with *.
  assert.match(app.exports[0].body, /"Итого";"3";"40,00 с\*";"150,00 с";"—";"110,00 с\*";"26,67%\*"/);
  const noCosts = setup(true, false);
  noCosts.find(noCosts.render('categories', { categories }), 'Tool', 'Экспорт CSV').props.onPress();
  await new Promise(setImmediate);
  assert.doesNotMatch(noCosts.exports[0].body, /Себестоимость|Прибыль|Фудкост/);
  assert.match(noCosts.exports[0].body, /"Итого";"3";"150,00 с"/);
});

test('filtering by payment method shows the amount and omits whole-day check counts', async () => {
  const app = setup();
  const data = { payments: [
    { date: '2026-11-16', orders: 2, cash: 50, card: 100, qr: 30, other: 0, total: 180 },
    { date: '2026-11-15', orders: 1, cash: 0, card: 70, qr: 0, other: 0, total: 70 },
  ] };
  app.find(app.render('payments', data), 'Select', 'Оплаты').props.onChange('cash');
  app.find(app.render('payments', data), 'Tool', 'Экспорт CSV').props.onPress();
  await new Promise(setImmediate);
  const output = app.exports[0].body;
  assert.match(output, /^"Дата";"Наличные"/);
  assert.doesNotMatch(output, /Чеки|70,00 с|100,00 с|180,00 с/);
  assert.match(output, /"Итого";"50,00 с"/);
});

test('sales show cost and profit by day, the known part of a partly costed day marked', async () => {
  const app = setup();
  const sales = [
    { date: '2026-12-19', paidAmount: 300, refundedAmount: 0, revenue: 300, orders: 3, avgCheck: 100, discount: 0, cost: 120, partialCost: null, profit: 180, partialProfit: null },
    { date: '2026-12-20', paidAmount: 200, refundedAmount: 0, revenue: 200, orders: 1, avgCheck: 200, discount: 0, cost: null, partialCost: 50, profit: null, partialProfit: 150 },
  ];
  const tree = app.render('sales', { sales });
  const partial = (function nodes(node) {
    if (Array.isArray(node)) return node.flatMap(nodes);
    return node && typeof node === 'object' ? [node, ...nodes(node.props?.children)] : [];
  })(tree).filter((node) => node.type === 'PartialCost');
  assert.ok(partial.length >= 2, 'the partly costed day and the totals are marked');
  app.find(tree, 'Tool', 'Экспорт CSV').props.onPress();
  await new Promise(setImmediate);
  const output = app.exports[0].body;
  assert.match(output, /^"Дата";"Чеки";"Продажи до возвратов";"Возвраты";"Выручка";"Себестоимость";"Прибыль";"Средний чек";"Скидка"/);
  assert.match(output, /"50,00 с\*";"150,00 с\*"/);
  assert.match(output, /"Итого";"4";"500,00 с";"0,00 с";"500,00 с";"170,00 с\*";"330,00 с\*";"125,00 с";"0,00 с"/);
});

test('an older server without cost by day leaves those columns empty', async () => {
  const app = setup();
  app.find(app.render('sales', { sales: [
    { date: '2026-12-20', paidAmount: 200, refundedAmount: 0, revenue: 200, orders: 1, avgCheck: 200, discount: 0 },
  ] }), 'Tool', 'Экспорт CSV').props.onPress();
  await new Promise(setImmediate);
  assert.match(app.exports[0].body, /"Итого";"1";"200,00 с";"0,00 с";"200,00 с";"—";"—";"200,00 с";"0,00 с"/);
});

test('staff times read as minutes and the total is the average over all receipts', async () => {
  const app = setup();
  app.find(app.render('staff', { staff: [
    { id: 'a', name: 'Айбек', revenue: 300, orders: 3, avgCheck: 100, avgSeconds: 286, profit: 200 },
    { id: 'b', name: 'Бакыт', revenue: 100, orders: 1, avgCheck: 100, avgSeconds: 51000, profit: 60 },
  ] }), 'Tool', 'Экспорт CSV').props.onPress();
  await new Promise(setImmediate);
  const output = app.exports[0].body;
  assert.match(output, /"4 мин 46 сек"/);
  assert.match(output, /"14 ч 10 мин"/);
  // (286·3 + 51000) / 4 = 12964.5 seconds.
  assert.match(output, /"Итого".*"3 ч 36 мин"/);
});

test('a category with nothing sold in the period is left out', () => {
  const app = setup();
  const tree = app.render('categories', { categories: [
    { id: 'food', name: 'Блюда', quantity: 2, revenue: 100, cost: 40, profit: 60 },
    { id: 'idle', name: 'Пусто', quantity: 0, revenue: 0, cost: null, profit: null },
  ] });
  assert.doesNotMatch(JSON.stringify(tree), /Пусто/);
});

test('modifiers list their set, costs and profit; a replacement explains what its cost counts', async () => {
  const app = setup();
  const modifiers = [
    { id: 'oat', name: 'Овсяное', set: 'Молоко', quantity: 4, revenue: 200, cost: 80, partialCost: null, profit: 120, partialProfit: null },
    { id: 'syrup', name: 'Сироп', set: null, quantity: 9, revenue: 270, cost: null, partialCost: 30, profit: null, partialProfit: 240 },
  ];
  const text = (tree) => app.nodes(tree).filter((node) => node.type === 'Text').map((node) => [].concat(node.props.children).join('').trim());
  const note = 'У замены посчитан весь новый ингредиент. Сэкономленный ингредиент блюда здесь не вычитается.';
  const tree = app.render('modifiers', { modifiers });
  assert.ok(text(tree).includes(note));
  assert.ok(text(tree).includes('* У части товара нет подтверждённой цены: он посчитан по последней известной'));
  app.find(tree, 'Tool', 'Экспорт CSV').props.onPress();
  await new Promise(setImmediate);
  assert.deepEqual(app.exports[0].body.replace(/\u00a0/g, ' ').split('\r\n'), [
    '"Модификатор";"Набор";"Кол-во";"Выручка";"Себестоимость";"Прибыль"',
    // The most taken first, as in the PWA.
    '"Сироп";"—";"9";"270,00 с";"30,00 с*";"240,00 с*"',
    '"Овсяное";"Молоко";"4";"200,00 с";"80,00 с";"120,00 с"',
    '"Итого";"";"13";"470,00 с";"110,00 с*";"360,00 с*"',
  ]);
  app.find(tree, 'Search', 'Быстрый поиск').props.onChange('молоко');
  assert.doesNotMatch(JSON.stringify(app.render('modifiers', { modifiers })), /Сироп/);
  const noCosts = setup(true, false);
  assert.equal(text(noCosts.render('modifiers', { modifiers })).includes(note), false);
  // An older server sends no such report.
  assert.equal(text(app.render('modifiers', {})).includes('Нет данных за период'), true);
});

test('a product sold beyond the priced stock keeps the known part of its cost', () => {
  const { groupProductSales } = loadPure('productSalesReport.ts');
  const row = (values) => ({ id: 'a', name: 'Лагман', productKey: 'a', variantKey: 'a', categoryId: 'c', category: 'Блюда', waiterId: 'w', waiter: 'Айбек',
    quantity: 1, gross: 100, discount: 0, revenue: 100, cost: null, profit: null, ...values });
  const [mixed] = groupProductSales([row({ cost: 40, profit: 60 }), row({ partialCost: 12.5, partialProfit: 87.5 })], false, false);
  assert.deepEqual([mixed.cost, mixed.partialCost, mixed.profit, mixed.partialProfit], [null, 52.5, null, 147.5]);
  const [priced] = groupProductSales([row({ cost: 40, profit: 60 }), row({ cost: 10, profit: 90 })], false, false);
  assert.deepEqual([priced.cost, priced.partialCost, priced.profit, priced.partialProfit], [50, null, 150, null]);
  // An older server knows no partial costs.
  const [unknown] = groupProductSales([row({ cost: 40, profit: 60 }), row({})], false, false);
  assert.deepEqual([unknown.cost, unknown.partialCost, unknown.partialProfit], [null, null, null]);
});
