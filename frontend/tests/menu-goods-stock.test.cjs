const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../src/features/admin/pages/menu-goods-stock.ts'), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const bag = {};
vm.runInNewContext(code, { exports: bag });
const { stockHeirKey, returningVariantId } = bag;
const row = (key, name = '', price = '', id) => ({ key, name, price, id });

test('the first modification keeps the cost of the product it is made from', () => {
  const cola = { stockIngredientId: 'cola', variants: [] };
  assert.equal(stockHeirKey(cola, [row('a')]), 'a');
  assert.equal(stockHeirKey(cola, [row('a', '0,5', '60'), row('b', '1 литр', '70')]), 'a');
  assert.equal(stockHeirKey(cola, [row('a'), row('b', '1 литр', '70')]), 'b', 'an empty row is dropped on save');
  assert.equal(stockHeirKey(cola, []), undefined);
});

test('modifications of a product that already has them, and of a new product, get their own stock items', () => {
  assert.equal(stockHeirKey({ stockIngredientId: 'cola', variants: [{ id: 'v1', stockIngredientId: 'cola' }] }, [row('v1', '0,5', '60', 'v1'), row('b')]), undefined);
  assert.equal(stockHeirKey({ stockIngredientId: null, variants: [] }, [row('a')]), undefined);
  assert.equal(stockHeirKey(undefined, [row('a')]), undefined);
});

test('back to one kind the product takes the only stock item of its modifications', () => {
  assert.equal(returningVariantId({ stockIngredientId: null, variants: [{ id: 'v1', stockIngredientId: 'cola' }] }), 'v1');
  assert.equal(returningVariantId({ stockIngredientId: null, variants: [{ id: 'v1', stockIngredientId: 'a' }, { id: 'v2', stockIngredientId: 'b' }] }), undefined);
  assert.equal(returningVariantId({ stockIngredientId: 'cola', variants: [{ id: 'v1', stockIngredientId: 'cola' }] }), undefined);
  assert.equal(returningVariantId(undefined), undefined);
});
