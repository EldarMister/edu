const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');

const source = readFileSync(resolve(__dirname, '../src/features/admin/pages/food-cost-model.ts'), 'utf8');
const code = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
});
const model = {};
new Function('exports', code.outputText)(model);
const { aggregateFoodCostMetrics, foodCostInsights, percentChange, projectFoodCostBasket, projectFoodCostPrice } = model;

test('cost cards label partial periods and omit comparisons while revenue remains comparable', () => {
  const React = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const pageSource = readFileSync(resolve(__dirname, '../src/features/admin/pages/MenuFoodCostPage.tsx'), 'utf8');
  const page = {};
  const imports = {
    'react/jsx-runtime': require('react/jsx-runtime'), './food-cost-model': model,
    './finance/finance-format': { financeMoney: String },
    './FoodCostReportTables': { formatFoodCost: String, formatPercent: (value) => value + '%' },
  };
  const compiled = ts.transpileModule(pageSource, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } });
  new Function('exports', 'require', compiled.outputText)(page, (id) => imports[id] ?? {});
  const current = metrics(4, 200, 200, 50, 5);
  const previous = metrics(2, 100, 100, 25, 2);
  function summary(currentCost, previousCost) {
    const days = [1, 2, 3].map((n) => ({ ...current, date: '2026-12-0' + n, costIncomplete: n === 2 }));
    return renderToStaticMarkup(React.createElement(page.FoodCostSummary, {
      report: { current: { totals: currentCost, days }, previous: { totals: previousCost } },
    }));
  }
  assert.doesNotMatch(summary(current, previous), /Сравнение недоступно|без подтверждённой себестоимости/);
  for (const [first, second, period] of [
    [{ ...current, costIncomplete: true }, previous, 'В текущем периоде'],
    [current, { ...previous, costIncomplete: true }, 'В предыдущем периоде'],
    [{ ...current, cost: null }, { ...previous, costIncomplete: true }, 'В обоих периодах'],
  ]) {
    const html = summary(first, second);
    const [revenue, cost, margin, percent] = html.match(/<article\b[\s\S]*?<\/article>/g);
    assert.match(html, new RegExp(period));
    assert.match(revenue, /100% к предыдущему периоду/);
    assert.doesNotMatch(revenue, /Неполная оценка|Сравнение недоступно/);
    for (const card of [cost, margin, percent]) {
      assert.match(card, /Сравнение недоступно/);
      assert.doesNotMatch(card, /к предыдущему периоду/);
      assert.match(card, /2 дек\. · [\d.]+ · Неполная оценка/);
    }
    if (first.costIncomplete) assert.match(cost, /food-cost-metric-value">50<\/div><span[^>]*>Неполная оценка/);
    if (!model.hasIncompleteCost(first)) assert.doesNotMatch(cost, /<span[^>]*>Неполная оценка/);
  }
});

function metrics(quantity, gross, revenue, cost, tax) {
  return {
    quantity, gross, revenue, cost, tax, margin: cost == null || tax == null ? null : revenue - cost - tax,
    foodCostPercent: model.foodCostPercent(cost, revenue),
  };
}

function fixture() {
  const latte = {
    id: 'coffee-latte', dishId: 'latte', variantId: null, name: 'Латте', categoryId: 'coffee', category: 'Кофе',
    catalogKind: 'recipe', isSet: false, price: 100, priceBasis: 250, priceUnit: 'ml', active: true,
    current: metrics(4.5, 450, 360, 180, 36), previous: metrics(6, 600, 540, 180, 54),
    ingredients: [{ id: 'milk', name: 'Молоко', unit: 'л', currentCost: 90, previousCost: 90 }],
  };
  const espresso = {
    ...latte, id: 'coffee-espresso', dishId: 'espresso', name: 'Эспрессо', price: 100, priceBasis: 1, priceUnit: 'pcs',
    current: metrics(10, 1000, 1000, 200, 100), previous: metrics(10, 1000, 1000, 200, 100), ingredients: [],
  };
  const pie = {
    ...espresso, id: 'pie-small', dishId: 'pie', variantId: 'small', name: 'Пирог · Малый', categoryId: 'pastry', category: 'Выпечка',
    current: metrics(10, 1000, 1000, 800, 0), previous: metrics(10, 1000, 1000, 700, 0),
  };
  const positions = [latte, espresso, pie];
  const report = {
    asOf: '2026-11-24T12:00:00Z',
    current: { from: '2026-11-11', to: '2026-11-20', days: [], totals: aggregateFoodCostMetrics(positions.map(({ current }) => current)) },
    previous: { from: '2026-11-01', to: '2026-11-10', days: [], totals: aggregateFoodCostMetrics(positions.map(({ previous }) => previous)) },
    positions,
    ingredients: [{
      id: 'milk', name: 'Молоко', unit: 'л', prices: [],
      current: { quantity: 2, cost: 90, purchasePrice: 60 }, previous: { quantity: 3, cost: 90, purchasePrice: 40 },
    }],
  };
  return { report, latte, espresso, pie };
}

test('uses weighted price units and adjusts for retained discounts and taxes in the 30-day projection', () => {
  const { report, latte } = fixture();
  const result = projectFoodCostPrice(report, latte.id, 120);
  assert.equal(result.position.revenue, 432);
  assert.equal(result.position.cost, 180);
  assert.equal(result.position.tax, 43.2);
  assert.equal(result.position.margin, 208.8);
  assert.equal(result.position.foodCostPercent, 100 * 180 / 432);
  assert.ok(Math.abs(result.position.monthlyMargin - 626.4) < 0.000001);
  assert.ok(Math.abs(result.position.monthlyMarginChange - 194.4) < 0.000001);
  assert.equal(result.category.foodCostPercent, 100 * 380 / 1432);
  assert.equal(result.business.foodCostPercent, 100 * 1180 / 2432);
});

test('combines price changes across positions and categories exactly once', () => {
  const { report, latte, pie } = fixture();
  const result = projectFoodCostBasket(report, { [latte.id]: 120, [pie.id]: 90 });
  assert.deepEqual(Object.keys(result.positions), [latte.id, pie.id]);
  assert.equal(result.categories.coffee.revenue, 1432);
  assert.equal(result.categories.pastry.revenue, 900);
  assert.equal(result.business.revenue, 2332);
  assert.equal(result.business.foodCostPercent, 100 * 1180 / 2332);
  assert.ok(Math.abs(result.business.monthlyMarginChange - 3 * (72 - 7.2 - 100)) < 0.000001);
});

test('reprices the observed quantity from the new menu price when historical receipts show a different sticker price', () => {
  const { report, latte } = fixture();
  latte.price = 80;
  const free = projectFoodCostPrice(report, latte.id, 0);
  assert.equal(free.position.revenue, 0);
  assert.equal(free.position.tax, 0);
  assert.equal(free.position.foodCostPercent, null);
  assert.equal(free.position.margin, -180);
  assert.equal(projectFoodCostPrice(report, latte.id, 110).position.revenue, 396);
  assert.equal(foodCostInsights(report, 40).recommendations.find(({ positionId }) => positionId === latte.id).newPrice, 125);
});

test('a discounted 195.55 portion rounds like the terminal for two separate lines, a double portion, and a set', () => {
  const { report, latte } = fixture();
  const term = { sourcePrice: null, unitFactor: 1, extras: 15.55, quantity: 1, refunded: 0, revenueWeight: 2, taxWeight: 0 };
  latte.current = metrics(2, 391.1, 352, 100, 0);
  latte.priceProjection = { discountType: 'percent', discountValue: 10, terms: [term] };
  const forecast = () => projectFoodCostPrice(report, latte.id, 180).position.revenue;
  assert.equal(forecast(), 352);
  Object.assign(term, { quantity: 2, revenueWeight: 1 });
  assert.equal(forecast(), 351.99);
  latte.isSet = true;
  assert.equal(forecast(), 352);
});

test('a base price plan reprices only inherited sales, including distinct variants, discounts and explicit zero prices', () => {
  const { report, latte, espresso } = fixture();
  const term = (sourcePrice) => ({ sourcePrice, unitFactor: 1, extras: 0, quantity: 1, refunded: 0, revenueWeight: 1, taxWeight: .1 });
  latte.current = metrics(2, 250, 250, 100, 25);
  latte.price = 100;
  latte.priceProjection = { discountType: 'none', discountValue: 0, terms: [term(null), term(150)] };
  const project = (price) => projectFoodCostPrice(report, latte.id, price).position;
  assert.equal(project(120).revenue, 270);
  assert.equal(project(120).tax, 27);
  assert.equal(projectFoodCostBasket(report, { [latte.id]: 120 }).positions[latte.id].revenue, 270);
  assert.equal(foodCostInsights(report, 35).recommendations.find((r) => r.positionId === latte.id).newPrice, 136);

  latte.priceProjection.discountType = 'percent';
  latte.priceProjection.discountValue = 10;
  assert.equal(project(120).revenue, 243);
  latte.priceProjection.discountType = 'fixed';
  latte.priceProjection.discountValue = 10;
  assert.equal(project(120).revenue, 250);
  assert.equal(project(0).revenue, 140);
  latte.priceProjection.terms[1].sourcePrice = 0;
  assert.equal(project(120).revenue, 110);
  latte.priceProjection.terms[1].sourcePrice = null;
  assert.equal(project(120).revenue, 220);
  latte.priceProjection.terms = [term(150), term(150)];
  assert.equal(project(150).monthlyMarginChange, 0);
  assert.equal(foodCostInsights(report, 35).recommendations.find((r) => r.positionId === latte.id), undefined);

  latte.priceProjection = null;
  assert.equal(projectFoodCostPrice(report, latte.id, 120), null);
  const incomplete = projectFoodCostBasket(report, { [latte.id]: 120, [espresso.id]: 80 });
  assert.ok(incomplete.positions[espresso.id]);
  assert.equal(incomplete.categories[latte.categoryId], undefined);
  assert.equal(incomplete.business, null);
  assert.equal(foodCostInsights(report, 35).recommendations.find((r) => r.positionId === latte.id), undefined);
});

test('keeps missing costs unknown and suppresses a ratio for zero revenue', () => {
  const { report, latte, espresso } = fixture();
  latte.current.cost = null;
  latte.current.margin = null;
  latte.current.foodCostPercent = null;
  report.current.totals.cost = null;
  report.current.totals.margin = null;
  const result = projectFoodCostPrice(report, latte.id, 50);
  assert.equal(result.position.revenue, 180);
  assert.equal(result.position.cost, null);
  assert.equal(result.position.foodCostPercent, null);
  assert.equal(result.position.monthlyMarginChange, null);
  assert.equal(result.category.foodCostPercent, null);
  assert.equal(result.business.foodCostPercent, null);
  Object.assign(report.current.totals, { cost: 380, margin: 240, costIncomplete: true });
  const partial = projectFoodCostPrice(report, espresso.id, 120);
  assert.equal(partial.business.foodCostPercent, null);
  assert.equal(partial.business.monthlyMarginChange, null);
  assert.ok(partial.position.foodCostPercent > 0);
  assert.equal(projectFoodCostPrice(report, espresso.id, 0).position.foodCostPercent, null);
  assert.equal(projectFoodCostPrice(report, espresso.id, -5), null);
  assert.equal(foodCostInsights(report).drivers.some(({ kind }) => kind === 'composition'), false);
  assert.equal(percentChange(100, 0), null);
  assert.equal(percentChange(5, -10), 150);
});

test('produces data-backed drivers and applies the given target with explicit scenarios', () => {
  const { report, latte, pie, espresso } = fixture();
  const { drivers, recommendations } = foodCostInsights(report, 40);
  assert.deepEqual(drivers.map(({ kind }) => kind), ['ingredients', 'mix', 'composition']);
  assert.match(drivers[0].text, /Молоко — 40 с → 60 с за л/);
  assert.match(drivers[2].text, /с 15 с до 20 с/);
  const price = recommendations.find(({ positionId }) => positionId === latte.id);
  assert.equal(price.newPrice, 125);
  assert.equal(projectFoodCostPrice(report, latte.id, price.newPrice).position.foodCostPercent, 40);
  assert.equal(recommendations.find(({ positionId }) => positionId === pie.id).newPrice, 200);
  assert.equal(recommendations.find(({ kind }) => kind === 'purchase').monthlyMarginChange, 120);
  assert.equal(recommendations.find(({ kind }) => kind === 'promotion').positionId, espresso.id);
  assert.match(recommendations.find(({ kind }) => kind === 'promotion').text, /20%/);
});

test('avoids ingredient price and recipe comparisons when prior evidence is absent', () => {
  const { report } = fixture();
  const zero = metrics(0, 0, 0, 0, 0);
  for (const row of report.positions) row.previous = zero;
  report.previous.totals = zero;
  report.ingredients[0].previous.purchasePrice = null;
  const { drivers, recommendations } = foodCostInsights(report);
  assert.deepEqual(drivers.map(({ kind }) => kind), ['mix']);
  assert.doesNotMatch(drivers[0].text, /прошлом периоде/);
  assert.equal(recommendations.some(({ kind }) => kind === 'purchase'), false);
});
