const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

// The Atlas API module: its pure helpers are loaded with the hooks' dependencies stubbed out.
const source = fs.readFileSync(path.join(__dirname, '../src/services/api/atlas.ts'), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const stubs = {
  '@tanstack/react-query': { useMutation: () => ({}), useQuery: () => ({}), useQueryClient: () => ({}) },
  'expo-file-system/legacy': { cacheDirectory: 'file:///cache/', EncodingType: { UTF8: 'utf8' }, writeAsStringAsync: async () => undefined },
  'expo-sharing': { isAvailableAsync: async () => true, shareAsync: async () => undefined },
  '@/lib/api': { api: {} },
};
const mod = { exports: {} };
vm.runInNewContext(compiled, {
  module: mod, exports: mod.exports, Date, Math, Number, String,
  require: (name) => {
    if (!(name in stubs)) throw new Error(`Unexpected dependency: ${name}`);
    return stubs[name];
  },
});
const plain = (value) => JSON.parse(JSON.stringify(value));
const {
  ATLAS_NAV, atlasTabs, atlasOpensLabel, atlasHoursLines, atlasPaymentsLabel, atlasPaymentText, atlasAgo, atlasNiceMax,
  atlasMinutes, atlasPercent, atlasMenuFileName,
} = mod.exports;
const ru = (text) => text;

test('the cabinet tabs follow the rights: orders by «Заказы», the rest by «Меню»', () => {
  assert.deepEqual(plain(ATLAS_NAV.map(({ key }) => key)), ['orders', 'menu', 'analytics', 'settings']);
  assert.deepEqual(plain(atlasTabs(true, true).map(({ key }) => key)), ['orders', 'menu', 'analytics', 'settings']);
  assert.deepEqual(plain(atlasTabs(false, true).map(({ key }) => key)), ['orders']);
  assert.deepEqual(plain(atlasTabs(true, false).map(({ key }) => key)), ['menu', 'analytics', 'settings']);
  assert.deepEqual(plain(atlasTabs(false, false)), []);
});

test('the opening time reads in Bishkek time, as the Atlas client sees it', () => {
  const now = new Date('2026-12-21T10:00:00Z'); // Monday 16:00 in Bishkek
  assert.equal(atlasOpensLabel('2026-12-21T12:00:00Z', ru, now), 'сегодня в 18:00');
  assert.equal(atlasOpensLabel('2026-12-22T03:00:00Z', ru, now), 'завтра в 09:00');
  assert.equal(atlasOpensLabel('2026-12-24T03:30:00Z', ru, now), 'в Чт в 09:30');
  // Past midnight in Bishkek is already the next day, though UTC still says the 21st.
  assert.equal(atlasOpensLabel('2026-12-21T19:00:00Z', ru, now), 'завтра в 01:00');
});

test('the weekday and the time get their own words in another language', () => {
  const ky = { 'в Чт': 'бейшемби', в: 'саат', сегодня: 'бүгүн' };
  const t = (text) => ky[text] ?? text;
  const now = new Date('2026-12-21T10:00:00Z');
  assert.equal(atlasOpensLabel('2026-12-24T03:30:00Z', t, now), 'бейшемби саат 09:30');
  assert.equal(atlasOpensLabel('2026-12-21T12:00:00Z', t, now), 'бүгүн саат 18:00');
});

test('working hours join neighbouring days with the same hours', () => {
  const days = [1, 2, 3, 4, 5].map((day) => ({ day, closed: false, open: '09:00', close: '22:00' }))
    .concat([{ day: 6, closed: false, open: '10:00', close: '23:00' }, { day: 7, closed: true }]);
  assert.deepEqual(plain(atlasHoursLines(days, ru)), ['Пн–Пт 09:00–22:00', 'Сб 10:00–23:00', 'Вс выходной']);
  // A day missing from the schedule is a day off.
  assert.deepEqual(plain(atlasHoursLines([{ day: 3, closed: false, open: '08:00', close: '20:00' }], ru)),
    ['Пн–Вт выходной', 'Ср 08:00–20:00', 'Чт–Вс выходной']);
});

test('payments: an older Atlas sends no methods, then cash and QR when the code is uploaded', () => {
  assert.equal(atlasPaymentsLabel({ paymentQr: true }), 'Наличные и перевод по QR');
  assert.equal(atlasPaymentsLabel({ paymentQr: false }), 'Только наличные, QR-код не загружен');
  assert.equal(atlasPaymentsLabel({ paymentQr: true, payments: { cash: false, qr: true } }), 'Только перевод по QR');
  assert.equal(atlasPaymentsLabel({ paymentQr: true, payments: { cash: true, qr: false } }), 'Только наличные, перевод по QR выключен');
});

test('the order card says how the client pays', () => {
  const order = { paymentMethod: 'CASH', fulfillment: 'DELIVERY', paymentConfirmed: false, paymentClaimed: false };
  assert.equal(atlasPaymentText(order), 'Оплата курьеру при получении');
  assert.equal(atlasPaymentText({ ...order, fulfillment: 'PICKUP' }), 'Оплата при получении');
  assert.equal(atlasPaymentText({ ...order, paymentMethod: 'ONLINE' }), 'Перевод по QR — клиент ещё не оплатил');
  assert.equal(atlasPaymentText({ ...order, paymentMethod: 'ONLINE', paymentClaimed: true }), 'Перевод по QR — клиент отметил оплату');
  assert.equal(atlasPaymentText({ ...order, paymentMethod: 'ONLINE', paymentClaimed: true, paymentConfirmed: true }), 'Перевод по QR — оплата подтверждена');
});

test('«ago», the bar scale, minutes and shares read as in the PWA', () => {
  const now = Date.parse('2026-12-21T10:00:00Z');
  assert.equal(atlasAgo('2026-12-21T09:59:40Z', now, ru), 'только что');
  assert.equal(atlasAgo('2026-12-21T09:55:00Z', now, ru), '5 мин назад');
  assert.equal(atlasAgo('2026-12-21T08:40:00Z', now, ru), '1 ч 20 мин назад');
  assert.deepEqual([0, 3, 4, 5, 9, 11, 33, 160, 901].map(atlasNiceMax), [4, 4, 4, 5, 10, 20, 40, 200, 1000]);
  assert.equal(atlasMinutes(null, 'мин'), '—');
  assert.equal(atlasMinutes(0.4, 'мин'), '< 1 мин');
  assert.equal(atlasMinutes(12, 'мин'), '12 мин');
  assert.equal(atlasPercent(1, 3), '33%');
  assert.equal(atlasPercent(0, 0), '—');
  assert.equal(atlasMenuFileName(new Date('2026-12-21T10:00:00Z')), 'edu-pos-menu-2026-12-21.json');
});
