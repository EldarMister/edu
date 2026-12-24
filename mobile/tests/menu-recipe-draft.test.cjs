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

test('ingredient piece weight accepts a decimal comma and preserves clearing', () => {
  assert.equal(draft.parsePieceWeightGrams('125,375'), 125.375);
  assert.equal(draft.parsePieceWeightGrams(''), null);
  assert.equal(draft.parsePieceWeightGrams('0'), undefined);
  assert.equal(draft.parsePieceWeightGrams('2,0001'), undefined);
});

test('preparation yield uses measured volume and piece weights for mass output', () => {
  assert.equal(draft.preparationYieldBase('mass', [
    { unitType: 'mass', unitFactor: 1000, netAmount: 0.1 },
    { unitType: 'count', unitFactor: 1, netAmount: 2.5, pieceWeightGrams: 20 },
    { unitType: 'volume', unitFactor: 1000, netAmount: 0.05, measuredNetWeightGrams: 40 },
  ]), 190);
  assert.equal(draft.preparationYieldBase('mass', [{ unitType: 'volume', unitFactor: 1, netAmount: 10 }]), null);
  assert.equal(draft.preparationYieldBase('volume', [{ unitType: 'volume', unitFactor: 1000, netAmount: 0.7 }]), 700);
});

test('preparation writeoff only rounds configured piece amounts and ignores floating-point noise', () => {
  assert.equal(draft.stockWriteoffQuantity(14.000000000000002, 'pcs', true), 14);
  assert.equal(draft.stockWriteoffQuantity(1.2, 'pcs', true), 2);
  assert.equal(draft.stockWriteoffQuantity(1.2, 'pcs', false), 1.2);
  assert.equal(draft.stockWriteoffQuantity(1.2, 'kg', true), 1.2);
});

test('one size per piece on the card: the unit decides between weight and volume', () => {
  assert.deepEqual(plain(draft.parsePieceSize('500', 'ml')), { pieceWeightGrams: null, pieceVolumeMl: 500 });
  assert.deepEqual(plain(draft.parsePieceSize('1,5', 'l')), { pieceWeightGrams: null, pieceVolumeMl: 1500 });
  assert.deepEqual(plain(draft.parsePieceSize('0,33', 'kg')), { pieceWeightGrams: 330, pieceVolumeMl: null });
  assert.deepEqual(plain(draft.parsePieceSize('54,3', 'g')), { pieceWeightGrams: 54.3, pieceVolumeMl: null });
  assert.deepEqual(plain(draft.parsePieceSize(' ', 'l')), { pieceWeightGrams: null, pieceVolumeMl: null });
  for (const [text, unit] of [['0', 'ml'], ['abc', 'l'], ['1,2345', 'g'], ['0,0000001', 'kg'], ['100000000', 'kg']]) {
    assert.equal(draft.parsePieceSize(text, unit), undefined);
  }
  assert.deepEqual(plain(draft.pieceSizeField({ pieceVolumeMl: 1500 })), { text: '1,5', unit: 'l' });
  assert.deepEqual(plain(draft.pieceSizeField({ pieceVolumeMl: 500 })), { text: '500', unit: 'ml' });
  assert.deepEqual(plain(draft.pieceSizeField({ pieceWeightGrams: 650, pieceVolumeMl: 500 })), { text: '650', unit: 'g' });
  assert.deepEqual(plain(draft.pieceSizeField(null)), { text: '', unit: 'g' });
});

test('gross of a piece typed in grams or millilitres is kept in pieces', () => {
  assert.equal(draft.piecesFromGrams(200, 400), 0.5);
  assert.equal(draft.piecesFromGrams(50, 500), 0.1);
  assert.equal(draft.piecesFromGrams(133, 400), 0.333);
  assert.equal(draft.pieceGrossGrams(0.333, 400), 133.2);
  assert.equal(draft.pieceGrossGrams(0.1, 500), 50);
  assert.equal(draft.piecesFromGrams(200, null), null);
  assert.equal(draft.pieceGrossGrams(null, 400), null);
});

test('pieces with a volume add their millilitres to a liquid preparation', () => {
  const water = { unitType: 'volume', unitFactor: 1, netAmount: 200 };
  const bottle = { unitType: 'count', unitFactor: 1, netAmount: 0.1, pieceVolumeMl: 500 };
  assert.equal(draft.preparationYieldBase('volume', [water, bottle]), 250);
  assert.equal(draft.preparationYieldBase('volume', [water, { ...bottle, pieceVolumeMl: null }]), null);
  assert.equal(draft.preparationYieldBase('mass', [{ unitType: 'mass', unitFactor: 1, netAmount: 100 }, bottle]), null);
});

test('recipe list costs: VAT-free or accounting cost, partial mark only when asked, profit metric', () => {
  const money = (value) => String(value);
  const rows = [
    { foodCost: null, partialFoodCost: 40, foodCostExcludingVat: null, missingCosts: ['Сыр'], price: 200, profit: null, markupPercent: null },
  ];
  assert.deepEqual(plain(draft.recipeCost(rows, money)), { label: '40', partial: ['Сыр'] });
  assert.deepEqual(plain(draft.recipeCost(rows, money, draft.accountingCost, false)), { label: '40', partial: null });
  assert.deepEqual(plain(draft.recipeCost(rows, money, draft.costExcludingVat)), { label: '—', partial: null });
  const variants = [
    { foodCost: 50, foodCostExcludingVat: 45, missingCosts: [], price: 150, profit: 100, markupPercent: 200 },
    { foodCost: 70, foodCostExcludingVat: 63, missingCosts: [], price: 210, profit: 140, markupPercent: 200 },
  ];
  assert.equal(draft.recipeCost(variants, money, draft.costExcludingVat).label, '45 – 63');
  assert.equal(draft.recipeMetric(variants, 'profit', money), '100 – 140');
  assert.equal(draft.recipeMetric([variants[0], { ...variants[1], profit: null }], 'profit', money), 'По вариантам');
  assert.equal(draft.lowestValue(variants, (row) => row.profit), 100);
  assert.equal(draft.lowestValue([], (row) => row.profit), null);
});

test('recipe list sorting keeps empty values last and falls back to the name', () => {
  const rows = [['Борщ', 120], ['Акрошка', null], ['Салат', 80], ['Вареники', 80]];
  const sorted = (direction) => [...rows].sort(([a, x], [b, y]) => draft.compareRecipeValues(x, y, direction, a, b)).map(([name]) => name);
  assert.deepEqual(sorted(1), ['Вареники', 'Салат', 'Борщ', 'Акрошка']);
  assert.deepEqual(sorted(-1), ['Борщ', 'Вареники', 'Салат', 'Акрошка']);
  assert.ok(draft.compareRecipeValues('Бар', 'Кухня', 1, 'x', 'y') < 0);
});

test('costs are requested 30 dishes at a time', () => {
  const ids = Array.from({ length: 65 }, (_, index) => 'd' + index);
  const chunks = draft.costChunks(ids);
  assert.equal(chunks.length, 3);
  assert.equal(chunks[0].split(',').length, 30);
  assert.equal(chunks[2], 'd60,d61,d62,d63,d64');
  assert.deepEqual(plain(draft.costChunks([])), []);
});

test('markup edits reprice from the cost with the sales tax kept, like the PWA list', () => {
  assert.equal(draft.markupValue('250'), 250);
  assert.equal(draft.markupValue('120,5 %'), 120.5);
  assert.equal(draft.markupValue('-100'), null);
  assert.equal(draft.markupValue('abc'), null);
  // cost 100, profit 200 → net price 300; a price of 330 carries 10% sales tax.
  const pricing = draft.markupPricing({ foodCost: 100, profit: 200, price: 330, markupPercent: 200, missingCosts: [] });
  assert.equal(pricing.markupPercent, 200);
  assert.equal(pricing.price(250), 385);
  assert.equal(draft.markupPricing({ foodCost: 0, profit: 200, price: 330, markupPercent: 200, missingCosts: [] }), null);
  assert.equal(draft.markupPricing({ foodCost: 100, profit: null, price: 330, markupPercent: 200, missingCosts: [] }), null);
  assert.equal(draft.markupPricing(null), null);
});

test('order source prices: only changed rules and prices are sent, an emptied price is 0', () => {
  const initial = draft.ruleDrafts([{ sourceId: 'glovo', visible: true, price: '150.00' }]);
  assert.deepEqual(plain(initial), { glovo: { visible: true, price: '150.00' } });
  assert.deepEqual(plain(draft.changedSourceRules({ glovo: { visible: true, price: '150' } }, initial)), []);
  assert.deepEqual(plain(draft.changedSourceRules({ glovo: { visible: false, price: '150' }, yandex: { visible: true, price: null } }, initial)),
    [{ sourceId: 'glovo', visible: false, price: 150 }]);
  assert.deepEqual(plain(draft.changedSourcePrices({ glovo: '' }, {})), [{ sourceId: 'glovo', price: 0 }]);
  assert.deepEqual(plain(draft.changedSourcePrices({ glovo: null }, draft.priceDrafts([{ sourceId: 'glovo', price: 90 }]))), [{ sourceId: 'glovo', price: null }]);
  assert.equal(draft.validSourcePrice('12,345'), false);
  assert.equal(draft.validSourcePrice(''), true);
  assert.equal(draft.validSourcePrice(null), true);
});

test('cooking time accepts whole minutes up to 32 767 and seconds up to 59', () => {
  assert.equal(draft.cookingTimeError('', ''), '');
  assert.equal(draft.cookingTimeError('15', '30'), '');
  assert.equal(draft.cookingTimeError('1,5', ''), 'Введите целое количество минут от 0 до 32 767.');
  assert.equal(draft.cookingTimeError('32768', ''), 'Введите целое количество минут от 0 до 32 767.');
  assert.equal(draft.cookingTimeError('5', '60'), 'Введите целое количество секунд от 0 до 59.');
});

test('ingredient losses name only the methods that lose weight, and only for goods sold by weight', () => {
  assert.equal(draft.ingredientLossText({ unitType: 'mass', processingLosses: { cleaning: 12, boiling: 0, frying: 30.5 } }), 'Очистка 12%, Жарка 30.5%');
  assert.equal(draft.ingredientLossText({ unitType: 'mass', processingLosses: null }), '');
  assert.equal(draft.ingredientLossText({ unitType: 'count', processingLosses: { cleaning: 12 } }), '');
});

test('the side menu lists only the categories in use, with the ones above them and each parent opening its whole branch', () => {
  const menu = [
    { id: 'menu-root:1', name: 'Главный экран' },
    { id: 'hot', name: 'Горячее', parentId: 'menu-root:1' }, { id: 'coffee', name: 'Кофе', parentId: 'drinks' },
    { id: 'drinks', name: 'Напитки' }, { id: 'tea', name: 'Чай', parentId: 'drinks' }, { id: 'iced', name: 'Со льдом', parentId: 'coffee' },
    { id: 'empty', name: 'Пустая' }, { id: 'lost', name: 'Без родителя', parentId: 'deleted' },
  ];
  const rows = (used) => plain(draft.menuCategoryTree(menu, used).map(({ id, depth, scope }) => [id, depth, scope.join('+')]));
  assert.deepEqual(rows(['iced', 'hot', 'iced', 'lost']), [
    ['hot', 0, 'hot'], ['drinks', 0, 'drinks+coffee+iced'], ['coffee', 1, 'coffee+iced'], ['iced', 2, 'iced'], ['lost', 0, 'lost'],
  ]);
  assert.deepEqual(rows(['menu-root:1', 'tea']), [['menu-root:1', 0, 'menu-root:1'], ['drinks', 0, 'drinks+tea'], ['tea', 1, 'tea']]);
  assert.deepEqual(rows([]), []);
  assert.deepEqual(rows(['unknown']), []);
});

test('the marked category is the one the list is filtered by, wherever the filter was chosen', () => {
  const rows = draft.menuCategoryTree([{ id: 'drinks', name: 'Напитки' }, { id: 'tea', name: 'Чай', parentId: 'drinks' }], ['drinks', 'tea']);
  assert.equal(draft.menuCategoryOf(rows, ['tea', 'drinks']), 'drinks');
  assert.equal(draft.menuCategoryOf(rows, ['tea']), 'tea');
  assert.equal(draft.menuCategoryOf(rows, ['drinks']), undefined);
  assert.equal(draft.menuCategoryOf(rows, []), undefined);
});
