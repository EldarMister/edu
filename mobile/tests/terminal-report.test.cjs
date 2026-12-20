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
  presetPeriod, reportInputValue, reportDayStart, reportDate, reportRange, kindLabel, stationLabel, reportPayments, receiptDateTime,
  terminalReportHtml, reportTitle, reportStamp, reportSummary, openGroups, stationTotals, stationDiscounts, reportMoment, cancellationPlace,
} = mod.exports;

test('the presets cover whole days from 00:00 to 23:59, as in the PWA form', () => {
  const now = new Date(2026, 11, 11, 15, 42);
  assert.deepEqual(plain(presetPeriod('today', now)), { from: '2026-12-11T00:00', to: '2026-12-11T23:59' });
  assert.deepEqual(plain(presetPeriod('yesterday', now)), { from: '2026-12-10T00:00', to: '2026-12-10T23:59' });
  assert.deepEqual(plain(presetPeriod('week', now)), { from: '2026-12-05T00:00', to: '2026-12-11T23:59' });
  // A month and a year turn over with the days.
  assert.equal(reportInputValue(reportDayStart(1, new Date(2026, 11, 31, 23, 59))), '2027-01-01T00:00');
});

test('«Заканчивая» takes in its whole last minute and a backwards period asks nothing', () => {
  assert.deepEqual(plain(reportRange('2026-12-11T00:00', '2026-12-11T23:59')), {
    from: new Date(2026, 11, 11, 0, 0).toISOString(), to: new Date(2026, 11, 12, 0, 0).toISOString(),
  });
  assert.equal(reportRange('2026-12-11T10:00', '2026-12-11T09:00'), null);
  assert.equal(reportRange('2026-12-11T10:00', '2026-12-11T9:'), null);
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
  range: { from: new Date(2026, 11, 11, 0, 0).toISOString(), to: new Date(2026, 11, 12, 0, 0).toISOString() },
  totals: { revenue: 1500, checks: 3, cash: 500, card: 700, qr: 300, other: 0, discount: 50, service: 120, refunded: 0, deliveryFee: 0, salary: 75 },
  waiters: [{ id: 'w1', name: 'Айбек <b>', checks: 3, amount: 1500, service: 120, salary: 75 }],
  kinds: [{ kind: 'dine_in', checks: 2, amount: 1000 }, { kind: 'delivery', checks: 1, amount: 500 }],
  stations: [{ station: 'kitchen', amount: 900, gross: 950, discount: 50 }, { station: 'none', amount: 600, gross: 600, discount: 0 }],
  products: [{ name: 'Плов', quantity: 2, price: 300, amount: 600 }],
  promotions: [{ name: 'Счастливый час', checks: 1, amount: 30 }],
  open: {
    orders: 2, amount: 800, waiters: [{ id: 'w1', name: 'Айбек', orders: 2, amount: 800 }],
    working: { orders: 1, amount: 300, waiters: [{ id: 'w1', name: 'Айбек', orders: 1, amount: 300 }] },
    awaiting: { orders: 1, amount: 500, waiters: [{ id: 'w1', name: 'Айбек', orders: 1, amount: 500 }] },
  },
  cancellations: { quantity: 1, amount: 200, rows: [{ at: new Date(2026, 11, 11, 13, 5).toISOString(), orderNumber: '000042', kind: 'dine_in',
    table: { number: 4, name: null }, waiter: 'Айбек', by: 'Админ', name: 'Лагман', quantity: 1, amount: 200, reason: 'Долго' }] },
};
const options = {
  printedBy: 'Касса & Ко', stations: [], cafeName: 'Чайхана', cashier: 'Все кассиры', byProduct: true, locale: 'ru',
  translate: (label) => label, money: (value) => `${value} с`, printedAt: '2026-12-11T10:00:00.000Z',
};

test('the screen helpers follow the PWA report', () => {
  assert.equal(reportTitle(report.range, (text) => text), 'Отчёт за 11 декабря 2026');
  assert.equal(reportTitle({ from: report.range.from, to: new Date(2026, 11, 14).toISOString() }, (text) => text), 'Отчёт за 11 декабря 2026 — 13 декабря 2026');
  assert.equal(reportStamp(new Date(2026, 11, 11, 9, 5).toISOString()), '11 декабря 2026 09:05');
  assert.deepEqual(plain(reportSummary(report.totals)), { gross: 1550, discount: 50, refunded: 0 });
  assert.deepEqual(plain(openGroups(report.open).map((group) => group.label)), ['В работе', 'Ждут оплату']);
  assert.deepEqual(plain(openGroups({ orders: 1, amount: 5, waiters: [] }).map((group) => group.label)), ['Открыты']);
  assert.deepEqual(plain(stationTotals(report.stations)), { gross: 1550, discount: 50, amount: 1500 });
  assert.equal(stationDiscounts(report.stations), true);
  assert.equal(stationDiscounts([{ station: 'kitchen', amount: 900 }]), false);
  assert.equal(reportMoment(report.cancellations.rows[0].at, report.range), '13:05');
  assert.equal(reportMoment(report.cancellations.rows[0].at, { from: report.range.from, to: new Date(2026, 11, 14).toISOString() }), '11.12 13:05');
  assert.equal(cancellationPlace(report.cancellations.rows[0], (text) => text), 'Стол 4');
  assert.equal(cancellationPlace({ ...report.cancellations.rows[0], table: null, kind: 'pickup' }, (text) => text), 'Самовывоз');
});

test('the printed report carries every section and escapes names', () => {
  const html = terminalReportHtml(report, options);
  for (const text of ['Отчёт за 11 декабря 2026', 'Заведение', 'Чайхана', 'Все кассиры', 'Плов', 'Кол-во заказов', 'С учётом скидок',
    'Оплаты', 'Средний чек', 'Акция «Счастливый час» · 1', 'Сейчас открыто', 'В работе', 'Ждут оплату', 'Всего открыто · 2',
    'По официантам', 'Обсл.: 120 с', 'По типам заказов', 'В зале · 2', 'По цехам', 'Сумма по цехам', 'Без цеха', 'Отмены',
    'Лагман −1', '№42', 'Стол 4', 'Отменил: Админ', 'Причина: Долго', 'Напечатан: 11.12.2026, 16:00 · Касса &amp; Ко',
    'Айбек &lt;b&gt;', 'Обслуживание']) {
    assert.ok(html.includes(text), text);
  }
  assert.ok(!html.includes('<b>'));
  // Zero lines stay out, as in the PWA.
  assert.ok(!html.includes('Возвраты'));
  assert.ok(!html.includes('Другое'));
  assert.ok(html.includes('width: 80mm'));
});

test('an empty period and a report without dishes are printed as the screen shows them', () => {
  const html = terminalReportHtml({
    ...report, waiters: [], stations: [], products: [], promotions: undefined, cancellations: { quantity: 0, amount: 0, rows: [] },
    open: { orders: 0, amount: 0, waiters: [] },
  }, { ...options, byProduct: false });
  assert.ok(html.includes('Открытых заказов нет'));
  assert.ok(html.includes('За период нет закрытых чеков'));
  assert.ok(html.includes('За период отмен нет'));
  assert.ok(!html.includes('По цехам'));
  assert.ok(!html.includes('<table'));
});
