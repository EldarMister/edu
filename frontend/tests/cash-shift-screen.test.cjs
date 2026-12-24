const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { test } = require('node:test');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const ts = require('typescript');

function load(name, stubs) {
  const file = resolve(__dirname, '../src/features/waiter', name);
  const code = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const moduleExports = {};
  new Function('exports', 'require', code)(moduleExports, (path) => stubs[path] ?? require(path));
  return moduleExports;
}

let keypad;
const { CashShiftScreen } = load('CashShiftScreen.tsx', {
  '@/components/Modal': { Modal: ({ title, children }) => React.createElement('div', { title }, children) },
  '@/components/Spinner': { Spinner: () => null },
  '@/components/Toggle': { Toggle: ({ ariaLabel }) => React.createElement('button', { 'aria-label': ariaLabel }) },
  '@/features/admin/components/icons': { IconCash: () => null },
  '@/lib/format': { money: (value) => value + ' с' },
  '@/lib/i18n': { useT: () => (text) => text },
  './PaymentKeypad': { animatePaymentButton: () => undefined, PaymentKeypad: (props) => { keypad = props; return null; } },
  './paymentAmounts': load('paymentAmounts.ts', {}),
});

function render(props) {
  const amounts = [];
  const html = renderToStaticMarkup(React.createElement(CashShiftScreen, {
    registerName: null, expected: null, amount: '', onAmount: (amount) => amounts.push(amount), comment: '', onComment() {},
    valid: props.amount !== undefined, busy: false, error: '', onClose() {}, onSubmit() {}, ...props,
  }));
  return { html, amounts };
}

test('closing shows the shortage, the surplus and no difference while the cash is counted', () => {
  assert.match(render({ expected: 1320.5, amount: '1300' }).html, /Недостача.*20\.5 с/);
  assert.match(render({ expected: 0.1 + 0.2, amount: '0.5' }).html, /Излишек.*0\.2 с/);
  assert.match(render({ expected: 1320, amount: '1320' }).html, /Разница.*>0 с/);
  assert.match(render({ expected: 1320 }).html, /Разница.*—/);
});

test('opening asks only for the cash in the drawer', () => {
  const { html } = render({ registerName: 'Бар' });
  assert.match(html, /Открытие кассовой смены · Бар/);
  assert.doesNotMatch(html, /По расчёту в кассе|Комментарий|Разница/);
});

test('the keypad types, erases and fills in the expected cash', () => {
  const press = (amount, key, expected = 1320) => { const { amounts } = render({ expected, amount }); keypad.onKey(key); return amounts; };
  assert.deepEqual(press('13', '2'), ['132']);
  assert.deepEqual(press('0', '5'), ['5']);
  assert.deepEqual(press('0', '.'), ['0.']);
  assert.deepEqual(press('1.25', '7'), []);
  assert.deepEqual(press('132', 'backspace'), ['13']);
  assert.deepEqual(press('132', 'clear'), ['']);
  const exact = (expected) => { const { amounts } = render({ expected, amount: '' }); keypad.onExact(); return amounts; };
  assert.deepEqual([exact(1320.5), exact(null), exact(-50)], [['1320.5'], ['0'], ['0']]);
});
