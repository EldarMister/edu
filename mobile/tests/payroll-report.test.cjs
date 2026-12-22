const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../src/features/finance/Payroll.tsx'), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022 },
}).outputText;

const rows = [
  { userId: 'a', name: 'Оля', position: 'Бариста', available: 300, estimate: 400, accrued: 100, paid: 100, due: 0,
    rates: { hourly: 100, perShift: 0, monthly: 0, personalPercent: 5, shiftPercent: 0 },
    hours: 3.5, shifts: 1, days: 1, personalSales: 1000, shiftSales: 1600,
    hourlyPay: 350, shiftPay: 0, monthlyPay: 0, personalCommission: 50, shiftCommission: 0 },
  { userId: 'b', name: 'Иван', position: 'Кассир', available: 0, estimate: 500, accrued: 520, paid: 200, due: 320,
    rates: { hourly: 0, perShift: 250, monthly: 0, personalPercent: 0, shiftPercent: 0 },
    hours: 16, shifts: 2, days: 2, personalSales: 1200, shiftSales: 2200,
    hourlyPay: 0, shiftPay: 500, monthlyPay: 0, personalCommission: 0, shiftCommission: 0 },
];
const record = (id, amount, paidAmount, extra) => ({
  id, userId: 'b', employeeName: 'Иван', month: '2026-11', amount, paidAmount, createdAt: '2026-11-10T10:00:00Z', ...extra,
});
const records = [record('wage', 500, 200), record('bonus', 20, 0, { supplemental: true }), record('cancelled', 900, 0, { voidedAt: '2026-11-16T10:00:00Z' })];

function setup(canManage = true) {
  const payouts = [];
  const months = [];
  const hooks = new Map();
  let currentState;
  let index;
  const dependencies = {
    react: {
      createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
      useState(initial) {
        const slot = index++;
        if (!(slot in currentState)) currentState[slot] = typeof initial === 'function' ? initial() : initial;
        const state = currentState;
        return [state[slot], (next) => { state[slot] = typeof next === 'function' ? next(state[slot]) : next; }];
      },
    },
    'react-native': { StyleSheet: { create: (styles) => styles } },
    'expo-crypto': { randomUUID: () => 'request-key' },
    '@/components/FastPressable': { FastPressable: 'FastPressable' },
    '@/components/PwaIcon': { PwaIcon: 'Icon' },
    '@/components/Select': { Select: 'Select' },
    '@/components/themed': { View: 'View' },
    '@/components/typography': { Text: 'Text' },
    '@/components/ui': { Button: 'Button', EmptyState: 'EmptyState', Field: 'Field', Loading: 'Loading' },
    '@tanstack/react-query': { useQueryClient: () => ({ invalidateQueries: async () => {} }) },
    '@/services/socket': { useSocketEvent: () => {} },
    '@/screens/admin/WorkspaceSearch': { WorkspaceSearch: 'WorkspaceSearch' },
    '@/screens/admin/RecordCards': { useRecordCards: () => true },
    '@/screens/admin/WorkspaceHeader': { WorkspaceHeaderActions: 'WorkspaceHeaderActions', WorkspaceHeaderCount: 'WorkspaceHeaderCount' },
    './FinancePeriod': { FinancePeriod: 'FinancePeriod' },
    './FinanceRegister': { FinanceRegister: 'FinanceRegister' },
    '@/theme': { colors: {}, spacing: {} },
    './api': {
      usePayroll(month) { months.push(month); return { data: { staff: rows, records } }; },
      financeKey: ['admin', 'finance'],
      useFinanceWrites: () => ({ payout: { mutateAsync: async (payout) => payouts.push(payout) } }),
    },
    './components': { FinanceLine: 'FinanceLine', FinanceForm: 'FinanceForm', FinanceTable: 'FinanceTable', FinanceScroll: 'FinanceScroll',
      FinanceEditorPage: 'FinanceEditorPage', SelectField: 'SelectField', MoneyField: 'MoneyField', financeStyles: {} },
    './format': { financeDay: () => '2026-11-21', financeDateTime: () => '10.11', financeMoney: (number) => number + ' с', parseMoney: Number },
    './rules': {
      choice: ({ id, name }) => ({ value: id, label: name }),
      payrollMonthDots: (month) => month.split('-').reverse().join('.'),
      payoutOptionLabel: (entry) => entry.id,
      salaryPaymentLabel: () => 'Выплата',
      payrollMonthlyDays: () => undefined,
      payrollCalendarPeriod: (month, range) => range ?? { from: month + '-01', to: month + '-30' },
      payrollWholeMonth: (from, to) => from.endsWith('-01') && to.endsWith('-31'),
    },
    '@/lib/i18n': { useT: () => (text) => text },
    axios: { isAxiosError: () => false },
  };
  const module = { exports: {} };
  vm.runInNewContext(compiled, { exports: module.exports, React: dependencies.react, require: (name) => dependencies[name] });

  const data = { canManage, canViewAll: true, employees: [], accounts: [{ id: 'bank', name: 'Банк' }] };
  function view(type = module.exports.PayrollRegister, props = { data }) {
    if (!hooks.has(type)) hooks.set(type, []);
    currentState = hooks.get(type);
    index = 0;
    return type(props);
  }
  function nodes(tree) {
    if (Array.isArray(tree)) return tree.flatMap(nodes);
    return tree && typeof tree === 'object' ? [tree, ...nodes(tree.props?.children)] : [];
  }
  function find(tree, type, label) {
    return nodes(tree).find((node) => (node.type?.name ?? node.type) === type &&
      (!label || (node.props.title ?? node.props.label ?? node.props.accessibilityLabel) === label));
  }
  /** The register, the elements its header and filters hold, and what an employee's «Расчёт» opens. */
  const register = () => find(view(), 'FinanceRegister');
  function open(userId) {
    find(register().props.rows.find(({ id }) => id === userId).action, 'FastPressable').props.onPress();
    return view();
  }
  return { view, find, months, payouts, nodes, register, open };
}

test('salary register filters payable staff, totals and sorts the filtered rows', () => {
  const app = setup();
  assert.deepEqual(Array.from(app.register().props.rows, ({ id }) => id), ['b', 'a']);
  assert.equal(app.find(app.view(), 'WorkspaceHeaderCount').props.count, 2);
  app.register().props.columns.find(({ key }) => key === 'estimate').sort.toggle();
  assert.deepEqual(Array.from(app.register().props.rows, ({ id }) => id), ['a', 'b']);
  assert.equal(app.register().props.totals.due.display, '320 с');
  // One receipt counts in several shifts: the sum of the column means nothing.
  assert.equal(app.register().props.totals.shiftSales.value, null);
  app.find(app.register().props.filters, 'Select', 'Состояние расчёта').props.onChange('calculated');
  assert.deepEqual(Array.from(app.register().props.rows, ({ id }) => id), ['a']);
  const employee = app.open('a');
  assert.equal(employee.type.name, 'PayrollEmployeeDetails');
  assert.equal(employee.props.employee.name, 'Оля');
});

test('a whole month is the payroll month, another period only shows the calculation', () => {
  const app = setup();
  app.register().props.period.props.onApply({ from: '2026-10-01', to: '2026-10-31' });
  let register = app.register();
  assert.equal(app.months.at(-1), '2026-10');
  assert.equal(register.props.columnPreference, 'payroll-month');
  register.props.period.props.onApply({ from: '2026-10-05', to: '2026-10-12' });
  register = app.register();
  assert.deepEqual({ ...app.months.at(-1) }, { from: '2026-10-05', to: '2026-10-12' });
  assert.equal(register.props.columnPreference, 'payroll-period');
  assert.ok(!register.props.columns.some(({ key }) => key === 'due'));
  assert.equal(app.find(register.props.filters, 'Select', 'Состояние расчёта'), undefined);
});

test('salary details expose rates to read-only staff and exclude cancelled accruals from payouts', async () => {
  const readOnly = setup(false);
  const employee = readOnly.open('b');
  let sheet = readOnly.view(employee.type, employee.props);
  assert.equal(readOnly.find(sheet, 'Button', 'Начислить по ставкам'), undefined);
  readOnly.find(sheet, 'FastPressable', 'Расшифровка расчёта').props.onPress();
  sheet = readOnly.view(employee.type, employee.props);
  const breakdown = readOnly.find(sheet, 'PayrollBreakdown');
  const personal = readOnly.view(breakdown.type, breakdown.props).props.rows.find(({ key }) => key === 'Личные продажи');
  assert.deepEqual(Array.from(personal.cells), ['Личные продажи', '1200 с', '0 с']);

  const cashier = setup();
  const target = cashier.open('b');
  cashier.find(cashier.view(target.type, target.props), 'Button', 'Выплатить зарплату').props.onPress();
  const payout = cashier.find(cashier.view(target.type, target.props), 'PayoutForm');
  assert.deepEqual(Array.from(payout.props.accruals, ({ id }) => id), ['wage', 'bonus']);
  let form = cashier.view(payout.type, payout.props);
  cashier.find(form, 'SelectField', 'Что выплатить').props.onChange('bonus');
  form = cashier.view(payout.type, payout.props);
  assert.equal(cashier.find(form, 'MoneyField', 'Сумма выплаты').props.value, '20');
  // PWA PayoutForm: the account is chosen explicitly and the partial-payout hint is shown.
  assert.equal(cashier.find(form, 'FinanceForm').props.disabled, true);
  assert.equal(cashier.find(form, 'FinanceLine', 'За расчётный месяц').props.value, '11.2026');
  cashier.find(form, 'SelectField', 'Счёт списания').props.onChange('bank');
  form = cashier.view(payout.type, payout.props);
  assert.equal(cashier.find(form, 'FinanceForm').props.disabled, false);
  assert.equal(cashier.find(form, 'FinanceForm').props.changed, true);
  await cashier.find(form, 'FinanceForm').props.submit();
  assert.equal(cashier.payouts[0].id, 'bonus');
  assert.equal(cashier.payouts[0].values.amount, 20);
  assert.equal(cashier.payouts[0].values.accountId, 'bank');
});
