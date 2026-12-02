const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function summarySheet() {
  const modules = {
    react: { createElement: (type, props, ...children) => ({ type, props: { ...props, children } }) },
    'react-native': { StyleSheet: { create: (styles) => styles }, useWindowDimensions: () => ({ width: 390, height: 844 }) },
    '@/components/BottomSheet': { BottomSheet: 'BottomSheet' },
    '@/components/PwaIcon': { PwaIcon: 'PwaIcon' },
    '@/components/themed': { View: 'View' },
    '@/components/typography': { Text: 'Text' },
    '@/components/ui': { Button: 'Button' },
    '@/lib/i18n': { useT: () => (value) => value },
    '@/theme': { colors: {}, fontSize: {}, radius: {}, spacing: {} },
    '@/utils/format': { money: (value) => `${Number(value)} с` },
  };
  const source = fs.readFileSync(path.join(__dirname, '../src/components/ShiftSummarySheet.tsx'), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true },
  });
  const module = { exports: {} };
  vm.runInNewContext(outputText, { module, exports: module.exports, require: (name) => modules[name] });
  return module.exports.ShiftSummarySheet;
}

function texts(node, found = []) {
  if (Array.isArray(node)) node.forEach((child) => texts(child, found));
  else if (node && typeof node === 'object') {
    if (node.type === 'Text') found.push([].concat(node.props.children).join(''));
    texts(node.props.children, found);
  }
  return found;
}

const shift = (stats) => ({
  id: 'shift', waiterId: 'waiter', status: 'closed', createdAt: '', updatedAt: '',
  startedAt: '2026-12-03T04:00:00Z', endedAt: '2026-12-03T08:00:00Z', stats,
});

test('the shift summary shows earnings only when the server estimated them', () => {
  const ShiftSummarySheet = summarySheet();
  const render = (stats) => texts(ShiftSummarySheet({ shift: shift(stats), visible: true, onClose() {} }));
  const earned = render({ ordersCount: 4, totalAmount: '1500', activeOrdersCount: 0, earnings: '530.00' });
  assert.deepEqual(earned.slice(earned.indexOf('Сумма')), ['Сумма', '1500 с', 'Заработок за смену', '530 с']);
  assert.ok(!render({ ordersCount: 4, totalAmount: '1500', activeOrdersCount: 0, earnings: null }).includes('Заработок за смену'));
  assert.ok(!render({ ordersCount: 4, totalAmount: '1500', activeOrdersCount: 0 }).includes('Заработок за смену'));
  assert.ok(render({ ordersCount: 0, totalAmount: '0', activeOrdersCount: 0, earnings: '0.00' }).includes('Заработок за смену'));
});
