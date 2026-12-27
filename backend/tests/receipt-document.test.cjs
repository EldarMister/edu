require('ts-node/register/transpile-only');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { Prisma } = require('@prisma/client');
const { buildReceiptDocument } = require('../src/receipt-prints/receipt-document.ts');
const { ReceiptPrintsService } = require('../src/receipt-prints/receipt-prints.service.ts');

// The till prints the receipt from the web page, the print program from this document: a guest must not see a difference.
function loadWeb(name, dependencies = {}) {
  const source = fs.readFileSync(path.join(__dirname, '../../frontend/src', name + '.ts'), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const exports = {};
  vm.runInNewContext(code, { exports, setTimeout, require: (dependency) => dependencies[dependency] ?? require(dependency) });
  return exports;
}
const format = loadWeb('lib/format');
const i18n = loadWeb('lib/i18n', { '@/store/locale': {} });
const { printReceipt } = loadWeb('features/waiter/printReceipt', {
  qrcode: { default: require('qrcode') }, '@/lib/format': format, '@/lib/i18n': i18n, '@/lib/receipt': loadWeb('lib/receipt', { '@/lib/i18n': i18n }),
});

const clean = (text) => text.replace(/\s+/g, ' ').trim();

async function webTexts(receipt, options) {
  let html = '';
  await printReceipt(JSON.parse(JSON.stringify(receipt)), { document: { write: (text) => { html = text; }, close() {} }, focus() {}, print() {} }, options);
  return html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>'))
    .replace(/<img class="receipt-logo"[^>]*>/, '<i>[logo]</i>').replace(/<img class="fiscal-qr"[^>]*>/, '<i>[qr]</i>')
    .split(/<[^>]*>/).map((text) => clean(text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')))
    .filter(Boolean);
}

function documentTexts({ blocks }) {
  return blocks.flatMap((block) => {
    if (block.kind === 'image') return ['[logo]'];
    if (block.kind === 'qr') return ['[qr]'];
    if (block.kind === 'text') return [block.text];
    if (block.kind === 'pair') return [block.left, block.right];
    if (block.kind === 'items') return [...block.head, ...block.rows.flatMap((row) => row.guest ? [row.name, row.sum] : row.cells.flatMap((cell) => cell.split('\n')))];
    return [];
  }).map(clean);
}

const amount = (value) => new Prisma.Decimal(value);
const item = (name, quantity, price, sum, extra = {}) => ({
  dishNameSnapshot: name, dishVariantNameSnapshot: null, quantity, priceSnapshot: amount(price), finalPrice: amount(sum), guestNumber: null, ...extra,
});
const receipt = (extra = {}) => ({
  receiptLanguage: 'ru', receiptPrintCafeName: true, receiptPrintAddress: true, receiptPrintPhone: true, receiptPrintComment: false,
  receiptPrintTaxTotals: false, comment: null, receiptLogoData: null, cafeName: 'Кафе «Ала-Тоо»', address: 'Бишкек, Чуй 1', phone: '996555112233',
  phone2: '', instagram: null, website: null, orderNumber: '№000042', orderSourceNameSnapshot: null, tableNumber: 7, source: 'pos', waiter: 'Айбек',
  date: '2026-12-23T08:05:00.000Z', items: [item('Лагман', 2, '250', '500'), item('Чай', 1, '45.5', '45.5', { dishVariantNameSnapshot: '0,5 л' })],
  taxes: [], totalAmount: amount('545.5'), discountAmount: amount(0), promotionName: null, promotionAmount: amount(0), loyaltyDiscount: amount(0),
  loyaltySpent: amount(0), loyalty: null, serviceChargeAmount: amount(0), deliveryFee: amount(0), packagingFee: amount(0), packagingCharges: null,
  roundingAmount: amount(0), finalAmount: amount('545.5'), paymentMethod: 'cash', payments: [{ method: 'cash', amount: '545.5', source: 'normal' }],
  thanks: 'Спасибо за покупку!', ...extra,
});
const full = receipt({
  receiptLogoData: 'data:image/png;base64,AAAA', phone2: '+996 700 11-22-33', instagram: '@alatoo', website: 'alatoo.kg', receiptPrintComment: true,
  receiptPrintTaxTotals: true, comment: 'Без <лука> & "острого"',
  items: [item('Плов', 1, '300', '300', { guestNumber: 2 }), item('Манты', 3, '1200', '3600', { guestNumber: 1 }), item('Хлеб', 1, '20', '20')],
  taxes: [{ id: '1', name: 'НДС', type: 'vat', rate: amount('12'), salesAmount: amount('3500'), amount: amount('375') }],
  totalAmount: amount('3920'), discountAmount: amount('520.25'), promotionName: 'Счастливые <часы>', promotionAmount: amount('300'),
  loyaltyDiscount: amount('100'), loyaltySpent: amount('20.25'), loyalty: { client: 'Айгуль', earned: amount('35') },
  serviceChargeAmount: amount('392'), deliveryFee: amount('150'), packagingFee: amount('30'),
  packagingCharges: [{ name: 'Контейнер', quantity: '2', price: '15', amount: '30' }], roundingAmount: amount('0.75'), finalAmount: amount('3971'),
  paymentMethod: 'mixed', payments: [{ method: 'cash', amount: '971' }, { method: 'card', amount: '2000' }, { method: 'qr', amount: '1000' }],
});

const cases = {
  'a plain receipt': [receipt()],
  'a bill before payment': [receipt({ paymentMethod: null, payments: [] }), { preliminary: true }],
  'everything a receipt can carry': [full],
  'everything in Kyrgyz': [{ ...full, receiptLanguage: 'ky' }],
  'a receipt without the venue\'s details': [receipt({ receiptPrintCafeName: false, receiptPrintAddress: false, receiptPrintPhone: false, thanks: '' })],
  'modifiers the guest paid for': [receipt({ items: [item('Латте', 2, '320', '640', { modifiers: [
    { name: 'Сироп <карамель>', quantity: 2, amount: amount('80') }, { name: 'Овсяное', quantity: 1, amount: amount('60') }] }), item('Чай', 1, '45.5', '45.5')] })],
  'an online delivery': [receipt({ source: 'delivery', waiter: 'Онлайн-заказ', receiptLanguage: 'ky' })],
  'a pickup order paid without a method': [receipt({ source: 'pickup', paymentMethod: null, payments: [], thanks: 'Ждём вас снова!' })],
};
for (const [name, [data, options = {}]] of Object.entries(cases)) {
  test(`the print program and the till print the same: ${name}`, async () => {
    assert.deepEqual(documentTexts(buildReceiptDocument(data, options)), await webTexts(data, options));
  });
}

test('the receipt explains the price of a dish by its paid modifiers', () => {
  const { paidModifiers } = require('../src/warehouse/menu-modifiers.ts');
  const modifiers = paidModifiers([{ name: 'Обычное', price: '0', quantity: 1 }, { name: 'Сироп', price: '40', quantity: 2 }, { name: 'Сыр', price: '15.5', quantity: 1 }]);
  const { blocks } = buildReceiptDocument(receipt({ items: [item('Латте', 1, '275.5', '275.5', { modifiers })] }));
  assert.deepEqual(blocks.find(({ kind }) => kind === 'items').rows[0].cells[0].split('\n').map(clean), ['Латте', '+ Сироп ×2 80 с', '+ Сыр 15,50 с']);
  assert.deepEqual(paidModifiers(null), []);
});

test('the print program and the till print the same fiscal receipt', async () => {
  const hidden = receipt({ receiptPrintCafeName: false, receiptPrintAddress: false, receiptPrintPhone: false });
  const issued = { success: true, fiscalReceiptNumber: '17', fiscalSign: '900123', qrCode: 'https://tax.salyk.kg/check?n=17' };
  const print = (fiscal) => ({ fiscal: { receiptNumber: fiscal.fiscalReceiptNumber, sign: fiscal.fiscalSign, qrCode: fiscal.qrCode, simulated: fiscal.simulated } });
  for (const fiscal of [issued, { ...issued, simulated: true }, { success: true, fiscalReceiptNumber: '18' }]) {
    assert.deepEqual(documentTexts(buildReceiptDocument(hidden, { fiscal })), await webTexts(hidden, print(fiscal)));
  }
  const qr = buildReceiptDocument(hidden, { fiscal: issued }).blocks.find((block) => block.kind === 'qr');
  assert.ok(qr.rows.length >= 21 && qr.rows.every((row) => row.length === qr.rows.length && /^[01]+$/.test(row)), 'the code is a square of dots');
  assert.match(qr.rows[0], /^1111111.*1111111$/, 'with the finder patterns in its corners');
  // The register refused: an ordinary receipt goes out.
  assert.deepEqual(documentTexts(buildReceiptDocument(hidden, { fiscal: { success: false, error: 'нет связи' } })), await webTexts(hidden));
});

function service({ request, settings = {}, register = { id: 'till', number: 1, name: 'Касса 1' }, fiscalizeOrder = async () => null }) {
  const queries = [];
  const db = { receiptPrintRequest: {
    findUnique: async () => request ?? null,
    findMany: async (query) => { queries.push(query); return []; },
  } };
  const payments = { receipt: async (actor, orderId, print) => { queries.push({ actor: actor.id, orderId, print }); return receipt(); } };
  const venue = { ensure: async () => ({ cafeName: 'Ала-Тоо', ...settings }), receiptPrintRegister: async () => register };
  return { queries, api: new ReceiptPrintsService(db, {}, { fiscalizeOrder }, {}, payments, venue) };
}
const cashier = { id: 'cashier', name: 'Нурлан', role: 'WAITER' };
const taken = { id: 'r1', orderId: 'o1', type: 'receipt', status: 'approved', decidedById: 'cashier' };

test('the print program polls the venue, its till and only the requests of the last 15 minutes', async () => {
  const on = service({});
  assert.deepEqual(await on.api.station(cashier), {
    cafeName: 'Ала-Тоо', employee: { id: 'cashier', name: 'Нурлан' }, register: { id: 'till', number: 1, name: 'Касса 1' }, till: null, requests: [],
  });
  const { status, createdAt } = on.queries[0].where;
  assert.equal(status, 'pending');
  assert.ok(Math.abs(Date.now() - createdAt.gte.getTime() - 15 * 60_000) < 5000);
  const off = service({ register: null });
  assert.equal((await off.api.station(cashier)).register, null);
  assert.equal(off.queries.length, 0, 'printing is off: the requests wait at the till');
});

test('only the employee who took the request gets its document, and only until it is printed', async () => {
  const own = service({ request: taken });
  const document = await own.api.document(cashier, 'r1');
  assert.equal(document.title, 'Товарный чек №42');
  assert.equal(document.warning, null);
  assert.deepEqual(own.queries, [{ actor: 'cashier', orderId: 'o1', print: { requestId: 'r1' } }]);
  await assert.rejects(service({ request: { ...taken, decidedById: 'other' } }).api.document(cashier, 'r1'), { status: 403 });
  await assert.rejects(service({ request: { ...taken, status: 'printed' } }).api.document(cashier, 'r1'), { status: 400 });
  await assert.rejects(service({ request: { ...taken, status: 'pending', decidedById: null } }).api.document(cashier, 'r1'), { status: 403 });
  await assert.rejects(service({}).api.document(cashier, 'gone'), { status: 404 });
});

test('a failing fiscal register warns but does not stop the receipt, and a bill never reaches it', async () => {
  const refused = await service({ request: taken, fiscalizeOrder: async () => ({ success: false, error: 'смена закрыта' }) }).api.document(cashier, 'r1');
  assert.equal(refused.title, 'Товарный чек №42');
  assert.equal(refused.warning, 'ККМ вернула ошибку: смена закрыта');
  const down = await service({ request: taken, fiscalizeOrder: async () => { throw new Error('нет связи'); } }).api.document(cashier, 'r1');
  assert.equal(down.warning, 'ККМ недоступна: нет связи');
  const bill = await service({ request: { ...taken, type: 'preliminary' }, fiscalizeOrder: async () => assert.fail('a bill is not fiscal') }).api.document(cashier, 'r1');
  assert.equal(bill.title, 'Счёт №42');
  const issued = await service({ request: taken, fiscalizeOrder: async () => ({ success: true, fiscalReceiptNumber: '17' }) }).api.document(cashier, 'r1');
  assert.equal(issued.title, 'Фискальный чек №42');
});
