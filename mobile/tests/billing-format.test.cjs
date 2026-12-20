const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(name, dependencies = {}) {
  const source = fs.readFileSync(path.join(__dirname, '../src', name), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const module = { exports: {} };
  vm.runInNewContext(outputText, {
    module, exports: module.exports, Intl,
    require: (dependency) => {
      if (!(dependency in dependencies)) throw new Error(`Unexpected dependency: ${dependency}`);
      return dependencies[dependency];
    },
  });
  return module.exports;
}

const format = load('utils/format.ts');
const billing = load('features/settings/billing/billing-format.ts', { '@/utils/format': format, '@/services/api/billing': {} });

test('invoice and plan statuses read as in the PWA billing page', () => {
  assert.deepEqual({ ...billing.invoiceStatus({ status: 'pending', overdue: false }) }, { label: 'Ожидает оплаты', tone: 'warning' });
  assert.deepEqual({ ...billing.invoiceStatus({ status: 'pending', overdue: true }) }, { label: 'Просрочен', tone: 'danger' });
  assert.deepEqual({ ...billing.invoiceStatus({ status: 'paid', overdue: false }) }, { label: 'Оплачен', tone: 'success' });
  assert.deepEqual({ ...billing.invoiceStatus({ status: 'cancelled', overdue: false }) }, { label: 'Отменён', tone: 'muted' });
  assert.equal(billing.planState('trial').label, 'Пробный период');
  assert.equal(billing.planState('trial').tone, 'info');
  assert.equal(billing.productState('not_connected').label, 'Не подключена');
  // A state a newer server adds shows as a grey label instead of breaking the page.
  assert.equal(billing.planState('frozen').tone, 'muted');
  assert.equal(billing.OWNERSHIP_LABEL.lifetime, 'Лицензия навсегда');
});

test('prices, months and phrases', () => {
  assert.equal(billing.monthlyPrice(null), 'Бесплатно');
  assert.equal(billing.monthlyPrice('0.00'), 'Бесплатно');
  assert.equal(billing.monthlyPrice('1500'), `${format.money('1500')}/мес`);
  assert.deepEqual([1, 2, 5, 11, 12, 21, 22, 25, 111].map(billing.monthsLabel),
    ['1 месяц', '2 месяца', '5 месяцев', '11 месяцев', '12 месяцев', '21 месяц', '22 месяца', '25 месяцев', '111 месяцев']);
  assert.equal(billing.fill('Всего неоплаченных счетов: {count} на {total}', { count: '2', total: '3 000 с' }),
    'Всего неоплаченных счетов: 2 на 3 000 с');
  assert.equal(billing.fill('{date} чейин', { date: '12.12.2026' }), '12.12.2026 чейин');
  assert.equal(billing.paymentPurpose({ number: 100001 }, 'Кафе'), 'Оплата по счёту № 100001, Кафе');
  assert.equal(billing.telLink('+996 (500) 12-34-56'), 'tel:+996500123456');
  assert.equal(billing.longDate(null), '—');
  assert.equal(billing.shortDate('2026-12-12T09:00:00Z'), new Date('2026-12-12T09:00:00Z').toLocaleDateString('ru-RU'));
});

test('the printable invoice lists the lines and escapes every value', () => {
  const invoice = {
    id: 'i', number: 100002, status: 'pending', overdue: false, issuedAt: '2026-12-01T09:00:00Z', dueDate: '2026-12-10T09:00:00Z',
    periodStart: '2026-12-01T09:00:00Z', periodEnd: '2026-12-31T09:00:00Z', total: '2500', comment: '<b>note</b>',
    paidAt: null, paymentNote: null, cancelledAt: null,
    lines: [
      { id: 'a', kind: 'plan', title: 'EDU POS', months: 1, unitPrice: '2000', amount: '2000' },
      { id: 'b', kind: 'custom', title: 'Настройка <script>', months: 1, unitPrice: '500', amount: '500' },
    ],
  };
  const payment = { recipientName: null, recipientInn: '123', bankName: null, bankBik: null, bankAccount: null };
  const html = billing.billingInvoiceHtml(invoice, { cafeName: 'Кафе & Ко', payer: { name: null }, payment });
  assert.match(html, /Счёт на оплату № 100002/);
  assert.match(html, /EDU POS \(/);
  assert.match(html, /<td class="num">1 мес\.<\/td>/);
  assert.match(html, /Настройка &lt;script&gt;/);
  assert.match(html, /&lt;b&gt;note&lt;\/b&gt;/);
  assert.match(html, /Кафе &amp; Ко/);
  assert.match(html, /ИНН 123/);
  assert.match(html, /Оплатить до /);
  assert.doesNotMatch(html, /<script>/);
});
