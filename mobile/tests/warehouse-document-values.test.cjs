const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(file) {
  const module = { exports: {} };
  const source = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(source, { module, exports: module.exports, require(name) {
    if (name === 'expo-crypto') return require('node:crypto');
    if (name === '@/services/api/warehouseUnits') return load('services/api/warehouseUnits.ts');
    throw new Error(`Unexpected runtime dependency: ${name}`);
  }});
  return module.exports;
}
const counts = load('utils/warehouseDocumentForm.ts');
const form = load('utils/warehouseWriteoffForm.ts');
const { documentStockShortages } = load('utils/warehouseStockShortages.ts');
const plain = (value) => JSON.parse(JSON.stringify(value));

test('partial count draft preserves selected uncounted rows and an explicit zero', () => {
  const draft = counts.documentQuantities([{ ingredientId: 'rice', value: '' }, { ingredientId: 'oil', value: '0' }, { ingredientId: 'milk', value: ' 1,25 ' }], true);
  assert.deepEqual(plain(draft.items), [{ ingredientId: 'rice', quantity: null }, { ingredientId: 'oil', quantity: 0 }, { ingredientId: 'milk', quantity: 1.25 }]);
  assert.equal(draft.valid, true);
  assert.equal(draft.canSubmit, false);
  assert.equal(draft.counted, 2);
  assert.equal(counts.documentQuantities([{ ingredientId: 'oil', value: '0' }], true).canSubmit, true);
});

test('clearing a saved count remains null; invalid values and empty submissions never finalize', () => {
  assert.equal(counts.documentQuantity('   '), null);
  for (const value of ['-1', 'Infinity', '1e3', '2..3', 'abc']) assert.equal(counts.documentQuantities([{ ingredientId: 'x', value }], true).valid, false, value);
  assert.equal(counts.documentQuantities([], true).canSubmit, false);
  assert.equal(counts.documentQuantities([{ ingredientId: 'x', value: '0' }], false).valid, false);
});

test('stock warnings aggregate matching units and convert deficits to the balance unit', () => {
  const catalogue = [{ id: 'rice', name: 'Рис', unit: 'кг', stockBase: 1000 }];
  const demands = [
    { ingredientId: 'rice', quantity: 0.4, unit: 'kg' },
    { ingredientId: 'rice', quantity: 625, unit: 'г.' },
    { ingredientId: 'rice', quantity: 5, unit: 'l' },
    { ingredientId: 'missing', quantity: 5, unit: 'kg' },
    { ingredientId: 'rice', quantity: -10, unit: 'g' },
  ];
  assert.deepEqual(plain(documentStockShortages(catalogue, demands)), [
    { ingredientId: 'rice', name: 'Рис', unit: 'кг', available: 1, requested: 1.025, deficit: 0.025 },
  ]);
  assert.deepEqual(plain(documentStockShortages(catalogue, [{ ingredientId: 'rice', quantity: 1, unit: 'kg' }])), []);
});

test('registry uses accounting date, then posting, then creation date', () => {
  const doc = { createdAt: 'created', postedAt: 'posted', effectiveAt: 'effective', countedAt: 'counted' };
  assert.equal(counts.documentOperationDate(doc), 'counted');
  assert.equal(counts.documentOperationDate({ ...doc, countedAt: null }), 'effective');
  assert.equal(counts.documentOperationDate({ ...doc, countedAt: null, effectiveAt: null }), 'posted');
});

const saved = { sourceLineId: 'line', kind: 'ingredient', sourceId: 'rice', name: 'Рис', quantity: 2, unit: 'мешок', unitCode: 'kg',
  packageId: 'pack', packageName: 'Мешок', packageQuantity: 25, packageUnit: 'kg', packageFactor: 25000, recipeSignature: 'saved-recipe', parts: [], total: 120 };

test('saved archived package keeps its snapshot and unchanged recipe signature', () => {
  const rows = form.writeoffDraftLines([saved]);
  assert.equal(rows[0].packageSnapshotLineId, saved.sourceLineId);
  assert.equal(rows[0].packageFactor, 25000);
  const plan = form.writeoffPreviewPlan(rows, [saved]);
  assert.equal(plan.needed, false);
  assert.equal(plan.inputs[0].recipeSignature, 'saved-recipe');
  assert.equal(plan.inputs[0].packageSnapshotLineId, 'line');
  const changed = form.writeoffPreviewPlan([{ ...rows[0], quantity: '3' }], [saved]);
  assert.equal(changed.needed, true);
  assert.equal(changed.inputs[0].recipeSignature, undefined);
  assert.equal(changed.inputs[0].packageSnapshotLineId, 'line');
});

test('switching saved package to units retains physical quantity and drops package identity', () => {
  const row = form.writeoffDraftLines([saved])[0];
  const kilograms = form.changeWriteoffUnit(row, 'kg');
  assert.equal(kilograms.quantity, '50');
  assert.equal(kilograms.packageId, undefined);
  assert.equal(kilograms.packageSnapshotLineId, undefined);
  const grams = form.changeWriteoffUnit(kilograms, 'g');
  assert.equal(grams.quantity, '50000');
  assert.equal(form.changeWriteoffUnit(grams, 'l'), grams);
});

test('decimal comma input and duplicate products keep independent source identities', () => {
  const row = { ...form.writeoffDraftLines([saved])[0], quantity: '1,5' };
  assert.equal(form.writeoffLineInput(row).quantity, 1.5);
  assert.notEqual(form.emptyWriteoffLine().sourceLineId, form.emptyWriteoffLine().sourceLineId);
  const legacy = form.writeoffDraftLines([], [{ ingredientId: 'milk', name: 'Молоко', unit: 'л', quantity: 0.5 }]);
  assert.equal(legacy[0].unit, 'l');
  assert.equal(legacy[0].quantity, '0.5');
});

test('document quantity errors follow the PWA wording for counts, write-offs and return caps', () => {
  assert.equal(counts.documentQuantityError('', true), undefined);
  assert.equal(counts.documentQuantityError('0', true), undefined);
  assert.equal(counts.documentQuantityError('-1', true), 'Введите фактическое количество от 0 и выше.');
  assert.equal(counts.documentQuantityError('', false), 'Введите количество больше нуля.');
  assert.equal(counts.documentQuantityError('0', false), 'Введите количество больше нуля.');
  assert.equal(counts.documentQuantityError('2,5', false, 2.5), undefined);
  assert.equal(counts.documentQuantityError('3', false, 2.5), 'Можно вернуть не больше 2,5.');
});

test('inventory summary ignores floating-point noise and leaves unknown costs undetermined', () => {
  const rows = [
    { quantity: null, difference: null, value: null },
    { quantity: 1, difference: 0.0000001, value: 0 },
    { quantity: 2, difference: -1, value: -50 },
    { quantity: 4, difference: 1, value: null },
  ];
  assert.deepEqual(plain(counts.inventoryCountSummary(rows)), { total: 4, counted: 3, uncounted: 1, shortage: 1, surplus: 1, shortageValue: 50, surplusValue: null });
  assert.equal(rows.filter((row) => counts.inventoryCountMatches(row, 'differences')).length, 2);
  assert.equal(counts.inventoryQuantity(-0.0000001, 'кг', true), '0 кг');
  assert.equal(counts.inventoryQuantity(1.5, 'кг', true), '+1,5 кг');
  assert.equal(counts.formatVariance(-12.345, (value) => `${value} с`), '−12.35 с');
  assert.equal(counts.formatVariance(null, String), '—');
  assert.equal(counts.documentLabel({ kind: 'inventory', mode: 'partial' }), 'Частичная инвентаризация');
});

test('inventory money keeps sub-cent line values and rounds only the total, as PWA inventory-workflow', () => {
  assert.equal(counts.inventoryDifference(0.3, 0.1), 0.2);
  assert.equal(counts.inventoryDifference(1, 1.1), -0.1);
  assert.equal(counts.inventoryDifference(1500, 0), 1500);
  assert.equal(counts.inventoryLineValue(-0.333, 12.3456), -4.1110848);
  assert.equal(counts.inventoryLineValue(0, null), 0);
  assert.equal(counts.inventoryLineValue(1, null), null);
  assert.equal(counts.inventoryLineValue(0.0000015, 2), 0.000003);
  assert.equal(counts.inventoryLineMoney(-4.1110848), '−4,1110848 с');
  assert.equal(counts.inventoryLineMoney(0), '0 с');
  const row = (value, difference = 1) => ({ quantity: 1, difference, value });
  assert.equal(counts.inventoryVarianceTotal([row(0.004), row(0.004)]), 0.01);
  assert.equal(counts.inventoryVarianceTotal([row(1.005)]), 1.01);
  assert.equal(counts.inventoryVarianceTotal([row(-1.005)]), -1.01);
  assert.equal(counts.inventoryVarianceTotal([row(-0.004)]), 0);
  assert.equal(counts.inventoryVarianceTotal([row(1200), { quantity: null, difference: null, value: null }]), 1200);
  assert.equal(counts.inventoryVarianceTotal([row(null)]), null);
  assert.equal(counts.inventoryVarianceTotal([row(null, 0)]), 0);
  assert.equal(counts.inventoryVarianceTotal([]), null);
});

test('a returned sale needs an amount above zero and a reason', () => {
  assert.deepEqual(plain(counts.saleReturnInput('1,5', ' не понадобилось ')), { quantity: 1.5, reason: 'не понадобилось' });
  assert.equal(counts.saleReturnInput('0', 'x'), null);
  assert.equal(counts.saleReturnInput('', 'x'), null);
  assert.equal(counts.saleReturnInput('2', '  '), null);
});

test('write-off rows report product and minimum quantity issues separately', () => {
  const issues = form.writeoffLineIssues([
    { sourceLineId: 'a', kind: 'ingredient', sourceId: '', quantity: '2', unit: 'kg' },
    { sourceLineId: 'b', kind: 'ingredient', sourceId: 'rice', quantity: '0,0000001', unit: 'kg' },
    { sourceLineId: 'c', kind: 'ingredient', sourceId: 'rice', quantity: '0', unit: 'kg' },
    { sourceLineId: 'd', kind: 'ingredient', sourceId: '', quantity: '', unit: 'kg' },
  ]);
  assert.equal(issues.get('a').product, 'Выберите продукт.');
  assert.equal(issues.get('b').quantity, 'Минимальное количество — 0,000001.');
  assert.equal(issues.get('c').quantity, 'Введите количество больше нуля.');
  assert.deepEqual(plain(issues.get('d')), {});
});

test('inventory timing uses count wording while operations keep the operation wording', () => {
  const timing = load('utils/warehouseTiming.ts');
  const future = { mode: 'past', date: '2099-01-01', time: '00:00' };
  const broken = { mode: 'past', date: '2026-02-30', time: '10:00' };
  assert.equal(timing.warehouseTimingError(future, new Date('2026-11-15T00:00:00Z'), false), 'Дата проверки не может быть в будущем.');
  assert.equal(timing.warehouseTimingError(broken, undefined, false), 'Укажите дату и время фактического подсчёта.');
  assert.equal(timing.warehouseTimingError(future, new Date('2026-11-15T00:00:00Z')), 'Дата складской операции не может быть в будущем.');
});

test('inventory register totals the posted and reopened counts only, as PWA inventoryPostedVariance', () => {
  const rows = [
    { status: 'posted', varianceValue: -10.1 }, { status: 'draft', reopenedAt: '2026-12-01T00:00:00Z', varianceValue: 0.2 },
    { status: 'draft', varianceValue: null }, { status: 'reversed', varianceValue: 500 },
  ];
  assert.equal(counts.inventoryPostedVariance(rows), -9.9);
  assert.equal(counts.inventoryPostedVariance([...rows, { status: 'posted', varianceValue: null }]), null);
  assert.equal(counts.formatVariance(counts.inventoryPostedVariance(rows), (value) => value.toFixed(2) + ' с'), '−9.90 с');
});
