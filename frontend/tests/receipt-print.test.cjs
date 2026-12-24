const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

function loadSource(name, dependencies = {}) {
  const source = fs.readFileSync(path.join(__dirname, '../src', name + '.ts'), 'utf8');
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const exports = {};
  const scope = { exports, setTimeout, require: (dependency) => dependencies[dependency] ?? require(dependency) };
  vm.runInNewContext(code, scope);
  return exports;
}

const format = loadSource('lib/format');
const i18n = loadSource('lib/i18n', { '@/store/locale': {} });
const receipt = loadSource('lib/receipt', { '@/lib/i18n': i18n });
const { printReceipt } = loadSource('features/waiter/printReceipt', {
  '@/lib/format': format, '@/lib/i18n': i18n, '@/lib/receipt': receipt,
});

test('mixed receipt shows each used tender and combines repeated card payments', () => {
  const payments = [{ method: 'cash', amount: '60.00' }, { method: 'card', amount: '12.25' }, { method: 'card', amount: '27.75' }];
  assert.equal(format.paymentCell({ paymentMethod: 'mixed', payments }), 'Смешанная (Наличные 60 с · Карта 40 с)');
  assert.equal(format.paymentCell({ paymentMethod: 'mixed' }), 'Смешанная');
  assert.equal(format.paymentCell({ paymentMethod: 'mixed', payments: [payments[0], { method: 'qr', amount: '40.00' }] }),
    'Смешанная (Наличные 60 с · QR 40 с)');
});

test('paid receipts preserve posted gross, discount, tenders, and custom footer', async () => {
  const sale = {
    orderNumber: '1', tableNumber: 1, waiter: 'QA', cafeName: 'EDU QA', items: [],
    date: '2026-12-05T08:00:00Z', thanks: 'QA <рахмат>', receiptLanguage: 'ky',
    totalAmount: '190.00', discountAmount: '28.00', finalAmount: '162.00', paymentMethod: 'cash',
  };
  const parts = receipt.receiptPaymentParts(sale);
  assert.equal(parts.length, 1);
  assert.equal(parts[0].method, 'cash');
  assert.equal(parts[0].amount, '162.00');
  const payments = [{ method: 'cash', amount: '100.00' }, { method: 'card', amount: '62.00' }];
  assert.deepEqual(receipt.receiptPaymentParts({ ...sale, payments }), payments);
  assert.equal(receipt.receiptPaymentParts({ ...sale, paymentMethod: null }).length, 0);
  let html;
  await printReceipt(sale, {
    document: { write(text) { html = text; }, close() {} }, focus() {}, print() {},
  });
  assert.match(html, /<span>190 с<\/span>/);
  assert.match(html, /<span>−28 с<\/span>/);
  assert.match(html, /<span>Нак акча<\/span><span>162 с<\/span>/);
  assert.match(html, /QA &lt;рахмат&gt;/);
});

test('a promotion is printed by its name next to the dish discounts of the menu', async () => {
  const lines = (order) => JSON.parse(JSON.stringify(format.discountLines(order)));
  assert.deepEqual(lines({ discountAmount: '37.00', promotionAmount: '27.00', promotionName: 'Счастливые часы' }),
    [{ name: null, label: 'Скидка', amount: 10 }, { name: 'Счастливые часы', label: 'Скидка', amount: 27 }]);
  assert.deepEqual(lines({ discountAmount: '28.00' }), [{ name: null, label: 'Скидка', amount: 28 }]);
  assert.deepEqual(lines({ discountAmount: '0', promotionAmount: '0' }), []);
  const sale = {
    orderNumber: '2', tableNumber: 1, waiter: 'QA', cafeName: 'EDU QA', items: [], date: '2026-12-19T08:00:00Z', thanks: '',
    totalAmount: '280.00', discountAmount: '37.00', promotionAmount: '27.00', promotionName: 'Счастливые <часы>',
    finalAmount: '243.00', paymentMethod: 'cash',
  };
  let html;
  await printReceipt(sale, { document: { write(text) { html = text; }, close() {} }, focus() {}, print() {} });
  assert.match(html, /<span>280 с<\/span>/);
  assert.match(html, /<span>Скидка<\/span><span>−10 с<\/span>/);
  assert.match(html, /<span>Счастливые &lt;часы&gt;<\/span><span>−27 с<\/span>/);
});

test('a guest of ordo + sees on the receipt what the bonuses have paid and what has come', async () => {
  const sale = {
    orderNumber: '3', tableNumber: 1, waiter: 'QA', cafeName: 'EDU QA', items: [], date: '2026-12-23T08:00:00Z', thanks: '',
    totalAmount: '1400.00', discountAmount: '700.00', loyaltyDiscount: '0', loyaltySpent: '700.00', finalAmount: '700.00', paymentMethod: 'cash',
    loyalty: { client: 'Айгуль <А>', earned: '35.00' },
  };
  assert.deepEqual(JSON.parse(JSON.stringify(format.discountLines({ discountAmount: '150', loyaltyDiscount: '100', loyaltySpent: '30' }))),
    [{ name: null, label: 'Скидка', amount: 20 }, { name: null, label: 'Скидка клиента', amount: 100 }, { name: null, label: 'Бонусами', amount: 30 }]);
  let html;
  const page = { document: { write(text) { html = text; }, close() {} }, focus() {}, print() {} };
  await printReceipt(sale, page);
  assert.match(html, /<span>Бонусами<\/span><span>−700 с<\/span>/);
  assert.match(html, /<span>Клиент<\/span><span>Айгуль &lt;А&gt;<\/span>/);
  assert.match(html, /<span>Начислено бонусов<\/span><span>\+35 с<\/span>/);
  await printReceipt({ ...sale, loyalty: null, loyaltySpent: '0' }, page);
  assert.doesNotMatch(html, /Клиент|бонус/i);
});

test('nonfiscal template prints sales by tax and the escaped order comment only when selected', async () => {
  const sale = {
    orderNumber: '1', tableNumber: 1, source: 'pos', waiter: 'Кассир', cafeName: 'EDU QA',
    date: '2026-12-01T12:00:00Z', thanks: '', items: [], paymentMethod: 'cash',
    totalAmount: 162, finalAmount: 162, comment: 'Спасибо <гость>',
    taxes: [
      { name: 'Кухня', rate: 12, salesAmount: 112, amount: 12 },
      { name: 'Бар', rate: 0, salesAmount: 50, amount: 0 },
    ],
  };
  async function render(settings = {}, options = {}) {
    let html;
    await printReceipt({ ...sale, ...settings }, {
      document: { write(text) { html = text; }, close() {} }, focus() {}, print() {},
    }, options);
    return html;
  }
  const legacy = await render();
  assert.match(legacy, /В т. ч. Кухня/);
  assert.doesNotMatch(legacy, /Продажи по налогу|Спасибо/);
  const flags = { receiptPrintTaxTotals: true, receiptPrintComment: true };
  const enabled = await render(flags);
  assert.match(enabled, /Продажи по налогу · Кухня[^<]*<\/span><span>112/);
  assert.match(enabled, /Продажи по налогу · Бар[^<]*<\/span><span>50/);
  assert.match(enabled, /Спасибо &lt;гость&gt;/);
  assert.doesNotMatch(enabled, /<гость>/);
  assert.doesNotMatch(await render(flags, { fiscal: { simulated: true } }), /Продажи по налогу|Спасибо/);
  assert.doesNotMatch(await render(flags, { preliminary: true }), /Продажи по налогу|Спасибо/);
  assert.match(await render({ ...flags, receiptLanguage: 'ky' }), /Салык боюнча сатуу суммасы/);
});

test('receipt uses the Bishkek business date, selected language, settings, and one row per tender', async () => {
  let html = '';
  let resolvePrint;
  const printed = new Promise((resolve) => { resolvePrint = resolve; });
  await printReceipt({
    orderNumber: '1', tableNumber: 1, source: 'pos', waiter: 'Кассир',
    cafeName: 'EDU Cafe', address: 'Скрытый адрес', date: '2026-10-03T18:04:00.000Z',
    thanks: receipt.DEFAULT_RECEIPT_TEXT, receiptLanguage: 'ky', receiptPrintAddress: false,
    items: [], totalAmount: 150, finalAmount: 150, paymentMethod: 'mixed',
    payments: [{ method: 'cash', amount: 100 }, { method: 'qr', amount: 50 }],
  }, {
    document: { write: (value) => { html = value; }, close() {} },
    focus() {},
    print: resolvePrint,
  });
  await printed;
  assert.match(html, /<html lang="ky">/);
  assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1">/);
  assert.match(html, /body\s*\{[^}]*\bwidth:\s*80mm;/);
  assert.match(html, /Товардык чек/);
  assert.match(html, /04\.10\.2026(?:,)?\s00:04/);
  assert.doesNotMatch(html, /Скрытый адрес/);
  assert.match(html, /class="muted">Төлөм</);
  assert.match(html, /class="pair payment"><span>Нак акча<\/span><span>100/);
  assert.match(html, /class="pair payment"><span>QR-код<\/span><span>50/);
});
