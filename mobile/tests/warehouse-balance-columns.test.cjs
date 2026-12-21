const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const file = path.join(__dirname, '../src/utils/warehouseBalanceColumns.ts');
const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const columns = {};
new Function('exports', 'require', outputText)(columns, () => ({}));
const plain = (value) => JSON.parse(JSON.stringify(value));

test('balances show the «с НДС» pair by default only when the cafe has VAT', () => {
  const vat = columns.balanceColumnChoice([], true, true);
  assert.deepEqual(plain(vat.columns), ['name', 'kind', 'category', 'stock', 'costWithVat', 'totalWithVat', 'limit']);
  assert.equal(columns.balanceColumnSpec('cost', true).label, 'Учётная себестоимость');
  assert.equal(columns.balanceColumnSpec('total', true).label, 'Учётная сумма');
  const plainCafe = columns.balanceColumnChoice([], true, false);
  assert.deepEqual(plain(plainCafe.columns), ['name', 'kind', 'category', 'stock', 'cost', 'total', 'limit']);
  assert.equal(plainCafe.options.includes('costWithVat'), false);
  assert.equal(columns.balanceColumnSpec('cost', false).label, 'Себестоимость');
  assert.equal(columns.balanceColumnSpec('total', false).label, 'Сумма');
});

test('a saved «с НДС» choice maps onto the book columns without VAT, and costs stay hidden without the right', () => {
  const saved = ['name', 'stock', 'costWithVat', 'totalWithVat'];
  assert.deepEqual(plain(columns.balanceColumnChoice(saved, true, false).columns), ['name', 'stock', 'cost', 'total']);
  assert.deepEqual(plain(columns.balanceColumnChoice(saved, true, true).columns), saved);
  assert.deepEqual(plain(columns.balanceColumnChoice([], false, true).columns), ['name', 'kind', 'category', 'stock', 'limit']);
});

test('type labels follow the PWA, packaging and consumables included', () => {
  assert.equal(columns.balanceKindLabel({ kind: 'packaging' }), 'Упаковка');
  assert.equal(columns.balanceKindLabel({ kind: 'consumable' }), 'Расходник');
  assert.equal(columns.balanceKindLabel({ kind: 'beverage' }), 'Товар');
  assert.equal(columns.balanceKindLabel({ kind: 'raw', isPrepared: true }), 'Полуфабрикат');
  assert.equal(columns.balanceKindLabel({ kind: 'prepared_dish', isPrepared: true }), 'Готовое блюдо');
  assert.equal(columns.balanceKindLabel({ kind: 'raw' }), 'Ингредиент');
});

test('category filter keys: catalogued by id, warehouse-only by text, numbered twins', () => {
  const options = columns.balanceCategoryFilterOptions({
    categories: [], uncataloguedCategories: ['Овощи', 'Напитки'],
    categoryOptions: [{ id: 'b', name: 'Овощи', number: 2 }, { id: 'a', name: 'Овощи', number: 1 }],
  }, []);
  assert.deepEqual(plain(options).map(({ label }) => label),
    ['Без категории', 'Овощи · №1', 'Овощи · №2', 'Овощи · складские позиции', 'Напитки']);
  const unpacked = columns.unpackBalanceCategoryKeys(options.slice(0, 2).map(({ value }) => value).concat(options[3].value));
  assert.deepEqual(plain(unpacked), { categoryIds: ['a'], uncataloguedCategories: ['', 'Овощи'], categories: [] });
  const legacy = columns.balanceCategoryFilterOptions({ categories: ['Мясо'] }, []);
  assert.deepEqual(plain(legacy).map(({ label }) => label), ['Без категории', 'Мясо']);
  assert.deepEqual(plain(columns.unpackBalanceCategoryKeys([legacy[1].value])), { categoryIds: [], uncataloguedCategories: [], categories: ['Мясо'] });
});
