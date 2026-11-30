const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

function load(file, modules = {}, exposeDialog = false) {
  let source = fs.readFileSync(path.join(__dirname, '../src', file), 'utf8');
  if (exposeDialog) source = source.replace('function SettlementDialog(', 'export function SettlementDialog(');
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

function harness(action = { kind: 'pay' }, width = 400) {
  let cursor = 0;
  let closed = 0;
  let finishPayment;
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
  const pay = new Promise((resolve) => { finishPayment = resolve; });
  function mutation(kind) {
    return {
      isPending: false,
      async mutateAsync(input) {
        calls.push({ kind, input: JSON.parse(JSON.stringify(input)) });
        if (kind === 'pay') await pay;
      },
    };
  }
  const { SettlementDialog } = load('screens/admin/WarehousePurchaseSettlement.tsx', {
    react, 'react-native': { StyleSheet: { create: (value) => value }, useWindowDimensions: () => ({ width }) },
    'expo-crypto': { randomUUID: require('node:crypto').randomUUID },
    '@/components/BottomSheet': { BottomSheet: 'BottomSheet', SheetScrollView: 'Scroll' },
    '@/components/FastPressable': { FastPressable: 'Pressable' },
    '@/components/PwaIcon': { PwaIcon: 'Icon' },
    '@/components/Select': { AnchoredSelectScope: 'Scope', Select: 'Select' },
    '@/components/themed': { View: 'View' },
    '@/components/typography': { Text: 'Text' },
    '@/components/EditorNavigationGuard': { useEditorDirty: () => ({ markSaved() {} }) },
    '@/components/ui': { Button: 'Button', Field: 'Field' },
    '@/hooks/usePermissions': {},
    '@/features/finance/format': load('features/finance/format.ts'),
    '@/lib/api': { apiError: (failure) => String(failure) },
    '@/services/api/warehousePurchasing': {
      usePurchaseSettlementAccounts: () => ({ data: [{ id: 'bank', name: 'Банк' }], isPending: false, isError: false }),
      usePurchaseSettlementMutations: () => ({ pay: mutation('pay'), reconcile: mutation('reconcile'), reverse: mutation('reverse') }),
    },
    '@/store/notifications': { useNotifications: (select) => select({ push: (entry) => notices.push(entry) }) },
    '@/theme': { colors: {}, spacing: {} },
    '@/utils/warehouseBalance': { balanceMoney: String },
    '@/utils/warehouseTiming': load('utils/warehouseTiming.ts'),
    './WarehouseTimingField': { WarehouseDateTimeField: 'DateTime' },
  }, true);
  function render() {
    cursor = 0;
    return SettlementDialog({ purchase: { id: 'receipt', debtAmount: 1000, totalAmount: 1000 }, action, onClose: () => { closed++; } });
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
  return { render, find, calls, notices, finishPayment, get closed() { return closed; } };
}

test('supplier payment validates cents, debt and the Bishkek timestamp before sending', () => {
  const h = harness();
  h.find('Field', 'accessibilityLabel', 'Сумма платежа 1').onChangeText('250,501');
  h.find('Button', 'title', 'Сохранить').onPress();
  assert.equal(h.calls.length, 0);
  h.find('Field', 'accessibilityLabel', 'Сумма платежа 1').onChangeText('1000,01');
  h.find('Button', 'title', 'Сохранить').onPress();
  assert.equal(h.calls.length, 0);
  h.find('Field', 'accessibilityLabel', 'Сумма платежа 1').onChangeText('250,50');
  h.find('Pressable', 'accessibilityRole', 'checkbox').onPress();
  h.find('DateTime', 'label', 'Дата платежа 1, Бишкек').onChange({ date: '2099-01-01', time: '09:01' });
  h.find('Button', 'title', 'Сохранить').onPress();
  assert.equal(h.calls.length, 0);
  h.find('DateTime', 'label', 'Дата платежа 1, Бишкек').onChange({ date: '2026-01-10', time: '09:01' });
  h.find('Field', 'accessibilityLabel', 'Комментарий к платежу 1').onChangeText(' Сверено ');
  h.find('Button', 'title', 'Сохранить').onPress();
  assert.equal(h.calls.length, 1);
  assert.deepEqual(h.calls[0].input.payments, [
    { accountId: 'bank', amount: 250.5, occurredAt: '2026-01-10T03:01:00.000Z', note: 'Сверено' },
  ]);
  h.finishPayment();
});

test('save taps in the same frame submit a payment once', async () => {
  const h = harness();
  const save = h.find('Button', 'title', 'Сохранить').onPress;
  save();
  save();
  assert.equal(h.calls.length, 1);
  h.finishPayment();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(h.closed, 1);
  assert.equal(h.notices.length, 1);
});

test('reconciliation accepts exactly zero but rejects fractions of a kopeck', async () => {
  const h = harness({ kind: 'reconcile' });
  h.find('Field', 'label', 'Основание сверки').onChangeText(' Проверка ');
  h.find('Field', 'label', 'Подтверждённая сумма, сом').onChangeText('0,001');
  h.find('Button', 'title', 'Сохранить').onPress();
  assert.equal(h.calls.length, 0);
  h.find('Field', 'label', 'Подтверждённая сумма, сом').onChangeText('0');
  h.find('Button', 'title', 'Сохранить').onPress();
  assert.deepEqual(h.calls, [{ kind: 'reconcile', input: { paidAmount: 0, reason: 'Проверка' } }]);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(h.closed, 1);
});

test('the payment uses a full-width phone sheet and opts into the tablet dialog layout', () => {
  const narrow = harness().render().props;
  assert.deepEqual([narrow.presentation, narrow.centerInViewport, narrow.panelStyle], ['bottom', false, undefined]);
  const wide = harness({ kind: 'pay' }, 768).render().props;
  assert.deepEqual([wide.presentation, wide.centerInViewport, wide.panelStyle.maxWidth], ['dialog', true, 512]);
});
