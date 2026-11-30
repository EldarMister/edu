const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const file = path.join(__dirname, '../src/screens/admin/menuRecipeDraft.ts');
const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const moduleUnderTest = { exports: {} };
vm.runInNewContext(outputText, { module: moduleUnderTest, exports: moduleUnderTest.exports, BigInt, require() { return {}; } }, { filename: file });
const draft = moduleUnderTest.exports;
const plain = (value) => JSON.parse(JSON.stringify(value));

test('sale prices accept two decimals with a comma, like the PWA price inputs', () => {
  assert.equal(draft.salePrice('120,5'), 120.5);
  assert.equal(draft.salePrice('007'), 7);
  assert.equal(draft.salePrice('1.234'), null);
  assert.equal(draft.salePrice(''), null);
});

test('nested categories are labelled by path and the hidden root is the main screen', () => {
  const categories = [
    { id: 'menu-root:cafe', name: 'Главный экран' },
    { id: 'drinks', name: 'Напитки', parentId: null },
    { id: 'cold', name: 'Холодные', parentId: 'drinks' },
  ];
  assert.deepEqual(plain(draft.menuCategoryOptions(categories)), [
    { value: 'drinks', label: 'Напитки' }, { value: 'cold', label: 'Напитки / Холодные' },
  ]);
  assert.deepEqual(plain(draft.menuCategoryOptions(categories, { excludeId: 'drinks', includeMain: true })),
    [{ value: 'menu-root:cafe', label: 'Главный экран' }]);
});

test('saved rows become drafts and batch norms scale back to one portion', () => {
  const rows = draft.recipeDraftRows([{
    ingredientId: 'flour', name: 'Мука', unitType: 'mass', amount: 900, amountUnit: 'g', netAmount: 850,
    processingStages: [{ method: 'cleaning', lossPercent: 5 }], processingBasis: 'manual', variantAmounts: { big: 1200 },
  }]);
  assert.equal(rows[0].unit, 'g');
  const portion = draft.scaleRecipeDraftRows(rows, 10, 1);
  assert.equal(portion[0].amount, 90);
  assert.equal(portion[0].netAmount, 85);
  assert.deepEqual(plain(portion[0].variantAmounts), { big: 120 });
  const payload = draft.recipeDraftPayload(portion);
  assert.equal(payload[0].name, undefined);
  assert.equal(payload[0].lossPercent, undefined);
  assert.equal(payload[0].processingMethod, undefined);
});

test('preview items use the unsaved variant norm and drop unsaved variant keys', () => {
  const rows = [{ ingredientId: 'milk', name: 'Молоко', unitType: 'volume', amount: 200, unit: 'ml', netAmount: 180,
    variantAmounts: { saved: 300, draft: 400 } }];
  const [item] = draft.recipePreviewItems(rows, ['saved'], 'draft');
  assert.equal(item.amount, 400);
  assert.equal(item.netAmount, 360);
  assert.deepEqual(plain(item.variantAmounts), { saved: 300 });
});

test('rows are validated like the tech-card editor before saving', () => {
  const base = { ingredientId: 'rice', name: 'Рис', unitType: 'mass', unit: 'g' };
  assert.equal(draft.validRecipeRows([{ ...base, amount: 100 }]), true);
  assert.equal(draft.validRecipeRows([{ ...base, amount: 0 }]), false);
  assert.equal(draft.validRecipeRows([{ ...base, amount: 100, processingBasis: 'net', netAmount: 0 }]), false);
  assert.equal(draft.validRecipeRows([{ ...base, unitType: 'count', unit: 'pcs', amount: 2, netAmount: 3 }]), false);
  assert.deepEqual(plain(draft.processingQuantities(0, 12, 'net', 0.85)), { amount: 14.118, netAmount: 12 });
});

test('cost columns show ranges, variant splits and partial costs', () => {
  const row = (foodCost, extra = {}) => ({ foodCost, missingCosts: [], markupPercent: 50, foodCostPercent: 40, ...extra });
  const money = (value) => value.toFixed(2);
  assert.deepEqual(plain(draft.recipeCost([row(10), row(20)], money)), { label: '10.00 – 20.00', partial: null });
  assert.deepEqual(plain(draft.recipeCost([row(null, { partialFoodCost: 5, missingCosts: ['Сыр'] })], money)), { label: '5.00', partial: ['Сыр'] });
  assert.equal(draft.recipeCost([row(10), row(null)], money).label, 'По вариантам');
  assert.equal(draft.recipeMetric([row(1), row(2, { markupPercent: null })], 'markupPercent', String), 'По вариантам');
  assert.equal(draft.recipeMetric(undefined, 'foodCostPercent', String), '—');
});
