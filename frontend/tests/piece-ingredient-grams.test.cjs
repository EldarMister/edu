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
