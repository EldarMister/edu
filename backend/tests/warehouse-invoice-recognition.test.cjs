require('ts-node/register/transpile-only');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { PDFiumLibrary } = require('@hyzyla/pdfium');
const { PNG } = require('pngjs');
const { recognizeInvoice } = require('../src/warehouse/invoice-recognition.worker');
const { addInvoiceLayout, addInvoiceText, newInvoicePreview } = require('../src/warehouse/invoice-lines');
const { invoicePackaging } = require('../src/warehouse/invoice-packaging');
const { finishInvoice, validateInvoice } = require('../src/warehouse/invoice-validation');
const { invoiceNameKey, matchInvoiceLine } = require('../src/warehouse/invoice-matching');
const { supplierNameKey } = require('../src/warehouse/invoice-matching.service');

// A supplier invoice whose names wrap inside the cell and whose amounts use a space as the thousands separator.
const invoice = readFileSync(join(__dirname, 'fixtures', 'invoice-wrapped-rows.pdf'));
const expected = [
  ['Соль пищевая йодированная', 2, 30, 60, { unit: 'g', quantity: 2000 }],
  ['Масло подсолнечное рафинированное, бутылка 1 л', 5, 175, 875, { unit: 'ml', quantity: 5000 }],
  ['Дрожжи сухие хлебопекарные, упаковка 20 г', 10, 25, 250, { unit: 'g', quantity: 200 }],
  ['Мука пшеничная 1-го сорта, мешок 30 кг', 1, 1050, 1050, { unit: 'g', quantity: 30000 }],
];
function assertWholeInvoice(preview) {
  assert.deepEqual(preview.lines.map(({ name, quantity, price, total, stock }) => [name, quantity, price, total, stock]), expected);
  assert.equal(preview.total, 2235);
  assert.equal(preview.lines.reduce((sum, line) => sum + line.total, 0), 2235);
  assert.equal(preview.lineCount, 4);
  assert.deepEqual(preview.issues, []);
  assert.equal(preview.number, '000127');
  assert.equal(preview.invoiceDate, '2026-12-12');
  assert.equal(preview.currency, 'KGS');
  assert.equal(preview.supplier, 'ОсОО «Юг Бакалея» (условное наименование)');
}
const words = (rows) => rows.flatMap(([y, ...cells]) => cells.map(([value, x]) => ({ value, x, right: x + value.length * 6, centerY: y, height: 10 })));

test('regression: the text layer of a PDF invoice gives every position, pack size and the exact total', async () => {
  const preview = await recognizeInvoice([{ originalname: 'накладная.pdf', buffer: invoice }]);
  assertWholeInvoice(preview);
  assert.equal(preview.method, 'pdf-text');
  assert.equal(preview.attempts, 1);
  assert.deepEqual(preview.lines.map((line) => line.normalizedName), ['Соль пищевая йодированная',
    'Масло подсолнечное рафинированное', 'Дрожжи сухие хлебопекарные', 'Мука пшеничная 1-го сорта']);
  assert.deepEqual(preview.lines.map((line) => line.packaging), [{ type: '', size: 1, unit: 'kg' },
    { type: 'бутылка', size: 1, unit: 'l' }, { type: 'упаковка', size: 20, unit: 'g' }, { type: 'мешок', size: 30, unit: 'kg' }]);
  assert.ok(preview.lines.every((line) => line.confidence === 1));
});

test('regression: the same invoice as a scan is read again until the table adds up', async () => {
  const library = await PDFiumLibrary.init();
  const document = await library.loadDocument(invoice);
  let scan;
  try {
    const image = await document.getPage(0).render({ scale: 2.7, render: async ({ data, width, height }) => {
      const bitmap = new PNG({ width, height });
      bitmap.data = Buffer.from(data);
      return PNG.sync.write(bitmap);
    } });
    scan = Buffer.from(image.data);
  } finally { document.destroy(); library.destroy(); }
  const preview = await recognizeInvoice([{ originalname: 'скан.png', buffer: scan }]);
  assertWholeInvoice(preview);
  assert.equal(preview.method, 'ocr');
  assert.ok(preview.lines.every((line) => line.confidence > 0.5 && line.confidence < 1));
});

test('a name wrapped onto several text lines stays one position whatever the vertical alignment', () => {
  const header = [10, ['№', 0], ['Наименование', 30], ['Ед.', 260], ['Кол-во', 320], ['Цена', 400], ['Сумма', 480]];
  // Numbers centred against a two-line name, then numbers on the first line of a three-line name.
  const centred = [[30, ['Масло', 30], ['подсолнечное', 70]], [36, ['1', 0], ['шт', 260], ['5', 320], ['175,00', 400], ['875,00', 480]],
    [42, ['бутылка', 30], ['1', 80], ['л', 92]]];
  const top = [[70, ['2', 0], ['Мука', 30], ['пшеничная', 62], ['мешок', 260], ['1', 320], ['1', 400], ['050,00', 412], ['1', 480], ['050,00', 492]],
    [82, ['первый', 30], ['сорт', 72]], [94, ['мешок', 30], ['30', 66], ['кг', 84]]];
  const tight = [[106, ['3', 0], ['Соль', 30], ['кг', 260], ['2', 320], ['30,00', 400], ['60,00', 480]]];
  const preview = newInvoicePreview();
  addInvoiceLayout(preview, words([header, ...centred, ...top, ...tight, [130, ['Итого', 30], ['1', 480], ['985,00', 492]],
    [150, ['Отпустил', 0], ['Принял', 320]]]), '');
  finishInvoice(preview, false);
  assert.deepEqual(preview.lines.map(({ rowNumber, name, quantity, price, total }) => [rowNumber, name, quantity, price, total]), [
    [1, 'Масло подсолнечное бутылка 1 л', 5, 175, 875],
    [2, 'Мука пшеничная первый сорт мешок 30 кг', 1, 1050, 1050],
    [3, 'Соль', 2, 30, 60]]);
  assert.equal(preview.total, 1985);
  assert.deepEqual(preview.issues, []);
  assert.deepEqual(preview.warnings, []);
});

test('a long name that runs past its heading does not spill into the next column', () => {
  const preview = newInvoicePreview();
  addInvoiceLayout(preview, words([[10, ['Наименование', 60], ['Ед.', 300], ['Кол-во', 360], ['Цена', 440], ['Сумма', 520]],
    [30, ['Дрожжи', 0], ['сухие', 48], ['хлебопекарные,', 84], ['упаковка', 180], ['20', 240], ['г', 258], ['шт', 300], ['10', 360], ['25,00', 440], ['250,00', 520]]]), '');
  assert.deepEqual(preview.lines.map(({ name, unit, quantity }) => [name, unit, quantity]), [['Дрожжи сухие хлебопекарные, упаковка 20 г', 'шт', 10]]);
});

test('a table that continues on the next page keeps its columns without a second heading', () => {
  const preview = newInvoicePreview();
  const first = addInvoiceLayout(preview, words([[10, ['Товар', 0], ['Количество', 200], ['Цена', 320], ['Сумма', 400]],
    [30, ['Сахар', 0], ['2', 200], ['90,00', 320], ['180,00', 400]]]), '');
  addInvoiceLayout(preview, words([[10, ['Рис', 0], ['3', 200], ['120,00', 320], ['360,00', 400]],
    [30, ['Итого', 0], ['540,00', 400]]]), '', false, first);
  assert.deepEqual(preview.lines.map(({ name, quantity, total }) => [name, quantity, total]), [['Сахар', 2, 180], ['Рис', 3, 360]]);
  assert.equal(preview.total, 540);
});

test('plain text rows: arithmetic decides where a thousands separator is and where a pack size ends the name', () => {
  const preview = newInvoicePreview();
  addInvoiceText(preview, ['4 Мука пшеничная, мешок 30 кг мешок 1 1 050,00 1 050,00', '5 Масло бутылка 1 л шт. 5 175,00 875,00',
    'Сахар кг 12 1 250.50 15 006.00', 'Вода питьевая 5 л 2 100,00 200,00', 'ИТОГО 17 131,00'].join('\n'));
  assert.deepEqual(preview.lines.map(({ rowNumber, name, unit, quantity, price, total }) => [rowNumber, name, unit, quantity, price, total]), [
    [4, 'Мука пшеничная, мешок 30 кг', 'мешок', 1, 1050, 1050], [5, 'Масло бутылка 1 л', 'шт.', 5, 175, 875],
    [undefined, 'Сахар', 'кг', 12, 1250.5, 15006], [undefined, 'Вода питьевая 5 л', '', 2, 100, 200]]);
  assert.equal(preview.total, 17131);
  assert.deepEqual(finishInvoice(preview, false).issues, []);
});

test('pack sizes convert to stock units; a weight in the unit column is never multiplied by the name', () => {
  const stock = (name, unit, quantity) => invoicePackaging(name, unit, quantity).stock;
  assert.deepEqual(stock('Масло, бутылка 1 л', 'шт', 5), { unit: 'ml', quantity: 5000 });
  assert.deepEqual(stock('Дрожжи, упаковка 20 г', 'шт.', 10), { unit: 'g', quantity: 200 });
  assert.deepEqual(stock('Мука, мешок 30 кг', 'мешок', 1), { unit: 'g', quantity: 30000 });
  assert.deepEqual(stock('Яйцо С1, коробка по 12 шт', 'кор', 3), { unit: 'pcs', quantity: 36 });
  assert.deepEqual(stock('Творог 500 г', 'уп', 2), { unit: 'g', quantity: 1000 });
  assert.deepEqual(stock('Сок 0,5л', 'шт', 6), { unit: 'ml', quantity: 3000 });
  assert.deepEqual(stock('Сок 0.5 л', 'бут', 6), { unit: 'ml', quantity: 3000 });
  assert.deepEqual(stock('Вода 12×0,5 л', 'уп', 2), { unit: 'ml', quantity: 12000 });
  assert.deepEqual(stock('Мука в/с 50 кг', 'кг', 100), { unit: 'g', quantity: 100000 }, 'the unit column already says kilograms');
  assert.deepEqual(stock('Молоко 3,2%', 'л', 1.5), { unit: 'ml', quantity: 1500 });
  assert.deepEqual(stock('Лимон', 'шт', 7), { unit: 'pcs', quantity: 7 });
  assert.deepEqual(stock('Мука', 'мешок 25 кг', 2), { unit: 'g', quantity: 50000 });
  assert.equal(stock('Сахар', 'уп', 3), null, 'a pack without a size is not converted by guessing');
  assert.equal(stock('Дрожжи, упаковка 20', 'шт', 10), null, 'a pack size with its unit lost is not treated as pieces');
  assert.equal(stock('Соль', 'кг', null), null);
  assert.deepEqual(invoicePackaging('Сыр 45% 200 г, уп.', 'шт', 4), { normalizedName: 'Сыр 45%',
    packaging: { type: 'упаковка', size: 200, unit: 'g' }, stock: { unit: 'g', quantity: 800 }, unclear: false });
});

test('validation reports what does not add up and never fills in a missing value', () => {
  const line = (name, quantity, price, total, more = {}) => ({ name, unit: 'кг', quantity, price, total, ...more });
  const check = (lines, document = {}) => {
    const preview = { ...newInvoicePreview(), lines, ...document };
    return finishInvoice(preview, false);
  };
  const codes = (preview) => preview.issues.map((issue) => [issue.code, issue.severity, issue.line]);

  assert.deepEqual(codes(check([line('Мука', 2, 50, 100), line('Соль', 1, 30, 30)], { total: 130, lineCount: 2 })), []);
  assert.deepEqual(codes(check([line('Мука', 2, 50, 100)], { total: 925 })), [['total_mismatch', 'critical', undefined]]);
  assert.deepEqual(codes(check([line('Мука', 50, 1, 1050)], { total: 1050 })), [['line_sum_mismatch', 'critical', 0]]);
  assert.deepEqual(codes(check([line('Мука', 2, 50, 100)], { total: 100, lineCount: 4 })), [['line_count_mismatch', 'critical', undefined]]);
  assert.deepEqual(codes(check([line('Мука', 2, 50, 100, { rowNumber: 1 }), line('Соль', 1, 30, 30, { rowNumber: 4 })], { total: 130 })),
    [['rows_missing', 'critical', undefined]]);
  assert.match(check([line('Мука', 2, 50, 100, { rowNumber: 1 }), line('Соль', 1, 30, 30, { rowNumber: 4 })], { total: 130 }).issues[0].message, /№ 2, 3/);
  assert.deepEqual(codes(check([line('Мука', 2, 50, 100), line('Мука', 2, 50, 100)], { total: 200 })), [['duplicate_line', 'warning', 1]]);
  assert.deepEqual(codes(check([line('Мука', 2, 50, 100)])), [['total_missing', 'warning', undefined]]);
  assert.deepEqual(codes(check([line('Мука', 2, 50, 90, { discount: 10 })], { total: 90 })), [], 'a line discount explains the lower sum');
  assert.deepEqual(codes(check([line('Мука', 2, 50, 100), line('Соль', 1, 30, 30)], { total: 120, discount: 10 })), [], 'a document discount explains the total');

  const unread = check([line('Мука', null, null, null)], { total: 100 });
  assert.deepEqual(codes(unread), [['quantity_missing', 'critical', 0], ['amount_missing', 'critical', 0]]);
  assert.deepEqual([unread.lines[0].quantity, unread.lines[0].price, unread.lines[0].total, unread.lines[0].stock], [null, null, null, null]);
  assert.equal(unread.lines[0].confidence, 0.3);
  assert.deepEqual(validateInvoice({ ...newInvoicePreview(), lines: [] }), []);
});

test('product matching: synonyms, abbreviations, typos and Kyrgyz names; similar names of other goods are left alone', () => {
  const catalog = [['flour', 'Мука', 'mass'], ['oil', 'Масло растительное', 'volume'], ['butter', 'Масло сливочное', 'mass'],
    ['yeast', 'Дрожжи', 'mass'], ['salt', 'Соль', 'mass'], ['sugar', 'Сахар', 'mass'], ['milk25', 'Молоко 2,5%', 'volume'],
    ['milk32', 'Молоко 3,2%', 'volume'], ['rice', 'Рис', 'mass']].map(([id, name, unitType]) => ({ id, name, unitType }));
  const match = (name, items = catalog, ...rest) => matchInvoiceLine({ name }, items, ...rest);
  const found = (name, items) => match(name, items).ingredientId;

  assert.equal(found('Мука пшеничная 1-го сорта, мешок 30 кг'), 'flour');
  assert.equal(found('Масло подсолнечное рафинированное, бутылка 1 л'), 'oil');
  assert.equal(found('Дрожжи сухие быстродействующие'), 'yeast');
  assert.equal(found('Соль пищевая йодированная'), 'salt');
  assert.equal(found('МАСЛО ПОДСОЛН. РАФ. 1л'), 'oil', 'abbreviations');
  const typo = match('Маионез Провансаль', [...catalog, { id: 'mayo', name: 'Майонез', unitType: 'mass' }]);
  assert.equal(typo.ingredientId, null, 'a likely typo is offered, not chosen');
  assert.deepEqual(typo.candidates.map((entry) => entry.ingredientId), ['mayo']);
  assert.equal(found('Лимонная кислота', [{ id: 'lemon', name: 'Лимон', unitType: 'count' }]), null);
  assert.equal(found('Ун 1-сорт'), 'flour', 'Kyrgyz name');
  assert.equal(found('Кум шекер 50 кг'), 'sugar');
  assert.equal(found('Молоко 3.2% 1 л'), 'milk32', 'fat content tells the goods apart');
  assert.equal(match('Мука').source, 'exact');
  assert.equal(match('Мука').confidence, 1);

  assert.equal(found('Масло оливковое Extra Virgin'), null, 'olive oil is neither sunflower oil nor butter');
  assert.equal(found('Маслины без косточки'), null);
  assert.equal(found('Рисовая лапша'), null, 'a short word is never matched loosely');
  assert.equal(found('Сода пищевая'), null);
  assert.deepEqual(match('Сода пищевая').candidates, []);

  const grades = [{ id: 'top', name: 'Мука пшеничная в/с', unitType: 'mass' }, { id: 'first', name: 'Мука пшеничная 1 сорт', unitType: 'mass' }];
  assert.equal(found('Мука пшеничная первый сорт', grades), 'first');
  assert.equal(found('Мука пшеничная высший сорт', grades), 'top');
  const both = match('Мука пшеничная', [{ id: 'a', name: 'Мука', unitType: 'mass' }, { id: 'b', name: 'Мука', unitType: 'mass' }]);
  assert.equal(both.ingredientId, null, 'two equally good products are offered, not chosen');
  assert.deepEqual(both.candidates.map((entry) => entry.ingredientId).sort(), ['a', 'b']);
  assert.equal(found('Масло подсолнечное', [...catalog, { id: 'sunflower', name: 'Масло подсолнечное', unitType: 'volume' }]), null,
    'a synonym and the exact name are the same product kept twice: the user decides');
});

test('confirmed names are remembered per cafe and per supplier and beat the guess by name', () => {
  const catalog = [{ id: 'flour', name: 'Мука', unitType: 'mass' }, { id: 'premium', name: 'Мука Макфа', unitType: 'mass' },
    { id: 'sauce', name: 'Соус фирменный', unitType: 'volume' }];
  const key = invoiceNameKey('Мука пшеничная 1-го сорта, мешок 30 кг');
  assert.equal(key, invoiceNameKey('МУКА ПШЕНИЧНАЯ 1 сорт (мешок 50кг)'), 'pack size and letter case do not change the remembered name');
  const line = { name: 'Мука пшеничная 1 сорт, мешок 50 кг' };
  assert.equal(matchInvoiceLine(line, catalog).ingredientId, 'flour');
  const general = [{ nameKey: key, supplierKey: '', ingredientId: 'premium', hits: 1 }];
  assert.deepEqual(matchInvoiceLine(line, catalog, general), { ingredientId: 'premium', confidence: 1, source: 'confirmed',
    candidates: [{ ingredientId: 'premium', name: 'Мука Макфа', score: 1 }] });
  const perSupplier = [{ nameKey: key, supplierKey: 'north', ingredientId: 'premium', hits: 3 }, { nameKey: key, supplierKey: 'south', ingredientId: 'flour', hits: 1 }];
  assert.equal(matchInvoiceLine(line, catalog, perSupplier, 'north').ingredientId, 'premium');
  assert.equal(matchInvoiceLine(line, catalog, perSupplier, 'south').ingredientId, 'flour');
  const unknownSupplier = matchInvoiceLine(line, catalog, perSupplier, 'west');
  assert.equal(unknownSupplier.ingredientId, null, 'suppliers disagree, so a new supplier gets both options');
  assert.deepEqual(unknownSupplier.candidates.map((entry) => entry.ingredientId).sort(), ['flour', 'premium']);
  const named = [{ nameKey: invoiceNameKey('Заправка №7'), supplierKey: '', ingredientId: 'sauce', hits: 1 }];
  assert.equal(matchInvoiceLine({ name: 'Заправка №7' }, catalog, named).ingredientId, 'sauce', 'a name with nothing in common is matched once confirmed');
  assert.equal(matchInvoiceLine(line, catalog, [{ nameKey: key, supplierKey: '', ingredientId: 'deleted', hits: 1 }]).ingredientId, 'flour',
    'a remembered product that no longer exists is ignored');
  assert.equal(supplierNameKey('ОсОО «Юг Бакалея» (условное наименование)'), supplierNameKey('Юг Бакалея'));
});
