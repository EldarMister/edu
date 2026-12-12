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
  vm.runInNewContext(outputText, { URL, module, exports: module.exports, require: (name) => {
    if (!(name in imports)) throw new Error(`Unexpected import: ${name}`);
    return imports[name];
  } });
  return module.exports;
}

const timing = load('utils/warehouseTiming.ts');
const form = load('utils/warehousePurchaseForm.ts', {
  '@/services/api/warehouseUnits': load('services/api/warehouseUnits.ts'),
});
const json = (value) => JSON.parse(JSON.stringify(value));
const receiptLine = {
  id: 'line-1', ingredientId: 'rice', ingredientName: 'Рис', quantity: 3, quantityBase: 15000,
  unit: 'Мешок', unitCode: 'Мешок', packageId: 'archived', packageName: 'Мешок', packageFactor: 5000,
  purchasePrice: 100, total: 270, grossTotal: 300,
};

test('invoice attachment lines allow HTTP and HTTPS, retain ordering and reject invalid input', () => {
  assert.deepEqual(json(form.purchaseAttachmentLinks(' https://example.test/a\r\n\r\nhttp://example.test/b ')),
    ['https://example.test/a', 'http://example.test/b']);
  assert.deepEqual(json(form.purchaseAttachmentLinks(' \n ')), []);
  assert.equal(form.purchaseAttachmentLinks('file:///invoice.pdf'), undefined);
  assert.equal(form.purchaseAttachmentLinks('https://example.test/a\ninvoice.pdf'), undefined);
});

test('the previous unit price uses the original saved package factor', () => {
  const saved = form.savedPurchaseLine(receiptLine);
  assert.equal(form.purchaseLastPrice(saved, { unitCode: 'kg', unitPrice: 120 }, undefined, []), 600);
  assert.equal(form.purchaseLastPrice({ ...saved, unit: 'g' }, { unitCode: 'kg', unitPrice: 120 }, undefined, []), 0.12);
});

test('a saved packaged line sends its gross total and the trusted archived package reference', () => {
  const line = form.savedPurchaseLine(receiptLine);
  assert.equal(form.purchaseLineGross(line), 300);
  assert.deepEqual(json(form.purchaseLineInput(line)), {
    ingredientId: 'rice', quantity: 3, packageId: 'archived', purchaseItemId: 'line-1', total: 300, taxId: null,
  });
  assert.equal(form.changePurchaseLineUnit(line, 'kg', { displayUnit: 'kg' }, []).price, '20');
});

test('a product-specific bag becomes a quantity in the product unit at the exact entered gross value', () => {
  const item = { displayUnit: 'kg', purchaseUnits: [{ name: 'Мешок 5 кг', factor: 5 }] };
  const line = { key: 'new', ingredientId: 'rice', quantity: '2', unit: 'custom:0', price: '99,5' };
  assert.deepEqual(json(form.purchaseLineInput(line, item)), {
    ingredientId: 'rice', quantity: 10, unit: 'kg', total: 199, taxId: null,
  });
  assert.equal(form.purchaseLineInput({ ...line, price: '' }, item), null);
});

test('invoice tax follows the discount allocation used when the receipt is posted', () => {
  assert.equal(form.purchaseTaxTotal([{ amount: 100, rate: 12 }, { amount: 50, rate: 0 }], 30), 9.6);
  assert.equal(form.purchaseTaxTotal([], 0), 0);
  assert.equal(form.purchasePriceFromTotal('4', '10'), '2.5');
});

test('quantity precision is identical in the native amount preview and the API payload', () => {
  const line = { key: 'new', ingredientId: 'rice', quantity: '0.0014', unit: 'kg', price: '100000' };
  assert.equal(form.purchaseLineGross(line), 100);
  assert.equal(form.purchaseLineInput(line).quantity, 0.001);
  assert.equal(form.purchaseLineInput({ ...line, quantity: '0.0004' }), null);
});

test('Bishkek transaction dates preserve the selected day, instant and saved seconds', () => {
  const dateTime = { date: '2026-11-16', time: '00:15' };
  const saved = '2026-11-15T18:15:37.500Z';
  assert.equal(timing.warehouseDateTimeIso(dateTime), '2026-11-15T18:15:00.000Z');
  assert.equal(timing.warehouseDateTimeIso(dateTime, saved), saved);
  assert.deepEqual(json(timing.warehouseTimingFor(saved)), { ...dateTime, mode: 'past' });
  assert.equal(timing.warehouseTimingValue({ ...dateTime, mode: 'current' }, saved), null);
  assert.equal(timing.warehouseDateTimeIso({ date: '2026-02-29', time: '12:00' }), undefined);
  assert.equal(timing.warehouseDateTimeIso({ date: '2026-11-16', time: '24:00' }), undefined);
  assert.match(timing.warehouseTimingError({ ...dateTime, mode: 'past' }, new Date('2026-11-15T18:14:00Z')), /будущем/);
});

test('mobile report periods use the Bishkek day and inclusive preset boundaries', () => {
  const now = new Date('2026-01-01T21:00:00.000Z');
  assert.deepEqual(json(timing.warehouseReportRange('week', now)), { from: '2025-12-27', to: '2026-01-02' });
  assert.deepEqual(json(timing.warehouseReportRange('lastMonth', now)), { from: '2025-12-01', to: '2025-12-31' });
  assert.deepEqual(json(timing.warehouseReportRange('yesterday', now)), { from: '2026-01-01', to: '2026-01-01' });
});

test('row validation matches the PWA price, total and quantity messages', () => {
  const line = { key: 'a', ingredientId: 'rice', quantity: '2', unit: 'kg', price: '' };
  assert.deepEqual(json(form.purchaseRowIssues(line)), { price: 'Введите цену. Для бесплатного товара укажите 0.' });
  assert.deepEqual(json(form.purchaseRowIssues({ ...line, price: '0' })), {});
  assert.deepEqual(json(form.purchaseRowIssues({ ...line, price: '5', gross: '-1' })), { total: 'Введите сумму не меньше 0.' });
  assert.deepEqual(json(form.purchaseRowIssues({ ...line, quantity: '0.0001', price: '3' })), { quantity: 'Введите количество больше нуля.' });
  assert.deepEqual(json(form.purchaseRowIssues({ ...line, ingredientId: '', price: '1', taxReview: true })),
    { tax: 'Сверьте налог с накладной и выберите ставку.', product: 'Выберите продукт.' });
  const empty = form.purchaseFormIssues([{ key: 'first', ingredientId: '', quantity: '', unit: 'kg', price: '' }]);
  assert.deepEqual(json(Object.fromEntries(empty)), { first: { product: 'Добавьте хотя бы один продукт.' } });
});

test('unit prices and row totals are formatted like the PWA inputs', () => {
  assert.equal(form.formatPurchaseUnitPrice('12,5', true), '12.50');
  assert.equal(form.formatPurchaseUnitPrice('0.123456789', true), '0.12345679');
  assert.equal(form.formatPurchaseUnitPrice('abc', true), 'abc');
  assert.equal(form.purchaseRowTotalText({ key: 'a', ingredientId: 'x', quantity: '3', unit: 'kg', price: '1.5' }), '4.50');
  assert.equal(form.purchaseRowTotalText({ key: 'a', ingredientId: 'x', quantity: '', unit: 'kg', price: '1.5' }), '');
  assert.equal(form.purchaseRowTotalText({ key: 'a', ingredientId: 'x', quantity: '3', unit: 'kg', price: '1', gross: '7' }), '7');
});

test('an invoice line keeps its stock amount when the unit changes, or refuses to round it', () => {
  const ingredient = { id: 'milk', displayUnit: 'l', unitType: 'volume', unit: 'л' };
  const line = { key: 'a', ingredientId: 'milk', quantity: '1500', unit: 'ml', price: '0.1', gross: '150', sourceName: 'Молоко' };
  const liters = form.changeInvoiceLineUnit(line, 'l', ingredient, []);
  assert.equal(liters.quantity, '1.5');
  assert.equal(liters.gross, '150');
  assert.equal(liters.price, '100');
  assert.equal(form.changeInvoiceLineUnit({ ...line, quantity: '1.5' }, 'l', ingredient, []), null);
  assert.equal(form.purchaseUnitRoundingError, 'Для этой фасовки количество из накладной пришлось бы округлить. Выберите другую единицу.');
  const unmatched = form.changeInvoiceLineUnit({ ...line, unit: '' }, 'kg', ingredient, []);
  assert.equal(unmatched.unit, 'kg');
  assert.equal(unmatched.quantity, '1500');
});

const invoice = load('utils/warehouseInvoiceImport.ts', {
  '@/services/api/warehouseUnits': load('services/api/warehouseUnits.ts'),
  './warehousePurchaseForm': form,
});
const catalogue = [
  { id: 'salt', name: 'Соль', unitType: 'mass', displayUnit: 'kg', isActive: true, preparationMode: 'stocked' },
  { id: 'oil', name: 'Масло растительное', unitType: 'volume', displayUnit: 'l', isActive: true, preparationMode: 'stocked' },
  { id: 'yeast', name: 'Дрожжи', unitType: 'mass', displayUnit: 'g', isActive: true, preparationMode: 'stocked',
    purchaseUnits: [{ name: 'Пачка', factor: 20 }] },
  { id: 'flour', name: 'Мука', unitType: 'mass', displayUnit: 'kg', isActive: true, preparationMode: 'stocked' },
];
const bag = { id: 'bag30', name: 'Мешок 30 кг', unit: 'kg', unitType: 'mass', quantity: 30, quantityBase: 30000, unitLabel: 'кг', isActive: true };
const serverMatch = (ingredientId, candidates = []) => ({ ingredientId, confidence: ingredientId ? 0.9 : 0, source: ingredientId ? 'name' : null, candidates });
const recognized = [
  { name: 'Соль пищевая йодированная', unit: 'кг', quantity: 2, price: 30, total: 60,
    packaging: { type: '', size: 1, unit: 'kg' }, stock: { unit: 'g', quantity: 2000 }, match: serverMatch('salt') },
  { name: 'Масло подсолнечное рафинированное, бутылка 1 л', unit: 'шт', quantity: 5, price: 175, total: 875,
    packaging: { type: 'бутылка', size: 1, unit: 'l' }, stock: { unit: 'ml', quantity: 5000 }, match: serverMatch('oil') },
  { name: 'Дрожжи сухие хлебопекарные, упаковка 20 г', unit: 'шт', quantity: 10, price: 25, total: 250,
    packaging: { type: 'упаковка', size: 20, unit: 'g' }, stock: { unit: 'g', quantity: 200 },
    match: serverMatch(null, [{ ingredientId: 'yeast', name: 'Дрожжи', score: 0.6 }, { ingredientId: 'gone', name: 'Удалённый', score: 0.5 }]) },
  { name: 'Мука пшеничная 1-го сорта, мешок 30 кг', unit: 'мешок', quantity: 1, price: 1050, total: 1050,
    packaging: { type: 'мешок', size: 30, unit: 'kg' }, stock: { unit: 'g', quantity: 30000 }, match: serverMatch('flour') },
];
let keySequence = 0;
const nextKey = () => `row-${++keySequence}`;

test('recognized invoice lines keep the invoice amounts while packs become stock units', () => {
  const rows = json(invoice.invoiceRows(recognized, catalogue, [], nextKey, [bag],
    [{ code: 'line_sum_mismatch', severity: 'critical', line: 1, message: 'Сумма строки не сходится.' },
      { code: 'unit_unclear', severity: 'warning', line: 2, message: 'Уточните единицу.' }]));
  assert.deepEqual(rows.map((row) => [row.ingredientId, row.unit, row.quantity, row.price, row.gross]), [
    ['salt', 'kg', '2', '30', '60'],
    // No «Бутылка 1 л» pack in the directory: five bottles as on the paper, and an offer to create the pack.
    ['oil', 'invoice-pack', '5', '175', '875'],
    ['', '', '10', '25', '250'],
    ['flour', 'package:bag30', '1', '1050', '1050'],
  ]);
  assert.deepEqual(rows[1].packOffer, { name: 'Бутылка 1 л', unit: 'l', quantity: 1, count: 5 });
  assert.equal(rows[3].packOffer, undefined);
  assert.deepEqual(rows[1].review, ['Сумма строки не сходится.']);
  assert.deepEqual(rows[2].notes, ['Уточните единицу.']);
  // Only products that still exist are offered; nothing is chosen for a doubtful match.
  assert.deepEqual(rows[2].candidates, ['yeast']);
  assert.equal(invoice.invoicePackHint(rows[2]), '10 × 20 г = 200 г');
  assert.equal(invoice.invoicePackHint(rows[3]), '1 × 30 кг = 30 кг');
  assert.equal(invoice.invoicePackHint(rows[0]), '');
  assert.equal(invoice.invoicePackHint(rows[1]), '5 × 1 л = 5 л');
  const total = rows.reduce((sum, row) => sum + Number(row.gross), 0);
  assert.equal(total, 2235);
});

test('choosing a product for an invoice line converts the pack and never changes the line amount', () => {
  const [, , yeastRow] = invoice.invoiceRows(recognized, catalogue, [], nextKey, [bag]);
  const yeast = catalogue[2];
  const choice = invoice.invoiceUnitChoice({ unit: yeastRow.sourceUnit, quantity: yeastRow.sourceQuantity, packaging: yeastRow.packaging, stock: yeastRow.stock },
    yeast, [bag]);
  // The product has its own «Пачка» of 20 g: ten of them.
  assert.deepEqual(json(choice), { unit: 'custom:0', quantity: 10 });
  const matched = form.matchInvoiceLine(yeastRow, 'yeast', choice);
  assert.deepEqual([matched.ingredientId, matched.unit, matched.quantity, matched.price, matched.gross], ['yeast', 'custom:0', '10', '25', '250']);
  assert.deepEqual(json(form.purchaseLineInput(matched, yeast)), { ingredientId: 'yeast', quantity: 200, unit: 'g', total: 250, taxId: null,
    sourceName: 'Дрожжи сухие хлебопекарные, упаковка 20 г' });

  const plain = { ...yeast, purchaseUnits: [] };
  const grams = form.matchInvoiceLine(yeastRow, 'yeast', invoice.invoiceUnitChoice({ unit: 'шт', quantity: 10,
    packaging: yeastRow.packaging, stock: yeastRow.stock }, plain, []));
  assert.deepEqual([grams.unit, grams.quantity, grams.price, grams.gross], ['invoice-pack', '10', '25', '250']);
  assert.deepEqual(json(grams.packOffer), { name: 'Упаковка 20 г', unit: 'g', quantity: 20, count: 10 });
  // The pack is created only on the user's request; then the row is counted in it and still costs 250.
  const created = { id: 'pack20', name: 'Упаковка 20 г', unit: 'g', unitType: 'mass', quantity: 20, quantityBase: 20, unitLabel: 'г', isActive: true };
  const packed = form.applyCreatedPack(grams, created.id, plain, [created]);
  assert.deepEqual([packed.unit, packed.quantity, packed.price, packed.gross, packed.packOffer], ['package:pack20', '10', '25', '250', undefined]);
  // Half a pack is still an exact amount of stock; a quantity that would have to be rounded is refused.
  assert.equal(form.applyCreatedPack({ ...grams, quantity: '10.5' }, created.id, plain, [created]).quantity, '10.5');
  assert.equal(form.applyCreatedPack({ ...grams, unit: 'g', quantity: '210' }, created.id, plain, [created]).quantity, '10.5');
  assert.equal(form.applyCreatedPack({ ...grams, unit: 'g', quantity: '200.01' }, created.id, plain, [created]), null);
  // A different unit type is not converted by guesswork.
  assert.deepEqual(json(invoice.invoiceUnitChoice({ unit: 'шт', quantity: 10, packaging: yeastRow.packaging, stock: yeastRow.stock }, catalogue[1], [])),
    { unit: '', quantity: 10 });
});

test('a finding about a line is answered by correcting its numbers, not by other edits', () => {
  const line = { key: 'a', ingredientId: 'flour', quantity: '50', unit: 'kg', price: '1', gross: '1050', review: ['50 × 1 ≠ 1050'] };
  assert.deepEqual(form.answerInvoiceReview(line, { ...line, taxId: 'vat' }).review, ['50 × 1 ≠ 1050']);
  assert.deepEqual(form.answerInvoiceReview(line, { ...line, quantity: '50,0' }).review, ['50 × 1 ≠ 1050']);
  assert.equal(form.answerInvoiceReview(line, { ...line, quantity: '1', price: '1050' }).review, undefined);
  assert.equal(form.answerInvoiceReview(line, { ...line, review: undefined }).review, undefined);
});

test('document findings stay open until the form adds up to the invoice total', () => {
  const found = { total: 2235, issues: [{ code: 'total_mismatch', severity: 'critical', message: 'Итог не сходится.' },
    { code: 'line_sum_mismatch', severity: 'critical', line: 0, message: 'Строка.' }, { code: 'total_missing', severity: 'warning', message: 'Нет итога.' }] };
  assert.equal(invoice.invoiceOpenIssues(found, 1110, true).length, 1);
  assert.equal(invoice.invoiceOpenIssues(found, 2235, true).length, 0);
  // Lines were added to rows typed earlier: the form total says nothing about the document.
  assert.equal(invoice.invoiceOpenIssues(found, 2235, false).length, 1);
  assert.equal(invoice.invoiceOpenIssues(undefined, 0, true).length, 0);
});

test('a draft keeps unmatched and unfinished rows in the format shared with the PWA', () => {
  const rows = invoice.invoiceRows(recognized, catalogue, [], nextKey, [bag]);
  const edited = [{ ...rows[0], saved: receiptLine, quantity: '2,5', gross: undefined }, rows[1],
    { ...rows[2], unit: 'custom:0' }, rows[3], form.newPurchaseLine('empty')];
  const wire = json(form.purchaseDraftRows(edited));
  assert.equal(wire.length, 4, 'an untouched empty row is not saved');
  assert.deepEqual([wire[0].quantity, wire[0].total, 'saved' in wire[0], 'gross' in wire[0]], ['2.5', undefined, false, false]);
  // A row counted in the pack of the invoice is stored in plain units and marked.
  assert.deepEqual([wire[1].total, wire[1].unit, wire[1].quantity, wire[1].price, wire[1].invoicePack], ['875', 'l', '5', '175', true]);
  // The product's own pack is «pack:N» for the PWA; the unmatched row is kept with what the invoice said.
  assert.deepEqual([wire[2].ingredientId, wire[2].unit, wire[2].sourceName, wire[2].total],
    ['', 'pack:0', 'Дрожжи сухие хлебопекарные, упаковка 20 г', '250']);

  const restored = form.purchaseDraftLines({ version: 1, rows: wire }, nextKey);
  assert.deepEqual(json(restored.map((row) => [row.key, row.ingredientId, row.unit, row.quantity, row.price, row.gross])),
    json(edited.slice(0, 4).map((row, index) => [row.key, row.ingredientId, row.unit, index ? row.quantity : '2.5', row.price, row.gross])));
  assert.deepEqual(json(restored[2].packaging), { type: 'упаковка', size: 20, unit: 'g' });
  assert.deepEqual(json(restored[2].candidates), ['yeast']);
  // Only the finished rows can become receipt lines; the unmatched one waits in the draft.
  assert.deepEqual([...form.purchaseFormIssues(restored).keys()], [restored[2].key]);

  // A draft written by the PWA, and damaged or absent editor state.
  const pwa = form.purchaseDraftLines({ rows: [{ key: 'p1', ingredientId: 'yeast', quantity: '3', unit: 'pack:0', price: '25', total: '75' },
    null, 'text', { ingredientId: 7, quantity: 2 }] }, () => 'generated');
  assert.deepEqual(json(pwa), [{ key: 'p1', ingredientId: 'yeast', quantity: '3', unit: 'custom:0', price: '25', gross: '75' },
    { key: 'generated', ingredientId: '', quantity: '', unit: '', price: '' }]);
  assert.equal(form.purchaseDraftLines(undefined, nextKey), undefined);
  assert.equal(form.purchaseDraftLines({ rows: [] }, nextKey), undefined);
  assert.equal(form.purchaseDraftLines({ rows: 'x' }, nextKey), undefined);
});

// The control invoice with an empty packages directory: salt 2 kg, oil 5 × bottle 1 l, yeast 10 × pack 20 g, flour 1 × bag 30 kg.
const plainCatalogue = catalogue.map((item) => item.id === 'yeast' ? { ...item, purchaseUnits: [] } : item);
const controlInvoice = recognized.map((line) => line.match.ingredientId ? line : { ...line, match: serverMatch('yeast') });
const controlRows = () => invoice.invoiceRows(controlInvoice, plainCatalogue, [], nextKey, []);
const baseFactor = { g: 1, kg: 1000, ml: 1, l: 1000, pcs: 1 };

test('a pack that is not in the directory is the unit of the row, as printed on the invoice', () => {
  const rows = controlRows();
  assert.deepEqual(json(rows.map((row) => [row.ingredientId, row.unit, row.quantity, row.price, row.gross, row.packOffer?.name])), [
    ['salt', 'kg', '2', '30', '60', null],
    ['oil', 'invoice-pack', '5', '175', '875', 'Бутылка 1 л'],
    ['yeast', 'invoice-pack', '10', '25', '250', 'Упаковка 20 г'],
    ['flour', 'invoice-pack', '1', '1050', '1050', 'Мешок 30 кг'],
  ]);
  assert.equal(form.purchaseFormIssues(rows).size, 0);
  assert.deepEqual(rows.map((row) => invoice.invoicePackHint(row)), ['', '5 × 1 л = 5 л', '10 × 20 г = 200 г', '1 × 30 кг = 30 кг']);
  assert.deepEqual(rows.map((row) => form.purchaseLineFactor(row, undefined, [])), [1000, 1000, 20, 30000]);

  // The note follows the quantity the user typed; the price stays per pack.
  const flour = rows[3];
  const two = { ...flour, quantity: '2', gross: undefined };
  assert.equal(invoice.invoicePackHint(two), '2 × 30 кг = 60 кг');
  assert.equal(form.purchaseLineGross(two), 2100);
  assert.equal(invoice.invoicePackHint({ ...flour, quantity: '0,5' }), '0,5 × 30 кг = 15 кг');
  assert.equal(invoice.invoicePackHint({ ...rows[2], quantity: '3' }), '3 × 20 г = 60 г');
  assert.equal(invoice.invoicePackHint({ ...flour, quantity: '' }), '');
  assert.equal(invoice.invoicePackHint({ ...flour, quantity: 'x' }), '');

  // Another unit is the same stock for the same amount, and the pack can be chosen again.
  const kilograms = form.changeInvoiceLineUnit(flour, 'kg', plainCatalogue[3], []);
  assert.deepEqual([kilograms.unit, kilograms.quantity, kilograms.price, kilograms.gross], ['kg', '30', '35', '1050']);
  const again = form.changeInvoiceLineUnit(kilograms, 'invoice-pack', plainCatalogue[3], []);
  assert.deepEqual([again.unit, again.quantity, again.price, again.gross], ['invoice-pack', '1', '1050', '1050']);
  assert.equal(form.changeInvoiceLineUnit({ ...kilograms, quantity: '10' }, 'invoice-pack', plainCatalogue[3], []), null);
});

test('posting a pack row sends plain units: quantity × pack size for the same total', () => {
  const rows = controlRows();
  const sent = json(rows.map((row) => form.purchaseLineInput(row, plainCatalogue.find(({ id }) => id === row.ingredientId))));
  assert.deepEqual(sent.map((line) => [line.ingredientId, line.quantity, line.unit, line.total, line.packageId]), [
    ['salt', 2, 'kg', 60, undefined], ['oil', 5, 'l', 875, undefined], ['yeast', 200, 'g', 250, undefined], ['flour', 30, 'kg', 1050, undefined],
  ]);
  assert.deepEqual(sent.map((line) => line.quantity * baseFactor[line.unit]), [2000, 5000, 200, 30000]);
  assert.equal(sent.reduce((sum, line) => sum + line.total, 0), 2235);
  assert.equal(sent[3].sourceName, 'Мука пшеничная 1-го сорта, мешок 30 кг');
  // Two bags typed by the user: 60 kg for 2 × 1050.
  const two = json(form.purchaseLineInput({ ...rows[3], quantity: '2', gross: undefined }, plainCatalogue[3]));
  assert.deepEqual([two.quantity, two.unit, two.total], [60, 'kg', 2100]);
  // A row that lost its pack description cannot be posted by guesswork.
  assert.equal(form.purchaseLineInput({ ...rows[3], packOffer: undefined }, plainCatalogue[3]), null);
});

test('a pack row is stored in a draft in plain units and opens as the pack in both clients', () => {
  const rows = controlRows();
  const wire = json(form.purchaseDraftRows(rows));
  assert.deepEqual(wire.map((row) => [row.unit, row.quantity, row.price, row.total, row.invoicePack]), [
    ['kg', '2', '30', '60', undefined], ['l', '5', '175', '875', true], ['g', '200', '1.25', '250', true], ['kg', '30', '35', '1050', true],
  ]);
  assert.deepEqual(wire[3].packOffer, { name: 'Мешок 30 кг', unit: 'kg', quantity: 30, count: 1 });
  const restored = form.purchaseDraftLines({ version: 1, rows: wire }, nextKey);
  assert.deepEqual(json(restored.map((row) => [row.key, row.unit, row.quantity, row.price, row.gross])),
    json(rows.map((row) => [row.key, row.unit, row.quantity, row.price, row.gross])));
  assert.equal(restored.some((row) => 'invoicePack' in row), false);
  // Saved again without changes, the draft is the same; posted, it brings the same stock.
  assert.deepEqual(json(form.purchaseDraftRows(restored)), wire);
  assert.deepEqual(json(restored.map((row) => form.purchaseLineInput(row, plainCatalogue.find(({ id }) => id === row.ingredientId))))
    .map((line) => line.quantity * baseFactor[line.unit]), [2000, 5000, 200, 30000]);

  // The same row written by the PWA, with a quantity typed there: 45 kg are one and a half bags.
  const pwaRow = { key: 'p', ingredientId: 'flour', unit: 'kg', quantity: '45', price: '35', invoicePack: true, sourceName: 'Мука, мешок 30 кг',
    packOffer: { name: 'Мешок 30 кг', unit: 'kg', quantity: 30, count: 1 } };
  const open = (row) => form.purchaseDraftLines({ rows: [row] }, nextKey)[0];
  assert.deepEqual([open(pwaRow).unit, open(pwaRow).quantity, open(pwaRow).price], ['invoice-pack', '1.5', '1050']);
  // A unit or quantity that no longer fits the pack stays in plain units, and so does a draft of an older app.
  assert.deepEqual([open({ ...pwaRow, quantity: '10' }).unit, open({ ...pwaRow, quantity: '10' }).quantity], ['kg', '10']);
  assert.deepEqual([open({ ...pwaRow, unit: 'g', quantity: '30000' }).unit, open({ ...pwaRow, unit: 'g', quantity: '30000' }).price], ['g', '35']);
  assert.equal(open({ ...pwaRow, invoicePack: undefined }).unit, 'kg');
  assert.equal(open({ ...pwaRow, packOffer: undefined }).unit, 'kg');
  // An unfinished pack row keeps its empty quantity.
  const empty = json(form.purchaseDraftRows([{ ...rows[3], quantity: '', price: '', gross: undefined }]))[0];
  assert.deepEqual([empty.unit, empty.quantity, empty.price, empty.invoicePack], ['kg', '', '', true]);
  assert.deepEqual([open(empty).unit, open(empty).quantity], ['invoice-pack', '']);
});
