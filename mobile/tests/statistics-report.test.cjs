const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const vm = require('node:vm');

const compiled = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/screens/admin/StatisticsReport.tsx'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true, target: ts.ScriptTarget.ES2022 },
}).outputText;

function loadProductSales() {
  const source = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/screens/admin/productSalesReport.ts'), 'utf8'), {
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
    '@/navigation/adminWorkspaceNavigation': { STATISTICS_LABELS: { products: 'Товары', categories: 'Категории', payments: 'Оплаты', sales: 'Продажи', staff: 'Сотрудники' } },
    './ColumnPopover': { ColumnMenu: 'Columns', ColumnCheckbox: 'Checkbox' },
    // The tests read the table; the phone blocks are the same cells laid out differently.
    './RecordCards': { RecordCard: 'RecordCard', RecordMetric: 'RecordMetric', RecordSort: 'RecordSort', recordText: {}, useRecordCards: () => false },
    './WorkspaceHeader': { ToolButton: 'Tool', WorkspaceHeaderActions: 'Actions', WorkspaceHeaderCount: 'Count' },
    './productSalesReport': loadProductSales(),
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
  function render(view, data) {
    cursor = 0;
    return module.exports.StatisticsReport({ view, data });
  }
  function nodes(tree) {
    if (Array.isArray(tree)) return tree.flatMap(nodes);
    return tree && typeof tree === 'object' ? [tree, ...nodes(tree.props?.children)] : [];
  }
  const find = (tree, type, title) => nodes(tree).find((node) => node.type === type && (node.props.title ?? node.props.label) === title);
  return { render, find, exports };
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
  assert.match(output, /"Итого";"—";"2";"20,00 с";"80,00 с";"—";"—"/);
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
  assert.match(app.exports[0].body, /"Итого";"3";"40,00 с";"150,00 с";"—";"110,00 с";"26,667%"/);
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
