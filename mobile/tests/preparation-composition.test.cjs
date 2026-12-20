// Port of PWA frontend/tests/preparation-composition.test.cjs.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');

const files = {
  './preparationComposition': 'screens/admin/preparationComposition.ts',
  './menuRecipeDraft': 'screens/admin/menuRecipeDraft.ts',
  '@/services/api/warehouseUnits': 'services/api/warehouseUnits.ts',
};
const modules = new Map();
function load(name) {
  const file = files[name];
  if (!file) throw new Error('Unexpected dependency: ' + name);
  if (modules.has(file)) return modules.get(file);
  const code = ts.transpileModule(readFileSync(resolve(__dirname, '../src', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const exports = {};
  modules.set(file, exports);
  new Function('exports', 'require', code.outputText)(exports, load);
  return exports;
}

const { draftNetAmount, followLinkedVolume, preparationDraftRows, preparationPayloadItems, preparationPreview,
  preparationYield } = load('./preparationComposition');

const saved = [
  { ingredientId: 'potato', name: 'Картофель', quantity: 1, unit: 'kg', netAmount: null, lossPercent: 0,
    processingBasis: 'gross', processingStages: [{ method: 'cleaning', lossPercent: 20 }], lineCost: 50, knownLineCost: 50 },
  { ingredientId: 'oil', name: 'Масло', quantity: 100, unit: 'ml', netAmount: null, lossPercent: 0, measuredNetWeightGrams: 100 },
  { ingredientId: 'egg', name: 'Яйцо', quantity: 2, unit: 'pcs', netAmount: null, lossPercent: 0 },
  { ingredientId: 'box', name: 'Контейнер', quantity: 1, unit: 'pcs', netAmount: null, lossPercent: 0 },
];
const stock = new Map([
  ['potato', { name: 'Картофель', kind: 'raw', avgCostBase: 0.05 }],
  ['oil', { name: 'Масло', kind: 'raw', avgCostBase: 0.2 }],
  ['egg', { name: 'Яйцо', kind: 'raw', avgCostBase: null, pieceWeightGrams: 50, roundPieceWriteoff: true }],
  ['box', { name: 'Контейнер', kind: 'packaging', avgCostBase: 3 }],
]);

test('saved preparation rows open as tech card rows and net follows gross and the method losses', () => {
  const [potato, oil] = preparationDraftRows(saved);
  assert.deepEqual([potato.amount, potato.unit, potato.unitType, potato.processingBasis], [1, 'kg', 'mass', 'gross']);
  assert.equal(draftNetAmount(potato), 0.8);
  assert.equal(draftNetAmount({ ...potato, amount: 2 }), 1.6);
  assert.equal(draftNetAmount({ ...potato, processingBasis: 'manual', netAmount: 0.7 }), 0.7);
  assert.equal(oil.measuredNetWeightGrams, 100);
  assert.equal(Object.hasOwn(potato, 'measuredNetWeightGrams'), false);
});

test('rows saved before the basis existed keep a typed net as manual', () => {
  const [typed, automatic] = preparationDraftRows([
    { ingredientId: 'a', name: 'А', quantity: 500, unit: 'g', netAmount: 430, lossPercent: 14 },
    { ingredientId: 'b', name: 'Б', quantity: 500, unit: 'g', netAmount: null, lossPercent: 10, processingMethod: 'frying' },
  ]);
  assert.deepEqual([typed.processingBasis, draftNetAmount(typed)], ['manual', 430]);
  assert.deepEqual([automatic.processingBasis, draftNetAmount(automatic)], ['gross', 450]);
});

test('the default yield is the sum of nets: packaging is left out, pieces use their weight, 1 ml counts as 1 g', () => {
  const rows = preparationDraftRows(saved);
  assert.equal(preparationYield('mass', rows, stock), 800 + 100 + 100);
  const unweighed = rows.map((row) => row.ingredientId === 'oil' ? { ...row, measuredNetWeightGrams: undefined, amount: 250 } : row);
  assert.equal(preparationYield('mass', unweighed, stock), 800 + 250 + 100);
  const noPieceWeight = new Map([...stock, ['egg', { ...stock.get('egg'), pieceWeightGrams: null }]]);
  assert.equal(preparationYield('mass', rows, noPieceWeight), null);
  assert.equal(preparationYield('volume', rows, stock), null);
});

test('a bottle counted in pieces goes into the yield by its volume, like a liquid', () => {
  const rows = preparationDraftRows([saved[1], { ingredientId: 'syrup', name: 'Сироп', quantity: 0.1, unit: 'pcs', netAmount: null, lossPercent: 0 }]);
  const bottle = new Map([...stock, ['syrup', { name: 'Сироп', kind: 'raw', avgCostBase: 300, pieceVolumeMl: 500 }]]);
  assert.equal(preparationYield('volume', rows, bottle), 100 + 50);
  // No weight on the card: 1 ml counts as 1 g, as for the oil. A weight on the card wins.
  assert.equal(preparationYield('mass', rows, bottle), 100 + 50);
  const weighed = new Map([...bottle, ['syrup', { ...bottle.get('syrup'), pieceWeightGrams: 650 }]]);
  assert.equal(preparationYield('mass', rows, weighed), 100 + 65);
  assert.equal(preparationYield('volume', rows, weighed), 100 + 50);
});

test('a liquid saved as 1 ml = 1 g keeps the link when gross changes, a weighed one does not', () => {
  const rows = preparationDraftRows(saved);
  const next = rows.map((row) => row.ingredientId === 'oil' ? { ...row, amount: 150 } : row);
  assert.equal(followLinkedVolume(rows, next)[1].measuredNetWeightGrams, 150);
  const weighed = rows.map((row) => row.ingredientId === 'oil' ? { ...row, measuredNetWeightGrams: 92 } : row);
  const changed = weighed.map((row) => row.ingredientId === 'oil' ? { ...row, amount: 150 } : row);
  assert.equal(followLinkedVolume(weighed, changed)[1].measuredNetWeightGrams, 92);
});

test('the request keeps the preparation format: quantity, unit and the basis used for the weights', () => {
  const rows = preparationDraftRows(saved);
  const [potato, oil, egg] = preparationPayloadItems(rows);
  assert.deepEqual(potato, { ingredientId: 'potato', quantity: 1, unit: 'kg', netAmount: undefined, lossPercent: undefined,
    processingMethod: undefined, processingStages: [{ method: 'cleaning', lossPercent: 20 }], processingBasis: 'gross' });
  assert.deepEqual([oil.quantity, oil.unit, oil.measuredNetWeightGrams, oil.processingMethod], [100, 'ml', 100, null]);
  assert.equal(Object.hasOwn(egg, 'measuredNetWeightGrams'), false);
  const [manual] = preparationPayloadItems([{ ...rows[0], processingBasis: 'manual', netAmount: 0.75 }]);
  assert.deepEqual([manual.netAmount, manual.processingBasis], [0.75, 'manual']);
});

test('row costs follow the typed gross and the total is partial while an ingredient has no price', () => {
  const rows = preparationDraftRows(saved);
  const savedById = new Map(saved.map((item) => [item.ingredientId, item]));
  const preview = preparationPreview(rows, stock, new Map(), savedById);
  assert.deepEqual(preview.items.map(({ lineCost }) => lineCost), [50, 20, null, 3]);
  assert.equal(preview.items[2].stockWriteoffAmount, 2);
  assert.deepEqual([preview.compositionFoodCost, preview.compositionPartialCost, preview.compositionMissingCosts], [null, 73, ['Яйцо']]);
  const priced = new Map([...stock, ['egg', { ...stock.get('egg'), avgCostBase: 12 }]]);
  const doubled = rows.map((row) => row.ingredientId === 'potato' ? { ...row, amount: 2 } : row.ingredientId === 'egg' ? { ...row, amount: 1.5 } : row);
  const full = preparationPreview(doubled, priced, new Map(), savedById);
  assert.deepEqual(full.items.map(({ lineCost }) => lineCost), [100, 20, 18, 3]);
  assert.equal(full.items[2].stockWriteoffAmount, 2);
  assert.deepEqual([full.compositionFoodCost, full.compositionPartialCost], [141, null]);
});

test('a preparation without stock is priced by the server and falls back to the saved cost until it answers', () => {
  const item = { ingredientId: 'sauce', name: 'Соус', quantity: 200, unit: 'g', netAmount: null, lossPercent: 0, processingBasis: 'gross',
    lineCost: 44, knownLineCost: 44 };
  const rows = preparationDraftRows([item]);
  const virtualStock = new Map([['sauce', { name: 'Соус', kind: 'preparation', avgCostBase: null, isPrepared: true, preparationMode: 'virtual' }]]);
  const savedById = new Map([['sauce', item]]);
  assert.equal(preparationPreview(rows, virtualStock, new Map(), savedById).compositionFoodCost, 44);
  const answered = new Map([['sauce', { lineCost: 46, lineCostForScaling: 46.2, knownLineCost: 46 }]]);
  assert.equal(preparationPreview(rows, virtualStock, answered, savedById).items[0].lineCost, 46.2);
  const changed = [{ ...rows[0], amount: 300 }];
  assert.equal(preparationPreview(changed, virtualStock, new Map(), savedById).compositionFoodCost, null);
});
