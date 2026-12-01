const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

function load(relative) {
  const filename = path.join(__dirname, '..', relative);
  const compiled = new Module(filename, module);
  compiled.filename = filename;
  compiled.paths = Module._nodeModulePaths(path.dirname(filename));
  compiled._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText, filename);
  return compiled.exports;
}

const { paymentCell, mixedPaymentBreakdown } = load('src/utils/format.ts');

test('mixed payment cell names every method with its amount, card included', () => {
  const order = { paymentMethod: 'mixed', payments: [
    { method: 'cash', amount: '100' }, { method: 'card', amount: '50.5' }, { method: 'cash', amount: '20' },
  ] };
  assert.equal(paymentCell(order), 'Смешанная (Наличные 120 с · Карта 50,50 с)');
  assert.deepEqual(mixedPaymentBreakdown(order.payments), [{ method: 'cash', amount: 120 }, { method: 'card', amount: 50.5 }]);
});

test('payment cell translates labels and keeps single and split payments', () => {
  const upper = (label) => label.toUpperCase();
  assert.equal(paymentCell({ paymentMethod: 'qr', payments: [] }, upper), 'QR');
  assert.equal(paymentCell({ paymentMethod: 'mixed', payments: [{ method: 'qr', amount: '10' }] }, upper), 'СМЕШАННАЯ (QR 10 с)');
  assert.equal(paymentCell({ paymentMethod: 'mixed', payments: [] }), 'Смешанная');
  assert.equal(paymentCell({ paymentMethod: 'cash', payments: [{ method: 'cash', amount: '10', source: 'split' }] }), 'Раздельная оплата: 10 с');
  assert.equal(paymentCell({ paymentMethod: null }), '—');
});
