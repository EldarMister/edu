require('ts-node/register/transpile-only');
const test = require('node:test');
const assert = require('node:assert/strict');
const { Prisma } = require('@prisma/client');
const { WarehouseReportsService } = require('../src/warehouse/reports.service.ts');

const d = (value) => new Prisma.Decimal(value);
const movement = (type, change, extra = {}) => ({
  type, sourceType: 'order', sourceId: 'check', orderItemId: 'unknown', saleLineId: null,
  ingredientId: 'ingredient', saleCycle: 0, warehouseKey: 'bar', change: d(change),
  costAtMoment: d(17), costKnown: false, recipeSnapshot: {}, ...extra,
});
const known = movement('sale', -1, { orderItemId: 'known', ingredientId: 'known-product', costAtMoment: d(5), costKnown: true });
async function summarize(movements, check = {}) {
  const report = new WarehouseReportsService({
    order: { findMany: async () => [{ id: 'check', paymentStatus: 'paid', finalAmount: d(100), serviceChargeAmount: d(0), deliveryFee: d(0),
      payments: [{ status: 'paid', amount: d(100) }], items: [{ id: 'known' }], ...check }] },
    stockMovement: { findMany: async () => [known, ...movements] },
  });
  return report.salesPerformance({ view: 'sales' });
}

test('the retained delivery fee after an item refund does not turn into merchandise revenue', async () => {
  for (const [refundedAmount, expectedMerchandiseRevenue] of [[50, 50], [100, 0]]) {
    const result = await summarize([], {
      finalAmount: d(110), deliveryFee: d(10),
      payments: [{ status: 'paid', amount: d(110), refundedAmount: d(refundedAmount) }],
    });
    assert.equal(result.netRevenue, expectedMerchandiseRevenue);
  }
});

test('gross margin reconciles with the displayed totals when exact cost ends in half a cent', async () => {
  const result = await summarize([
    movement('sale', -1, { orderItemId: 'known', costAtMoment: d('90.745'), costKnown: true }),
  ], {
    finalAmount: d(425), payments: [{ status: 'paid', amount: d(425) }],
  });
  assert.equal(result.netRevenue, 425);
  assert.equal(result.actualCost, 95.75);
  assert.equal(result.grossMargin, 329.25);
  assert.equal(result.marginPercent, 77.47);
  assert.equal(result.foodCostPercent, 22.53);
});

test('sales percentages use the exact valuation before cent rounding', async () => {
  const result = await summarize([
    movement('sale', -1, { orderItemId: 'known', costAtMoment: d('0.005'), costKnown: true }),
  ], {
    finalAmount: d(20), payments: [{ status: 'paid', amount: d(20) }],
  });
  assert.equal(result.grossMargin, 14.99);
  assert.equal(result.marginPercent, 74.98);
  assert.equal(result.foodCostPercent, 25.03);
});

test('fully returned unknown stock does not hide the known cost of the retained paid line', async () => {
  const result = await summarize([movement('sale', -2), movement('return', 2, { orderItemId: 'cancelled-part', saleLineId: 'unknown' })]);
  assert.equal(result.unknownPriceLines, 0);
  assert.equal(result.actualCost, 5);
  assert.equal(result.grossMargin, 95);
  assert.equal(result.complete, true);
});

test('a partial return leaves the surviving unknown consumption incomplete', async () => {
  const result = await summarize([movement('sale', -2), movement('return', 1, { orderItemId: 'cancelled-part', saleLineId: 'unknown' })]);
  assert.equal(result.unknownPriceLines, 1);
  assert.equal(result.actualCost, null);
  assert.equal(result.complete, false);
});

test('physical return plus prepared loss removes the entire unknown portion from sales, without another stock return', async () => {
  const result = await summarize([movement('sale', -2),
    movement('return', 1, { orderItemId: 'unstarted-part', saleLineId: 'unknown' }),
    movement('writeoff', 0, { orderItemId: 'cooked-part', saleLineId: 'unknown', recipeSnapshot: { kind: 'prepared_loss', lossQuantity: '1' } }),
  ]);
  assert.equal(result.unknownPriceLines, 0);
  assert.equal(result.actualCost, 5);
  assert.equal(result.complete, true);
});

test('partial prepared loss leaves the remaining unknown sale incomplete', async () => {
  const result = await summarize([movement('sale', -2),
    movement('writeoff', 0, { orderItemId: 'cooked-part', saleLineId: 'unknown', recipeSnapshot: { kind: 'prepared_loss', lossQuantity: '1' } }),
  ]);
  assert.equal(result.unknownPriceLines, 1);
  assert.equal(result.actualCost, null);
});

test('a returned later cycle cannot clear unknown consumption from an earlier cycle', async () => {
  const result = await summarize([movement('sale', -2),
    movement('sale', -2, { saleCycle: 1, costKnown: true }),
    movement('return', 2, { saleCycle: 1, orderItemId: 'cancelled-later', saleLineId: 'unknown', costKnown: true }),
  ]);
  assert.equal(result.unknownPriceLines, 1);
  assert.equal(result.complete, false);
});

test('a return in another warehouse does not clear an unknown stock route', async () => {
  const result = await summarize([movement('sale', -2),
    movement('sale', -2, { warehouseKey: 'main', costKnown: true }),
    movement('return', 2, { warehouseKey: 'main', orderItemId: 'cancelled-main', saleLineId: 'unknown', costKnown: true }),
  ]);
  assert.equal(result.unknownPriceLines, 1);
  assert.equal(result.complete, false);
});

test('a recipe with an unpriced ingredient keeps its cost unknown but reports the priced part, as Poster shows it', () => {
  const { recipeMetrics } = require('../src/warehouse/recipe-calculation.ts');
  // Poster: potato 200 g at 50,39/kg + pepper never supplied → 10,08.
  const partial = recipeMetrics(d(120), { cost: d('10.078'), packaging: d(0), missing: new Set(['Перец чёрный молотый']), inactive: new Set() }, true);
  assert.deepEqual([partial.foodCost, partial.partialFoodCost, partial.costKnown, partial.markupPercent], [null, 10.08, false, null]);
  assert.deepEqual(partial.missingCosts, ['Перец чёрный молотый']);
  const complete = recipeMetrics(d(120), { cost: d('10.078'), packaging: d(0), missing: new Set(), inactive: new Set() }, true);
  assert.deepEqual([complete.foodCost, complete.partialFoodCost], [10.08, null]);
  const unconfigured = recipeMetrics(d(120), { cost: d(0), packaging: d(0), missing: new Set(), inactive: new Set() }, false);
  assert.equal(unconfigured.partialFoodCost, null);
});
