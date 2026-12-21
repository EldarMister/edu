const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

function load(relativePath, imports = {}) {
  const source = fs.readFileSync(path.join(__dirname, '../src', relativePath), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  vm.runInNewContext(outputText, { URL, Intl, Date, module, exports: module.exports, require: (name) => {
    if (!(name in imports)) throw new Error(`Unexpected import: ${name}`);
    return imports[name];
  } });
  return module.exports;
}

const payments = load('utils/warehousePurchasePayments.ts', { '@/utils/warehouseTiming': load('utils/warehouseTiming.ts') });
const now = new Date('2026-12-21T06:00:00Z'); // 12:00 in Bishkek
const recorded = { id: 'p1', accountId: 'cash', accountName: 'Касса', amount: 500, occurredAt: '2026-12-20T04:30:00.000Z',
  note: 'аванс', reversedAt: null, reversible: true };

test('recorded payments become rows in Bishkek time; reversed ones are left out', () => {
  const rows = payments.recordedPaymentRows([recorded, { ...recorded, id: 'p2', reversedAt: '2026-12-20T05:00:00Z' }]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].date, '2026-12-20');
  assert.equal(rows[0].time, '10:30');
  const draft = payments.paymentDraft(rows, rows, now);
  assert.equal(draft.dirty, false);
  assert.equal(draft.amountChange, 0);
});

test('a new row left at its start minute is sent without a time; the server takes the time of saving', () => {
  const row = payments.newPaymentRow('n1', 'cash', 1200.5, now);
  assert.equal(row.time, '12:00');
  const draft = payments.paymentDraft([row], [], now);
  assert.deepEqual(JSON.parse(JSON.stringify(draft.payments)), [{ accountId: 'cash', amount: 1200.5 }]);
  assert.equal(draft.amountChange, 1200.5);
  assert.equal(draft.dirty, true);
});

test('an edited payment replaces the recorded one and keeps its note; a removed one is reversed', () => {
  const [row] = payments.recordedPaymentRows([recorded]);
  const edited = payments.paymentDraft([{ ...row, amount: '450' }], [row], now);
  assert.deepEqual(JSON.parse(JSON.stringify(edited.payments)), [{ accountId: 'cash', amount: 450, occurredAt: recorded.occurredAt, note: 'аванс' }]);
  assert.deepEqual(edited.reversePayments, ['p1']);
  assert.equal(edited.amountChange, -50);
  const removed = payments.paymentDraft([], [row], now);
  assert.deepEqual(removed.reversePayments, ['p1']);
  assert.equal(removed.payments.length, 0);
});

test('rows are checked as in the PWA', () => {
  const base = payments.newPaymentRow('n1', 'cash', 10, now);
  const errors = (row) => payments.paymentDraft([row], [], now).errors.get('n1');
  assert.equal(errors({ ...base, accountId: '' }), 'Выберите счёт.');
  assert.equal(errors({ ...base, amount: '10.005' }), 'Введите сумму больше нуля с точностью до сотых.');
  assert.equal(errors({ ...base, amount: '0' }), 'Введите сумму больше нуля с точностью до сотых.');
  assert.equal(errors({ ...base, date: '2026-12-22' }), 'Укажите дату и время оплаты не позже текущего.');
  assert.equal(errors({ ...base, time: '25:00' }), 'Укажите дату и время оплаты не позже текущего.');
  assert.equal(errors({ ...base, amount: '10,5' }), undefined);
});
