const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { test } = require('node:test');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const ts = require('typescript');

function loadComponent(name, stubs = {}) {
  const file = resolve(__dirname, '../src/features/admin/pages/warehouse', name + '.tsx');
  const code = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const moduleExports = {};
  new Function('exports', 'require', code)(moduleExports, (path) => stubs[path] ?? require(path));
  return moduleExports;
}

const partialCost = loadComponent('PartialCost');

function render(portions, preview, showCosts = true) {
  const stubs = {
    './PartialCost': partialCost,
    '@/lib/format': { money: (value) => value + ' сом' },
    '@/lib/api': { apiError: String },
    './recipe-preview-api': { useRecipePreview: (input) => ({ data: input ? preview : undefined }) },
    './recipe-draft-values': { recipeQuantity: (amount, unit) => amount + ' ' + unit },
    './units': { unitLabel: (unit) => unit === 'pcs' ? 'шт' : 'г' },
  };
  const { RecipeBatchPanel } = loadComponent('RecipeBatchPreview', stubs);
  return renderToStaticMarkup(React.createElement(RecipeBatchPanel, {
    input: { inputPortions: portions }, preview, pending: false, showCosts,
  }));
}

const egg = { ingredientId: 'egg', name: 'Яйцо', amount: 0.5, amountUnit: 'pcs', stockWriteoffAmount: 1 };
const preview = { items: [egg], output: { amount: 30, unit: 'g' }, compositionFoodCost: 14,
  batch: { items: [{ ingredientId: 'egg', stockWriteoffAmount: 1 }], compositionCost: 14 } };

test('partial cost identifies missing prices and keeps both percentage labels', () => {
  const { RecipeCostSummary } = loadComponent('RecipeCostSummary', {
    './PartialCost': partialCost,
    './api': {},
    '@/features/settings/api': { useVatEnabled: () => true },
    './units': {},
    '@/lib/api': { apiError: String },
    '@/lib/format': { money: (value) => value + ' сом', taxRateLabel: (value) => value + '%' },
  });
  for (const value of [0, 20]) {
    const data = { foodCost: null, partialFoodCost: value, missingCosts: ['Соль'], markupPercent: null, foodCostPercent: null };
    const html = renderToStaticMarkup(React.createElement(RecipeCostSummary, { preview: { data }, showCosts: true }));
    assert.ok(html.includes(value + ' сом'));
    assert.match(html, /<p[^>]*role="status"[^>]*>[^<]*Без учёта: Соль/i);
    const masked = renderToStaticMarkup(React.createElement(RecipeCostSummary, { preview: { data }, showCosts: false }));
    assert.doesNotMatch(masked, /Соль/);
    assert.match(html, /data-tooltip="Без учёта: Соль"/);
    assert.doesNotMatch(html, /Фудкост/);
    assert.match(html, /Наценка<\/dt><dd[^>]*>—/);
  }
});

test('recipe cost keeps accounting and confirmed cost excluding VAT separate', () => {
  let vat = true;
  const { RecipeCostSummary } = loadComponent('RecipeCostSummary', {
    './PartialCost': partialCost,
    './api': {},
    '@/features/settings/api': { useVatEnabled: () => vat },
    './units': {},
    '@/lib/api': { apiError: String },
    '@/lib/format': { money: (value) => value + ' сом', taxRateLabel: (value) => value + '%' },
  });
  const summary = (foodCost, foodCostExcludingVat) => renderToStaticMarkup(React.createElement(RecipeCostSummary, {
    preview: { data: { accountingConfigured: true, foodCost, foodCostExcludingVat } }, showCosts: true,
  }));
  const unknownVat = summary(30, null);
  assert.match(unknownVat, /Учётная себестоимость<\/dt><dd[^>]*>30 сом/);
  assert.match(unknownVat, /Себестоимость без НДС<\/dt><dd[^>]*>—/);
  assert.match(summary(30, 25), /Себестоимость без НДС<\/dt><dd[^>]*>25 сом/);
  assert.match(summary(null, 0), /Себестоимость без НДС<\/dt><dd[^>]*>0 сом/);
  vat = false;
  const withoutVat = summary(30, 25);
  assert.match(withoutVat, /Себестоимость<\/dt><dd[^>]*>30 сом/);
  assert.doesNotMatch(withoutVat, /25 сом|без НДС/);
});

test('one portion shows the gross, whole piece written off, and net yield', () => {
  const html = render(1, preview);
  assert.match(html, /0.5 шт/);
  assert.match(html, /Спишется 1 шт/);
  assert.match(html, /30 г/);
  assert.match(html, /14 сом/);
});

test('two portions use the server batch total and split its cost per portion', () => {
  const html = render(2, preview);
  assert.match(html, /1 шт/);
  assert.doesNotMatch(html, /Спишется/);
  assert.match(html, /60 г/);
  assert.match(html, /14 сом/);
  assert.match(html, /7 сом/);
  assert.doesNotMatch(html, /28 сом/);
  assert.doesNotMatch(render(2, preview, false), /сом/);
  assert.doesNotMatch(render(2, { ...preview, batch: { ...preview.batch, compositionCost: null } }), /сом/);
});
