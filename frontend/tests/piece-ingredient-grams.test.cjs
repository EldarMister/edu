const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');

function load(name) {
  const code = ts.transpileModule(readFileSync(resolve(__dirname, '../src/features/admin/pages/warehouse', name), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const exports = {};
  new Function('exports', code.outputText)(exports);
  return exports;
}

const { pieceGrossGrams, pieceNetWeight, piecesFromGrams } = load('recipe-draft-values.ts');
const { pieceStockWeight, stockQuantity } = load('balance-format.ts');

test('200 g of a 400 g sausage is half a piece, the same norm as typing 0,5 шт', () => {
  assert.equal(piecesFromGrams(200, 400), 0.5);
  assert.equal(pieceGrossGrams(piecesFromGrams(200, 400), 400), 200);
  assert.equal(pieceNetWeight(0.5, 400), 200);
  assert.equal(piecesFromGrams(400, 400), 1);
  assert.equal(piecesFromGrams(600, 400), 1.5);
});

test('a gram gross keeps the 0,001 шт the server stores, rounding half up', () => {
  assert.equal(piecesFromGrams(133, 400), 0.333);
  assert.equal(pieceGrossGrams(0.333, 400), 133.2);
  assert.equal(piecesFromGrams(150, 380), 0.395);
  assert.equal(piecesFromGrams(0.3, 600), 0.001);
  assert.equal(piecesFromGrams(0.1, 400), 0);
  assert.equal(pieceGrossGrams(0.333, 300), 99.9);
});

test('grams cannot be converted without a positive piece weight or a valid amount', () => {
  for (const weight of [null, undefined, 0, -400, Number.NaN]) assert.equal(piecesFromGrams(200, weight), null);
  for (const grams of [null, undefined, -1, Number.POSITIVE_INFINITY]) assert.equal(piecesFromGrams(grams, 400), null);
  assert.equal(pieceGrossGrams(null, 400), null);
  assert.equal(pieceGrossGrams(0.5, null), null);
});

test('piece stock shows its weight when the card knows one piece', () => {
  const sausage = { unit: 'шт', unitType: 'count', pieceWeightGrams: 400 };
  assert.equal(stockQuantity(2.5, sausage), '2,5 шт (1 кг)');
  assert.equal(stockQuantity(1.5, sausage), '1,5 шт (600 г)');
  assert.equal(stockQuantity(3, sausage), '3 шт (1,2 кг)');
  assert.equal(stockQuantity(0.333, sausage), '0,333 шт (133,2 г)');
  assert.equal(stockQuantity(-0.5, sausage), '-0,5 шт (-200 г)');
  assert.equal(stockQuantity(0, sausage), '0 шт');
  assert.equal(stockQuantity(2.5, sausage, false), '2,5 (1 кг)');
  assert.equal(stockQuantity(4, { unit: 'шт', unitType: 'count', pieceWeightGrams: null }), '4 шт');
  assert.equal(stockQuantity(1.25, { unit: 'кг', unitType: 'mass' }), '1,250 кг');
  assert.equal(pieceStockWeight(10, 55), '550 г');
  assert.equal(pieceStockWeight(2, 0), null);
});

test('50 ml of a 500 ml bottle is a tenth of a piece, and the stock shows its volume', () => {
  const { pieceStockVolume } = load('balance-format.ts');
  assert.equal(piecesFromGrams(50, 500), 0.1);
  assert.equal(pieceGrossGrams(0.1, 500), 50);
  assert.equal(piecesFromGrams(330, 1000), 0.33);
  const bottle = { unit: 'шт', unitType: 'count', pieceVolumeMl: 500 };
  assert.equal(stockQuantity(7, bottle), '7 шт (3,5 л)');
  assert.equal(stockQuantity(1, bottle), '1 шт (500 мл)');
  assert.equal(stockQuantity(0, bottle), '0 шт');
  assert.equal(stockQuantity(2, { ...bottle, pieceWeightGrams: 520 }), '2 шт (1,04 кг, 1 л)');
  assert.equal(stockQuantity(4, { unit: 'шт', unitType: 'count', pieceVolumeMl: null }), '4 шт');
  assert.equal(pieceStockVolume(3, 0), null);
});

test('pieces with a volume add their millilitres to a liquid preparation', () => {
  const { preparationYieldBase } = load('recipe-draft-values.ts');
  const water = { unitType: 'volume', unitFactor: 1, netAmount: 200 };
  const bottle = { unitType: 'count', unitFactor: 1, netAmount: 0.1, pieceVolumeMl: 500 };
  assert.equal(preparationYieldBase('volume', [water, bottle]), 250);
  assert.equal(preparationYieldBase('volume', [water, { ...bottle, pieceVolumeMl: null }]), null);
  assert.equal(preparationYieldBase('volume', [water, { ...bottle, netAmount: 0, pieceVolumeMl: null }]), 200);
  // A weight output still needs the piece's weight: millilitres are not grams here.
  assert.equal(preparationYieldBase('mass', [{ unitType: 'mass', unitFactor: 1, netAmount: 100 }, bottle]), null);
});

test('the card keeps one size per piece: the unit decides between weight and volume', () => {
  const { parsePieceSize, pieceSizeField } = load('recipe-draft-values.ts');
  assert.deepEqual(parsePieceSize('500', 'ml'), { pieceWeightGrams: null, pieceVolumeMl: 500 });
  assert.deepEqual(parsePieceSize('0,5', 'l'), { pieceWeightGrams: null, pieceVolumeMl: 500 });
  assert.deepEqual(parsePieceSize('1.5', 'l'), { pieceWeightGrams: null, pieceVolumeMl: 1500 });
  assert.deepEqual(parsePieceSize('400', 'g'), { pieceWeightGrams: 400, pieceVolumeMl: null });
  assert.deepEqual(parsePieceSize('0,33', 'kg'), { pieceWeightGrams: 330, pieceVolumeMl: null });
  assert.deepEqual(parsePieceSize('54,3', 'g'), { pieceWeightGrams: 54.3, pieceVolumeMl: null });
  assert.deepEqual(parsePieceSize(' ', 'l'), { pieceWeightGrams: null, pieceVolumeMl: null });
  for (const [text, unit] of [['0', 'ml'], ['-1', 'g'], ['abc', 'l'], ['1,2345', 'g'], ['0,0000001', 'kg'], ['100000000', 'kg']]) {
    assert.equal(parsePieceSize(text, unit), undefined);
  }
  assert.deepEqual(pieceSizeField({ pieceVolumeMl: 500 }), { text: '500', unit: 'ml' });
  assert.deepEqual(pieceSizeField({ pieceVolumeMl: 1500 }), { text: '1,5', unit: 'l' });
  assert.deepEqual(pieceSizeField({ pieceWeightGrams: 400, pieceVolumeMl: null }), { text: '400', unit: 'g' });
  assert.deepEqual(pieceSizeField({ pieceWeightGrams: 2000 }), { text: '2', unit: 'kg' });
  assert.deepEqual(pieceSizeField({ pieceWeightGrams: 650, pieceVolumeMl: 500 }), { text: '650', unit: 'g' });
  assert.deepEqual(pieceSizeField(null), { text: '', unit: 'g' });
});
