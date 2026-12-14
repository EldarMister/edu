const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { dirname, resolve } = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');

// Run the actual form helpers without adding a second application build.
function loadTypeScript(filename) {
  const module = { exports: {} };
  const { outputText } = ts.transpileModule(readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  new Function('require', 'module', 'exports', outputText)(
    (id) => id.startsWith('.') ? loadTypeScript(resolve(dirname(filename), `${id}.ts`)) : require(id),
    module,
    module.exports,
  );
  return module.exports;
}

const values = loadTypeScript(resolve(__dirname, '../src/features/admin/pages/warehouse/purchase-form-values.ts'));
const balances = loadTypeScript(resolve(__dirname, '../src/features/admin/pages/warehouse/balance-format.ts'));
const invoices = loadTypeScript(resolve(__dirname, '../src/features/admin/pages/warehouse/invoice-import-values.ts'));

test('invoice files have the same identity after renaming, and a different identity when contents change', async () => {
  const metadata = { lastModified: 1667000000000 };
  const files = [
    new File(['Мука;2;100'], 'invoice.csv', metadata),
    new File(['Мука;2;100'], 'renamed.csv', metadata),
    new File(['Мука;3;100'], 'invoice.csv', metadata),
  ];
  const [original, renamed, changed] = await invoices.invoiceFileIds(files);
  assert.equal(original, renamed);
  assert.notEqual(original, changed);
});

test('invoice supplier matching ignores OCR punctuation and leaves ambiguous names for review', () => {
  const supplier = { id: 'one', name: 'Демо · Бакалея и молочные продукты' };
  const duplicate = { id: 'two', name: 'Демо Бакалея и молочные продукты' };
  assert.equal(invoices.invoiceSupplierMatch('Демо + Бакалея и молочные продукты', [supplier]), supplier);
  assert.equal(invoices.invoiceSupplierMatch('Демо Бакалея и молочные продукты', [supplier, duplicate]), undefined);
  assert.equal(invoices.invoiceSupplierMatch('Бакалея и молочные продукты', [supplier]), undefined);
});

test('invoice review only selects unique active products and compatible units', () => {
  const flour = { id: 'flour', name: 'Мука', unitType: 'mass', isActive: true };
  const rows = invoices.invoiceRows([
    { name: 'Мука пшеничная', unit: 'кг', quantity: 2, price: 14, total: 32 },
    { name: 'Мука', unit: 'мешок', quantity: 1, price: 42, total: null },
    { name: 'Упаковка', unit: 'шт.', quantity: 1, price: 0, total: 0 },
    { name: 'Соус', unit: 'кг', quantity: 1, price: 30, total: 30 },
  ], [flour, { ...flour, name: 'Соус', preparationMode: 'virtual' }]);
  assert.equal(rows[0].ingredientId, flour.id);
  assert.equal(rows[0].unit, 'kg');
  assert.equal(rows[0].sourcePrice, 14);
  assert.equal(rows[0].price, '16');
  assert.equal(rows[1].unit, '');
  assert.equal(rows[2].ingredientId, '');
  assert.equal(rows[2].price, '0');
  assert.equal(rows[3].ingredientId, '');
  assert.equal(invoices.invoiceRows([{ name: 'Мука', unit: 'кг', quantity: 1, price: 14, total: 14 }],
    [flour, { ...flour, id: 'duplicate' }])[0].ingredientId, '');
});

test('input VAT follows the discounted amounts of taxable lines only', () => {
  assert.equal(values.purchaseTaxTotal([{ amount: 100, rate: 3 }], 0), 3);
  assert.equal(values.purchaseTaxTotal([{ amount: 30, rate: 0 }, { amount: 70, rate: 3 }], 10), 1.89);
});

test('invoice preview reuses only one matching VAT rate and never re-taxes the gross amount', () => {
  const line = { name: 'Мука', unit: 'кг', quantity: 2, price: 100, total: 200,
    tax: { rate: 3, amount: 6, totalWithTax: 206, needsReview: false } };
  const options = [{ id: 'input-tax', rate: '3.00' }];
  const [row] = invoices.invoiceRows([line], [], options);
  assert.equal(row.taxId, 'input-tax');
  assert.equal(row.taxReview, false);
  assert.equal(row.price, '100');
  assert.equal(row.total, '200');
  assert.equal(values.purchaseRowTotal(row) + values.purchaseTaxTotal([{ amount: 200, rate: 3 }], 0), 206);
  for (const taxes of [[], [...options, { id: 'another', rate: 3 }]]) {
    const [ambiguous] = invoices.invoiceRows([line], [], taxes);
    assert.equal(ambiguous.taxId, null);
    assert.equal(ambiguous.taxReview, true);
  }
});

test('balance valuation uses the precise base-unit price and preserves unknown costs', () => {
  assert.equal(balances.balanceValue({ stock: 22, avgCost: 46.59, stockBase: 22000, avgCostBase: 0.04659091 }), 1025);
  assert.equal(balances.balanceValue({ stock: 17, avgCost: 30.88, stockBase: 17000, avgCostBase: 0.03088235 }), 525);
  assert.equal(balances.balanceValue({ stock: 17, avgCost: null, stockBase: 17000, avgCostBase: null }), null);
  assert.equal(balances.balanceValue({ stock: 0, avgCost: null, stockBase: 0, avgCostBase: null }), 0);
});

test('an invoice total of 10 for three units stays exact after the reverse price calculation', () => {
  const price = values.purchasePriceFromTotal('3', '10');
  assert.equal(price, '3.33333333');
  assert.equal(values.purchaseRowTotal({ quantity: '3', price, total: '10' }), 10);
  assert.equal(values.purchaseRowTotal({ quantity: '4', price }), 13.33);
});

test('price follows kg, g, a 5 kg package, and a product-specific 25 kg sack', () => {
  const rice = { displayUnit: 'kg', purchaseUnits: [{ name: 'Мешок', factor: 25 }] };
  const packages = [{ id: 'five-kg', unit: 'kg', quantity: 5 }];
  const kg = values.purchaseUnitFactor('kg', rice, packages);
  assert.equal(values.convertPurchasePrice('20', kg, values.purchaseUnitFactor('g', rice, packages)), '0.02');
  assert.equal(values.convertPurchasePrice('20', kg, values.purchaseUnitFactor('package:five-kg', rice, packages)), '100');
  assert.equal(values.convertPurchasePrice('20', kg, values.purchaseUnitFactor('pack:0', rice, packages)), '500');
  assert.equal(values.convertPurchasePrice('100', 5000, kg), '20');
});

test('previous-price comparison accepts zero and skips incomplete fields', () => {
  const rise = values.purchasePriceChange('125', '100');
  assert.deepEqual(rise, { difference: 25, ratio: 0.25 });
  assert.deepEqual(values.purchasePriceChange('0', '100'), { difference: -100, ratio: -1 });
  assert.deepEqual(values.purchasePriceChange('125', '0'), { difference: 125, ratio: null });
  assert.equal(values.purchasePriceChange('125', ''), null);
  assert.equal(values.formatPurchaseUnitPrice('0.0125'), '0,0125 с');
  assert.equal(values.formatPurchaseUnitPrice('0.0125', true), '0.0125');
});

test('archived package snapshots retain their original unit conversion', () => {
  const factor = values.purchaseUnitFactor('package:old', undefined, [], { packageId: 'old', packageFactor: 2000 });
  assert.equal(values.convertPurchasePrice('60', factor, values.purchaseUnitFactor('l')), '30');
  assert.equal(values.convertPurchasePrice('60', undefined, 1000), '');
});

test('free goods remain explicit zero, and incomplete values remain empty', () => {
  assert.equal(values.purchasePriceFromTotal('2', '0'), '0');
  assert.equal(values.purchaseRowTotalText({ quantity: '2', price: '0' }), '0.00');
  assert.equal(values.purchaseRowTotalText({ quantity: '2', price: '' }), '');
  assert.equal(values.purchasePriceFromTotal('0', '10'), '');
});

test('invoice lines are rounded individually before a supplier discount', () => {
  const subtotal = [
    { quantity: '1', price: '1.005' },
    { quantity: '2', price: '0.1' },
  ].reduce((sum, row) => sum + values.purchaseRowTotal(row), 0);
  assert.equal(values.roundPurchaseMoney(subtotal), 1.21);
  assert.equal(values.roundPurchaseMoney(subtotal - 0.21), 1);
});

test('four-decimal quantities use the same three-decimal quantity for total and reverse price', () => {
  assert.equal(values.purchaseRowTotal({ quantity: '1.2345', price: '100' }), 123.50);
  assert.equal(values.purchasePriceFromTotal('1.2345', '123.50'), '100');
  assert.equal(values.purchaseRowTotal({ quantity: '1.2344', price: '100' }), 123.40);
  assert.equal(values.roundPurchaseQuantity(0.0004), 0);
  assert.equal(values.purchasePriceFromTotal('0.0004', '1'), '');
});

test('a saved 5 kg package is not reinterpreted after the directory package becomes 10 kg', () => {
  const packages = [{ id: 'rice-bag', unit: 'kg', quantity: 10 }];
  const snapshot = { packageId: 'rice-bag', packageFactor: 5000 };
  const savedFactor = values.purchaseUnitFactor('package:rice-bag', undefined, packages, snapshot);
  assert.equal(savedFactor, 5000);
  assert.equal(values.convertPurchasePrice('100', savedFactor, values.purchaseUnitFactor('kg')), '20');
  assert.equal(values.purchaseUnitFactor('package:rice-bag', undefined, packages), 10000);
});

test('reselecting preserves invoice values and switching products clears the old tax', () => {
  const row = { key: 'line', ingredientId: 'rice', quantity: '2', unit: 'package:rice-bag', price: '125', total: '250', taxId: 'rice-tax' };
  assert.equal(values.selectPurchaseProduct(row, { id: 'rice', displayUnit: 'kg', avgCost: 20 }), row);
  const switched = values.selectPurchaseProduct(row, { id: 'water', displayUnit: 'l', avgCost: 30 });
  assert.deepEqual(switched, { key: 'line', ingredientId: 'water', quantity: '1', unit: 'l', price: '', total: undefined, taxId: null });
});

test('a stock average never silently becomes a supplier invoice price', () => {
  const row = values.selectPurchaseProduct({ ingredientId: '', quantity: '', unit: 'pcs', price: '' }, { id: 'rice', displayUnit: 'kg', avgCost: 42 });
  assert.equal(row.price, '');
  assert.equal(values.purchaseRowTotalText(row), '');
});

// The control invoice as the server returns it: every line with its pack, stock amount and catalogue match.
const invoiceLine = (name, unit, quantity, price, total, packaging, stock, match) => ({ name, normalizedName: name.split(',')[0], unit, quantity, price, total,
  packaging, stock, confidence: 1, match: { ingredientId: match ?? null, confidence: match ? 0.9 : 0, source: match ? 'name' : null,
    candidates: match ? [{ ingredientId: match, name: match, score: 0.9 }] : [] } });
const controlInvoice = [
  invoiceLine('Соль пищевая йодированная', 'кг', 2, 30, 60, { type: '', size: 1, unit: 'kg' }, { unit: 'g', quantity: 2000 }, 'salt'),
  invoiceLine('Масло подсолнечное рафинированное, бутылка 1 л', 'шт', 5, 175, 875, { type: 'бутылка', size: 1, unit: 'l' }, { unit: 'ml', quantity: 5000 }, 'oil'),
  invoiceLine('Дрожжи сухие хлебопекарные, упаковка 20 г', 'шт', 10, 25, 250, { type: 'упаковка', size: 20, unit: 'g' }, { unit: 'g', quantity: 200 }, 'yeast'),
  invoiceLine('Мука пшеничная 1-го сорта, мешок 30 кг', 'мешок', 1, 1050, 1050, { type: 'мешок', size: 30, unit: 'kg' }, { unit: 'g', quantity: 30000 }, 'flour'),
];
const product = (id, name, unitType, displayUnit, more = {}) => ({ id, name, unitType, displayUnit, isActive: true, ...more });
const controlCatalog = [product('salt', 'Соль', 'mass', 'kg'), product('oil', 'Масло растительное', 'volume', 'l'),
  product('yeast', 'Дрожжи', 'mass', 'g'), product('flour', 'Мука', 'mass', 'kg')];
const stockOf = (row, catalog, packages = []) => values.roundPurchaseQuantity(Number(row.quantity) *
  (row.unit === invoices.INVOICE_PACK_UNIT ? invoices.invoicePackBase(row.packOffer)
    : values.purchaseUnitFactor(row.unit, catalog.find((item) => item.id === row.ingredientId), packages)));

test('recognized invoice fills four rows with the stock amounts and the exact invoice total', () => {
  const rows = invoices.invoiceRows(controlInvoice, controlCatalog);
  assert.deepEqual(rows.map((row) => [row.ingredientId, row.quantity, row.unit, row.price, row.total]), [
    // Rows read as the paper does: 1 bag for 1 050, not 30 kg at 35.
    ['salt', '2', 'kg', '30', '60'], ['oil', '5', 'invoice-pack', '175', '875'], ['yeast', '10', 'invoice-pack', '25', '250'],
    ['flour', '1', 'invoice-pack', '1050', '1050']]);
  assert.deepEqual(rows.map((row) => stockOf(row, controlCatalog)), [2000, 5000, 200, 30000]);
  assert.equal(values.roundPurchaseMoney(rows.reduce((sum, row) => sum + values.purchaseRowTotal(row), 0)), 2235);
  assert.deepEqual(rows.map((row) => row.sourceName), controlInvoice.map((line) => line.name), 'the printed names stay with the rows');
  assert.deepEqual(rows.map((row) => row.packOffer?.name), [undefined, 'Бутылка 1 л', 'Упаковка 20 г', 'Мешок 30 кг'],
    'missing packs are only offered, never created');
  assert.deepEqual(rows.map((row) => invoices.invoicePackHint(row)), ['', '5 × 1 л = 5 л', '10 × 20 г = 200 г', '1 × 30 кг = 30 кг']);
});

test('a row counted in the pack of the invoice is stored in plain units and comes back as the pack', () => {
  const rows = invoices.invoiceRows(controlInvoice, controlCatalog);
  const wire = rows.map(invoices.invoicePackWireRow);
  assert.deepEqual(wire.map((row) => [row.quantity, row.unit, row.price, row.total, row.invoicePack]), [
    ['2', 'kg', '30', '60', undefined], ['5', 'l', '175', '875', true], ['200', 'g', '1.25', '250', true], ['30', 'kg', '35', '1050', true]],
    'the stored draft has no unit that another client would not know');
  assert.deepEqual(wire.map(invoices.invoicePackEditorRow).map((row) => [row.quantity, row.unit, row.price, row.total]),
    rows.map((row) => [row.quantity, row.unit, row.price, row.total]));
  const flour = wire[3];
  assert.deepEqual([invoices.invoicePackEditorRow({ ...flour, quantity: '60' }).quantity, invoices.invoicePackEditorRow({ ...flour, quantity: '60' }).unit],
    ['2', 'invoice-pack'], 'a quantity changed elsewhere is still a number of bags');
  assert.equal(invoices.invoicePackEditorRow({ ...flour, quantity: '10.0004' }).unit, 'kg', 'a quantity that is not a count of bags stays in kilograms');
  assert.equal(invoices.invoicePackEditorRow({ ...flour, unit: 'g' }).unit, 'g', 'a unit changed elsewhere is kept');
  assert.equal(invoices.invoicePackHint({ ...rows[3], quantity: '2' }), '2 × 30 кг = 60 кг', 'the note follows the entered quantity');
  assert.equal(invoices.invoicePackHint({ ...rows[2], quantity: '' }), '');
});

test('an existing pack of the same size is selected and the line amount does not change', () => {
  const packages = [{ id: 'bag', name: 'Мешок', unit: 'kg', quantity: 30, isActive: true }, { id: 'sachet', name: 'Пакетик', unit: 'g', quantity: 20, isActive: true },
    { id: 'old', name: 'Бутылка', unit: 'l', quantity: 1, isActive: false }, { id: 'can', name: 'Канистра', unit: 'l', quantity: 5, isActive: true }];
  const catalog = controlCatalog.map((item) => item.id === 'oil' ? { ...item, purchaseUnits: [{ name: 'бут', factor: 1 }] } : item);
  const rows = invoices.invoiceRows(controlInvoice, catalog, [], packages);
  assert.deepEqual(rows.map((row) => [row.quantity, row.unit, row.price, row.total, row.packOffer]), [
    ['2', 'kg', '30', '60', undefined], ['5', 'pack:0', '175', '875', undefined],
    ['10', 'package:sachet', '25', '250', undefined], ['1', 'package:bag', '1050', '1050', undefined]]);
  assert.deepEqual(rows.map((row) => stockOf(row, catalog, packages)), [2000, 5000, 200, 30000]);
  assert.equal(values.roundPurchaseMoney(rows.reduce((sum, row) => sum + values.purchaseRowTotal(row), 0)), 2235);
});

test('pack conversions: boxes of pieces, half-kilo packs and units that do not fit the product', () => {
  const choice = (packaging, stock, quantity, item, packages) => invoices.invoiceUnitChoice({ unit: 'уп', quantity, packaging, stock }, item, packages);
  const eggs = product('eggs', 'Яйцо', 'count', 'pcs');
  const cheese = product('cheese', 'Творог', 'mass', 'kg');
  assert.deepEqual(choice({ type: 'коробка', size: 12, unit: 'pcs' }, { unit: 'pcs', quantity: 36 }, 3, eggs),
    { unit: 'invoice-pack', quantity: 3, packOffer: { name: 'Коробка 12 шт', unit: 'pcs', quantity: 12, count: 3 } });
  assert.equal(invoices.invoicePackBase({ unit: 'pcs', quantity: 12 }) * 3, 36);
  assert.deepEqual(choice({ type: 'упаковка', size: 500, unit: 'g' }, { unit: 'g', quantity: 1000 }, 2, cheese),
    { unit: 'invoice-pack', quantity: 2, packOffer: { name: 'Упаковка 500 г', unit: 'g', quantity: 500, count: 2 } });
  assert.equal(invoices.invoicePackBase({ unit: 'kg', quantity: 30 }), 30000);
  assert.deepEqual(choice({ type: 'упаковка', size: 0.5, unit: 'kg' }, { unit: 'g', quantity: 1000 }, 2, cheese,
    [{ id: 'half', name: 'Пачка', unit: 'g', quantity: 500, isActive: true }]), { unit: 'package:half', quantity: 2 },
    'a pack is the same whether it is entered in grams or kilograms');
  assert.deepEqual(choice({ type: 'упаковка', size: 500, unit: 'g' }, { unit: 'g', quantity: 1000 }, 2, eggs), { unit: '', quantity: 2 },
    'grams are not turned into pieces: the user chooses the unit');
  assert.deepEqual(choice(null, null, 3, cheese), { unit: '', quantity: 3 }, 'a pack without a size is left for the user');
  assert.deepEqual(choice({ type: '', size: 1, unit: 'kg' }, { unit: 'g', quantity: 1500 }, 1.5, undefined), { unit: '', quantity: 1.5 });
});

test('unmatched and doubtful invoice lines stay in the form with their candidates and findings', () => {
  const lines = [
    { ...controlInvoice[0], match: { ingredientId: null, confidence: 0, source: null,
      candidates: [{ ingredientId: 'salt', name: 'Соль', score: 0.8 }, { ingredientId: 'gone', name: 'Удалён', score: 0.8 }] } },
    { ...controlInvoice[3], price: 1, quantity: 50, confidence: 0.3 },
    { name: 'Сода пищевая', unit: 'кг', quantity: null, price: null, total: null, packaging: null, stock: null,
      match: { ingredientId: null, confidence: 0, source: null, candidates: [] } },
  ];
  const issues = [{ code: 'line_sum_mismatch', severity: 'critical', line: 1, message: 'не сходится' },
    { code: 'unit_unclear', severity: 'warning', line: 1, message: 'единица' },
    { code: 'quantity_missing', severity: 'critical', line: 2, message: 'нет количества' },
    { code: 'total_mismatch', severity: 'critical', message: 'итог' }];
  const rows = invoices.invoiceRows(lines, controlCatalog, [], [], issues);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map((row) => [row.ingredientId, row.sourceName, row.candidates, row.review, row.notes]), [
    ['', 'Соль пищевая йодированная', ['salt'], undefined, undefined],
    ['flour', 'Мука пшеничная 1-го сорта, мешок 30 кг', ['flour'], ['не сходится'], ['единица']],
    ['', 'Сода пищевая', [], ['нет количества'], undefined]]);
  assert.deepEqual([rows[2].quantity, rows[2].price, rows[2].total], ['', '', undefined], 'missing values are not invented');
  assert.equal(rows[1].total, '1050', 'the printed line sum is kept as printed');

  const invoice = { issues, total: 2235 };
  assert.deepEqual(invoices.invoiceOpenIssues(invoice, 925, true).map((issue) => issue.code), ['total_mismatch']);
  assert.deepEqual(invoices.invoiceOpenIssues(invoice, 2235, true), [], 'the form adds up to the printed total');
  assert.deepEqual(invoices.invoiceOpenIssues(invoice, 2235, false).length, 1, 'other rows in the form prove nothing about this invoice');
  assert.deepEqual(invoices.invoiceOpenIssues(undefined, 0, true), []);
});
