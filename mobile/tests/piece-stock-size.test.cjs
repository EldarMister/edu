const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const file = path.join(__dirname, '../src/utils/warehouseBalance.ts');
const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const balance = {};
new Function('exports', 'require', outputText)(balance, () => ({}));

test('piece stock shows its weight or volume when the card knows one piece', () => {
  const sausage = { unit: 'шт', unitType: 'count', pieceWeightGrams: 400 };
  const bottle = { unit: 'шт', unitType: 'count', pieceVolumeMl: 500 };
  assert.equal(balance.stockQuantity(2.5, sausage), '2,5 шт (1 кг)');
  assert.equal(balance.stockQuantity(1.5, sausage), '1,5 шт (600 г)');
  assert.equal(balance.stockQuantity(7, bottle), '7 шт (3,5 л)');
  assert.equal(balance.stockQuantity(1, bottle), '1 шт (500 мл)');
  assert.equal(balance.stockQuantity(0, bottle), '0 шт');
  assert.equal(balance.stockQuantity(7, bottle, false), '7 (3,5 л)');
  assert.equal(balance.stockQuantity(4, { unit: 'шт', unitType: 'count' }), '4 шт');
  assert.equal(balance.stockQuantity(1.25, { unit: 'кг', unitType: 'mass' }), '1,250 кг');
  assert.equal(balance.stockQuantity(1.25, { unit: 'кг', unitType: 'mass' }, false), '1,250');
});
