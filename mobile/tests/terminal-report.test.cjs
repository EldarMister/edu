const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

// The report module is pure: it is loaded as is, without the native screen around it.
const mod = { exports: {} };
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/screens/waiter/terminalReportData.ts', 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
}).outputText, { module: mod, exports: mod.exports, Date });
// Values built inside the sandbox belong to another realm: compare them as plain data.
const plain = (value) => JSON.parse(JSON.stringify(value));
const {
  REPORT_PRESETS, reportInputValue, reportDayStart, reportDate, kindLabel, stationLabel, reportPayments, receiptDateTime, terminalReportHtml,
} = mod.exports;

test('the presets cover today, yesterday and seven days ending tonight', () => {
  const now = new Date(2026, 11, 11, 15, 42);
  const range = (key) => {
    const preset = REPORT_PRESETS.find((item) => item.key === key);
    return [reportInputValue(reportDayStart(preset.from, now)), reportInputValue(reportDayStart(preset.to, now))];
  };
  assert.deepEqual(range('today'), ['2026-12-11T00:00', '2026-12-12T00:00']);
  assert.deepEqual(range('yesterday'), ['2026-12-10T00:00', '2026-12-11T00:00']);
  assert.deepEqual(range('week'), ['2026-12-05T00:00', '2026-12-12T00:00']);
  // A month and a year turn over with the days.
  assert.equal(reportInputValue(reportDayStart(1, new Date(2026, 11, 31, 23, 59))), '2027-01-01T00:00');
});

test('a period field is a moment only when it is typed in full and exists', () => {
  assert.equal(reportDate('2026-12-11T09:30').getTime(), new Date(2026, 11, 11, 9, 30).getTime());
  assert.equal(reportDate('2026-12-11T9:05').getTime(), new Date(2026, 11, 11, 9, 5).getTime());
  for (const value of ['', '2026-12-11', '2026-12-11T', '2026-12-11T9:3', '2026-12-11T24:00', '2026-12-11T10:60', '2026-02-31T10:00', '2026-13-01T10:00', 'T10:00']) {
    assert.equal(reportDate(value), null, value);
  }
});

test('receipt time follows the cafe clock whatever the phone is set to', () => {
  assert.equal(receiptDateTime('2026-12-11T08:05:00.000Z'), '11.12.2026, 14:05');
  assert.equal(receiptDateTime('2026-12-31T19:30:00.000Z'), '01.01.2027, 01:30');
});

test('labels of order kinds, stations and payment methods match the PWA report', () => {
  assert.equal(kindLabel('dine_in'), 'В зале');
  assert.equal(kindLabel('delivery'), 'Доставка');
  assert.equal(kindLabel('pickup'), 'Самовывоз');
  assert.equal(stationLabel('none'), 'Без цеха');
  assert.equal(stationLabel('kitchen'), 'Кухня');
  assert.equal(stationLabel('bar'), 'Бар');
  assert.equal(stationLabel('st1', [{ id: 'st1', name: 'Мангал' }]), 'Мангал');
  assert.equal(stationLabel('kitchen', [{ id: 'kitchen', name: 'Горячий цех' }]), 'Горячий цех');
  const totals = { cash: 100, card: 200, qr: 300, other: 0 };
  assert.deepEqual(plain(reportPayments(totals).map((row) => row.label)), ['Наличные', 'Карта', 'QR']);
  assert.deepEqual(plain(reportPayments({ ...totals, other: 5 }).map((row) => row.label)), ['Наличные', 'Карта', 'QR', 'Другое']);
});

const report = {
  range: { from: '2026-12-10T18:00:00.000Z', to: '2026-12-11T18:00:00.000Z' },
  totals: { revenue: 1500, checks: 3, cash: 500, card: 700, qr: 300, other: 0, discount: 50, service: 120, refunded: 0, deliveryFee: 0, salary: 75 },
  waiters: [{ id: 'w1', name: 'Айбек <b>', checks: 3, amount: 1500, salary: 75 }],
  kinds: [{ kind: 'dine_in', checks: 2, amount: 1000 }, { kind: 'delivery', checks: 1, amount: 500 }],
  stations: [{ station: 'kitchen', amount: 900 }, { station: 'none', amount: 600 }],
  open: { orders: 0, amount: 0, waiters: [] },
};
const options = { cashier: 'Касса & Ко', locale: 'ru', translate: (label) => label, money: (value) => `${value} с`, printedAt: '2026-12-11T10:00:00.000Z' };

test('the printed report carries every section and escapes names', () => {
  const html = terminalReportHtml(report, options);
  for (const text of ['Отчёт за период', 'Выручка', 'Сейчас открыто', 'По официантам', 'По типам заказов', 'По цехам',
    '11.12.2026, 00:00 — 12.12.2026, 00:00', 'Напечатан: 11.12.2026, 16:00 · Касса &amp; Ко', 'Открытых заказов нет',
    'Айбек &lt;b&gt;', 'В зале · 2', 'Без цеха', 'Обслуживание', '−50 с']) {
    assert.ok(html.includes(text), text);
  }
  assert.ok(!html.includes('<b>'));
  // Zero lines stay out, as in the PWA.
  assert.ok(!html.includes('Возвраты'));
  assert.ok(!html.includes('Другое'));
  assert.ok(html.includes('width: 80mm'));
});

test('open orders and an empty period are printed as the screen shows them', () => {
  const html = terminalReportHtml({
    ...report, waiters: [], stations: [],
    open: { orders: 2, amount: 800, waiters: [{ id: 'w1', name: 'Айбек', orders: 2, amount: 800 }] },
  }, options);
  assert.ok(html.includes('Айбек · 2'));
  assert.ok(html.includes('Итого · 2'));
  assert.ok(html.includes('За период нет закрытых чеков'));
  assert.ok(!html.includes('По цехам'));
  assert.ok(!html.includes('<table>'));
});
