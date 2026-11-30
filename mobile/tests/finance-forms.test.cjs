const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

function source(file, modules = {}) {
  const output = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/features/finance/', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(output, { exports: module.exports, require: (name) => modules[name] });
  return module.exports;
}

const format = source('format.ts');
const rules = source('rules.ts', { './format': format });
const plain = (text) => text.replace(/\s/g, ' ');

test('transaction hour and minute inputs follow the PWA rules', () => {
  assert.equal(rules.transactionTime('8', '5'), '08:05');
  assert.equal(rules.transactionTime('23', '59'), '23:59');
  assert.equal(rules.transactionTime('24', '00'), null);
  assert.equal(rules.transactionTime('12', '60'), null);
  assert.equal(rules.transactionTime('', '10'), null);
  assert.equal(rules.transactionTime('1a', '10'), null);
  assert.equal(rules.transactionTime('123', '10'), null);
  assert.equal(rules.transactionDate('2026-11-21', rules.transactionTime('9', '7')).toISOString(), '2026-11-21T03:07:00.000Z');
});

test('salary payout rows are labelled as payout, cancelled payout or its cancellation', () => {
  assert.equal(rules.salaryPaymentLabel({ reversalOf: null, reversedAt: null }), 'Выплата');
  assert.equal(rules.salaryPaymentLabel({ reversalOf: null, reversedAt: '2026-11-20T10:00:00.000Z' }), 'Выплата отменена');
  assert.equal(rules.salaryPaymentLabel({ reversalOf: 'p1', reversedAt: null }), 'Отмена выплаты');
});

test('payroll payout options and months print like the PWA forms', () => {
  assert.equal(rules.payrollMonthDots('2026-11'), '11.2026');
  const label = plain(rules.payoutOptionLabel({ supplemental: true, createdAt: '2026-11-21T03:07:00.000Z', amount: 1500, paidAmount: 500.5 }));
  assert.match(label, /^Доплата от 21\.11\.2026, 09:07 · остаток 999,50 с$/);
  assert.match(plain(rules.payoutOptionLabel({ createdAt: '2026-11-21T03:07:00.000Z', amount: 10, paidAmount: 0 })), /^Зарплата от /);
});

test('cash-flow account filter caption and scope', () => {
  const accounts = [{ id: 'b', name: 'Банк' }, { id: 'a', name: 'Касса' }, { id: 'c', name: 'Сейф' }];
  assert.equal(rules.cashFlowAccountCaption(accounts, []), 'Счёт');
  assert.equal(rules.cashFlowAccountCaption(accounts, ['a']), 'Касса');
  assert.equal(rules.cashFlowAccountCaption(accounts, ['a', 'c', 'gone']), 'Счета · 2');
  assert.deepEqual([...rules.cashFlowAccountScope(['c', 'a'], accounts)], ['a', 'c']);
  assert.deepEqual([...rules.cashFlowAccountScope(['a', 'b', 'c'], accounts)], []);
  assert.deepEqual([...rules.cashFlowAccountScope(['gone'], accounts)], []);
});
