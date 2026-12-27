const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

function load(file, modules = {}, exposeDialog = false) {
  let source = fs.readFileSync(path.join(__dirname, '../src', file), 'utf8');
  if (exposeDialog) source = source.replace('function ReconcileDialog(', 'export function ReconcileDialog(');
  const module = { exports: {} };
  const compilerOptions = { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true };
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions }).outputText, {
    module, exports: module.exports,
    require(name) {
      assert.ok(name in modules, 'Unexpected dependency: ' + name);
      return modules[name];
    },
  });
  return module.exports;
}

function harness(width = 400) {
  let cursor = 0;
  let closed = 0;
  let finish;
  const state = [];
  const calls = [];
  const notices = [];
  const react = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    useState(initial) {
      const index = cursor++;
      if (!(index in state)) state[index] = typeof initial === 'function' ? initial() : initial;
      return [state[index], (next) => { state[index] = typeof next === 'function' ? next(state[index]) : next; }];
    },
    useRef(initial) {
      const index = cursor++;
      return state[index] ??= { current: initial };
    },
  };
  const saved = new Promise((resolve) => { finish = resolve; });
  const mutateAsync = async (input) => {
    calls.push(JSON.parse(JSON.stringify(input)));
    await saved;
  };
  const { ReconcileDialog } = load('screens/admin/WarehousePurchaseSettlement.tsx', {
    react, 'react-native': { StyleSheet: { create: (value) => value }, useWindowDimensions: () => ({ width }) },
    '@/components/BottomSheet': { BottomSheet: 'BottomSheet', SheetScrollView: 'Scroll' },
    '@/components/FastPressable': { FastPressable: 'Pressable' },
    '@/components/PwaIcon': { PwaIcon: 'Icon' },
    '@/components/themed': { View: 'View' },
    '@/components/typography': { Text: 'Text' },
    '@/components/EditorNavigationGuard': { useEditorDirty: () => ({ markSaved() {} }) },
    '@/components/ui': { Button: 'Button', Field: 'Field' },
    '@/features/finance/format': load('features/finance/format.ts'),
    '@/lib/api': { apiError: (failure) => String(failure) },
    '@/services/api/warehousePurchasing': { useReconcilePurchase: () => ({ isPending: false, mutateAsync }) },
    '@/store/notifications': { useNotifications: (select) => select({ push: (entry) => notices.push(entry) }) },
    '@/theme': { colors: {}, spacing: {} },
    '@/utils/warehouseBalance': { balanceMoney: String },
    '@/utils/warehouseTiming': load('utils/warehouseTiming.ts'),
  }, true);
  function render() {
    cursor = 0;
    return ReconcileDialog({ purchase: { id: 'receipt', totalAmount: 1000 }, onClose() {}, onSaved: () => { closed++; } });
  }
  function collect(node, out = []) {
    if (Array.isArray(node)) node.forEach((child) => collect(child, out));
    else if (node && typeof node === 'object') {
      out.push(node);
      collect(node.props?.children, out);
      collect(node.props?.footer, out);
    }
    return out;
  }
  const find = (type, key, value) => collect(render()).find((node) => node.type === type && node.props[key] === value)?.props;
  return { render, find, calls, notices, finish, get saved() { return closed; } };
}

test('reconciliation accepts exactly zero and the whole sum but rejects fractions of a kopeck and more than the supply', async () => {
  const h = harness();
  const paid = (value) => h.find('Field', 'label', 'Подтверждённая сумма, сом').onChangeText(value);
  const save = () => h.find('Button', 'title', 'Сохранить').onPress();
  paid('0');
  save();
  assert.equal(h.calls.length, 0, 'a reason is required');
  h.find('Field', 'label', 'Основание сверки').onChangeText(' Проверка ');
  for (const wrong of ['0,001', '1000,01', '']) {
    paid(wrong);
    save();
  }
  assert.equal(h.calls.length, 0);
  paid('0');
  save();
  assert.deepEqual(h.calls, [{ paidAmount: 0, reason: 'Проверка' }]);
  h.finish();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(h.saved, 1);
});

test('save taps in the same frame submit a reconciliation once', async () => {
  const h = harness();
  h.find('Field', 'label', 'Основание сверки').onChangeText('Акт');
  h.find('Field', 'label', 'Подтверждённая сумма, сом').onChangeText('250,50');
  const save = h.find('Button', 'title', 'Сохранить').onPress;
  save();
  save();
  assert.equal(h.calls.length, 1);
  h.finish();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(h.saved, 1);
  assert.equal(h.notices.length, 1);
});

test('the reconciliation uses a full-width phone sheet and opts into the tablet dialog layout', () => {
  const narrow = harness().render().props;
  assert.deepEqual([narrow.presentation, narrow.centerInViewport, narrow.panelStyle], ['bottom', false, undefined]);
  const wide = harness(768).render().props;
  assert.deepEqual([wide.presentation, wide.centerInViewport, wide.panelStyle.maxWidth], ['dialog', true, 448]);
});

test('a supply sent back says so: what returned and what the supplier owes in its card, «Возвращена» in the register', () => {
  const helper = require('./helpers/screen.cjs');
  const screen = helper.createScreen();
  const { purchasePaymentLabels } = helper.load('src/services/api/warehousePurchasing.ts', { '@tanstack/react-query': {}, '@/lib/api': {} });
  const usual = new Proxy({}, { get: () => 0 });
  const back = { id: 'back', number: 8, status: 'completed', totalAmount: 1000, supplier: 'Ферма', itemsCount: 1, paymentStatus: 'paid', paidAmount: 0, debtAmount: 0,
    returnedAmount: 1000, returnedInFull: true };
  const part = { ...back, id: 'part', number: 9, returnedAmount: 400, returnedInFull: false, creditAmount: 150 };
  const known = {
    react: screen.hooks, 'react-native': { StyleSheet: { create: (value) => value }, useWindowDimensions: () => ({ width: 1280 }), Keyboard: {} },
    '@/lib/i18n': { useT: () => (text) => text }, '@/theme': { colors: usual, spacing: usual },
    '@/hooks/usePermissions': { usePermissions: () => ({ canAction: () => false, canEditSection: () => false, canSection: () => false }) },
    '@/hooks/useColumnPreference': { useColumnPreference: () => [[], () => {}] },
    '@/services/api/warehousePurchasing': { purchasePaymentLabels },
    '@/services/api/warehouse': { usePurchases: () => ({ data: [back, part], isSuccess: true }), useIngredients: () => ({}), useWarehouseSuppliers: () => ({}), usePurchase: () => ({}) },
    '@/utils/warehouseBalance': { balanceMoney: (value) => value + ' с', balanceQuantity: String },
    '@/utils/warehouseTiming': {}, './reportSurface': { surfaceStyles: usual },
    './WarehouseDocumentRegister': { formatDocumentListDate: () => '' },
    './WarehouseFilters': { WarehouseColumnButton: 'WarehouseColumnButton', visibleWarehouseColumns: (saved, defaults) => defaults },
    './WarehouseListPeriod': { useWarehouseListPeriod: () => ({ range: {}, filter: null }) },
  };
  const modules = new Proxy({}, { has: () => true, get: (_, name) => known[name] ?? new Proxy({}, { get: (_target, part) => String(part) }) });
  const { WarehousePurchaseSettlement } = helper.load('src/screens/admin/WarehousePurchaseSettlement.tsx', modules);
  const line = (purchase) => {
    screen.show(WarehousePurchaseSettlement, { purchase, canReconcile: false, onReconciled() {} });
    return screen.content().replace(/\s+/g, ' ').trim();
  };
  assert.equal(line(back), 'Возвращено поставщику на 1000 с');
  assert.equal(line(part), 'Возвращено поставщику на 400 с. Поставщик должен вам 150 с');
  assert.equal(line({ ...back, returnedAmount: 0 }), '');

  const { WarehouseSuppliesTab } = helper.load('src/screens/admin/WarehouseSuppliesTab.tsx', modules);
  screen.show(WarehouseSuppliesTab, { locationName: () => 'Кухня', onResetWarehouse() {} });
  assert.deepEqual(screen.all().filter(({ type }) => type === 'WarehousePaymentChip').map((chip) => [chip.props.status, screen.text(chip)]),
    [['returned', 'Возвращена'], ['paid', 'Оплаченная']]);
});
