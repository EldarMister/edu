require('ts-node/register/transpile-only');
const test = require('node:test');
const assert = require('node:assert/strict');
const { AI_WORK_KINDS, DEFAULT_TARIFF, estimateCostUsd, limitWindow, modelPrice, normalizeModelPrices, planBudgetUsd, proPriceSom, somPerUsd, spendCapUsd, tariffFromRow, tariffPriceSom, usageCostUsd, usedPercent } = require('../src/edu-ai/ai-pricing.ts');

test('plans: Pro has a bigger limit and is priced by the same formula; a manual Pro price is used only without the automatic price', () => {
  assert.deepEqual([planBudgetUsd(DEFAULT_TARIFF, 'basic'), planBudgetUsd(DEFAULT_TARIFF, 'pro')], [3, 9]);
  assert.equal(proPriceSom(DEFAULT_TARIFF), 1970);
  assert.equal(proPriceSom({ ...DEFAULT_TARIFF, proPriceMonthly: 1500 }), 1970);
  assert.equal(proPriceSom({ ...DEFAULT_TARIFF, autoPrice: false, proPriceMonthly: 1500 }), 1500);
});
const { fallbackPlan, mergeFallbackPage } = require('../src/edu-ai/ai-invoice-routing.ts');
const { resolvePeriod } = require('../src/edu-ai/ai-reports.service.ts');
const { nameScore } = require('../src/edu-ai/ai-text.ts');
const { toolsFor } = require('../src/edu-ai/ai-tools.ts');
const { aiCan, aiCapabilities } = require('../src/edu-ai/ai-access.ts');
const { readEduAiConfig } = require('../src/edu-ai/edu-ai.config.ts');
const { resolvePermissions } = require('../src/common/permissions.ts');

const line = (name, quantity, price, total, page = 1, extra = {}) => ({ name, unit: 'кг', quantity, price, total, page, confidence: 0.8, ...extra });
const preview = (over) => ({ lines: [], supplier: '', invoiceDate: '', number: '', currency: '', total: null, lineCount: null, discount: null,
  warnings: [], issues: [], method: 'ocr', pageCount: 1, emptyPages: [], ...over });
const critical = (code, lineIndex) => ({ code, severity: 'critical', message: code, ...(lineIndex === undefined ? {} : { line: lineIndex }) });

test('the price covers the model cost and leaves the margin; the spend cap makes a loss impossible', () => {
  const price = tariffPriceSom(DEFAULT_TARIFF);
  assert.equal(price, 660, '$3 × 87.5 сом ÷ (1 − 60%) = 656.25 → 660');
  const cap = spendCapUsd(price, DEFAULT_TARIFF);
  assert.ok(Math.abs(cap - 660 * 0.4 / 87.5) < 1e-4);
  // Even a cafe that spends the whole cap leaves the platform its share of the price.
  assert.ok(price - cap * DEFAULT_TARIFF.usdRate >= price * 0.6 - 0.01);
  assert.ok(cap >= DEFAULT_TARIFF.budgetUsd, 'the cafe gets the whole planned limit');
  assert.equal(spendCapUsd(0, DEFAULT_TARIFF), 3, 'a free cafe has the Basic limit');

  // A dollar really costs more than the official rate: the bank conversion and the tax go into the price, not out of the margin.
  assert.equal(somPerUsd({ usdRate: 87.5, feePercent: 4 }), 91);
  assert.equal(tariffPriceSom({ ...DEFAULT_TARIFF, feePercent: 4 }), 690, '$3 × 91 ÷ 0.4 = 682.5 → 690');

  // The limit, the rate or the margin moves: the price follows, and the platform never keeps less than its share.
  for (const budgetUsd of [0.5, 3, 7.77]) for (const usdRate of [70, 87.4493, 120]) for (const feePercent of [0, 2.5, 15]) for (const marginPercent of [0, 30, 60, 85]) {
    const tariff = { ...DEFAULT_TARIFF, budgetUsd, usdRate, feePercent, marginPercent };
    const next = tariffPriceSom(tariff), limit = spendCapUsd(next, tariff);
    assert.ok(next % 10 === 0 && limit >= budgetUsd - 1e-4, 'the price is enough for the limit');
    assert.ok(limit * somPerUsd(tariff) <= next * (1 - marginPercent / 100) + 1e-6, 'the whole limit spent still leaves the margin');
  }
});

test('the limit is a percentage of the money spent; 100 % means it is really over', () => {
  assert.deepEqual([[0, 3], [0.0273, 3], [0.69, 3], [2.9999, 3], [3, 3], [3.2, 3], [0, 0]].map(([spent, cap]) => usedPercent(spent, cap)), [0, 0.9, 23, 99.9, 100, 100, 100]);
});

test('the saved tariff is read with the voice price; before there is data the cost of an answer is estimated from the current model prices', () => {
  const row = { modelPrices: { 'gpt-6.1-terra': { input: 2, cachedInput: 0.1, output: 10 }, $speech: 0.006, $sync: { auto: true } }, usdRate: '88.1', feePercent: '3.5', marginPercent: 50,
    budgetUsd: '4', proBudgetUsd: '12', trialBudgetUsd: '0.5', autoPrice: true, proPriceMonthly: null };
  const tariff = tariffFromRow(row);
  assert.deepEqual([tariff.speechMinuteUsd, tariff.feePercent, tariff.budgetUsd, tariff.proBudgetUsd, tariff.trialBudgetUsd], [0.006, 3.5, 4, 12, 0.5]);
  assert.deepEqual(Object.keys(tariff.modelPrices).sort(), ['gpt-6.1-terra', 'gpt-6.2-sol'], 'service keys are not models');
  assert.equal(tariffFromRow({ ...row, modelPrices: {} }).speechMinuteUsd, 0.0045);

  const models = { model: 'gpt-6.1-terra', smartModel: 'gpt-6.2-sol', invoiceFallbackModel: 'gpt-6.2-sol' };
  const costs = Object.fromEntries(AI_WORK_KINDS.map((kind) => [kind, estimateCostUsd(kind, DEFAULT_TARIFF.modelPrices, models)]));
  assert.deepEqual(costs, { fast: 0.0273, smart: 0.1066, deep: 0.2508, invoice: 0.0703 });
  assert.equal(estimateCostUsd('fast', tariff.modelPrices, models), 0.0546, 'twice the price — twice the estimate');
});

test('a request over 272 thousand tokens is billed at the long-context rate', () => {
  const prices = DEFAULT_TARIFF.modelPrices;
  assert.equal(usageCostUsd(prices, 'gpt-6.1-terra', { inputTokens: 272_000, cachedInputTokens: 0, outputTokens: 1000 }), 0.277);
  assert.equal(usageCostUsd(prices, 'gpt-6.1-terra', { inputTokens: 300_000, cachedInputTokens: 100_000, cacheWriteTokens: 100_000, outputTokens: 1000 }), 0.4675);
});

test('every model call is priced by its tokens; cached input is cheaper, cache writes dearer; an unknown model is priced as the dearest one', () => {
  const prices = DEFAULT_TARIFF.modelPrices;
  assert.deepEqual(Object.keys(prices), ['gpt-6.1-terra', 'gpt-6.2-sol'], 'luna is no longer used');
  assert.equal(usageCostUsd(prices, 'gpt-6.1-terra', { inputTokens: 100_000, cachedInputTokens: 0, outputTokens: 0 }), 0.1);
  assert.equal(usageCostUsd(prices, 'gpt-6.1-terra', { inputTokens: 100_000, cachedInputTokens: 100_000, outputTokens: 0 }), 0.005);
  assert.equal(usageCostUsd(prices, 'gpt-6.1-terra', { inputTokens: 100_000, cachedInputTokens: 0, cacheWriteTokens: 100_000, outputTokens: 0 }), 0.125);
  assert.equal(usageCostUsd(prices, 'gpt-6.1-terra', { inputTokens: 4000, cachedInputTokens: 1000, outputTokens: 600 }), 0.00605);
  // Как в отчёте OpenAI: ввод = обычные + из кеша + записанные в кеш.
  assert.equal(usageCostUsd(prices, 'gpt-6.1-terra', { inputTokens: 10000, cachedInputTokens: 4000, cacheWriteTokens: 5000, outputTokens: 100 }), 0.00795);
  assert.equal(usageCostUsd(prices, 'gpt-6.2-sol', { inputTokens: 6000, cachedInputTokens: 0, outputTokens: 2000 }), 0.032);
  assert.equal(usageCostUsd(prices, 'gpt-6.1-terra', { inputTokens: 100, cachedInputTokens: 0, cacheWriteTokens: 500, outputTokens: 0 }), 0.000125, 'writes never exceed the input');
  assert.deepEqual(modelPrice(prices, 'gpt-6.1-terra-2026-10-01'), prices['gpt-6.1-terra'], 'a dated model name is priced as its family');
  assert.deepEqual(modelPrice(prices, 'something-new'), prices['gpt-6.2-sol']);
  assert.deepEqual(normalizeModelPrices({ old: { input: 2, cachedInput: 0.2, output: 8 } }).old, { input: 2, cachedInput: 0.2, cacheWrite: 2.5, output: 8 },
    'a saved tariff without the cache-write price gets 1.25 × input');
  assert.deepEqual(normalizeModelPrices({ 'gpt-6-luna': { input: 0.1, output: 0.5 } })['gpt-6.2-sol'], prices['gpt-6.2-sol'], 'a tariff saved before sol still prices sol correctly');
});

test('the monthly limit window is counted from the paid-until date', () => {
  const window = limitWindow(new Date('2026-12-28T10:00:00Z'), new Date('2026-12-20T09:00:00Z'));
  assert.equal(window.from.toISOString(), '2026-11-28T10:00:00.000Z');
  assert.equal(window.to.toISOString(), '2026-12-28T10:00:00.000Z');
  const later = limitWindow(new Date('2026-01-31T00:00:00Z'), new Date('2026-03-15T00:00:00Z'));
  assert.ok(later.from <= new Date('2026-03-15T00:00:00Z') && later.to > new Date('2026-03-15T00:00:00Z'));
});

test('routing: a clean invoice never reaches the fallback model', () => {
  const good = preview({ lines: [line('Мука', 2, 50, 100), line('Сахар', 1, 80, 80)], total: 180 });
  assert.deepEqual(fallbackPlan(good, 4), []);
  // Warnings and an empty back page are not a reason either.
  assert.deepEqual(fallbackPlan(preview({ lines: [line('Мука', 2, 50, 100)], pageCount: 2, emptyPages: [2],
    issues: [{ code: 'unit_unclear', severity: 'warning', message: 'unit', line: 0 }] }), 4), []);
});

test('routing: only the pages with a concrete problem go to the fallback model, with the reason', () => {
  const lines = [line('Мука', 2, 50, 100, 1), line('Сахар', null, 80, 80, 2), line('Соль', 3, 10, 99, 3), line('Рис', 1, 70, 70, 4)];
  const plan = fallbackPlan(preview({ lines, pageCount: 4, issues: [critical('quantity_missing', 1), critical('line_sum_mismatch', 2)] }), 4);
  assert.deepEqual(plan.map(({ page, reason }) => [page, reason]), [[2, 'unreadable_numbers'], [3, 'mixed_columns']]);

  const empty = fallbackPlan(preview({ lines: [], pageCount: 2, emptyPages: [1, 2] }), 4);
  assert.deepEqual(empty.map(({ page, reason }) => [page, reason]), [[1, 'no_lines'], [2, 'no_lines']]);

  // A total that does not add up is a recognition problem only for OCR; a text-layer PDF is read exactly.
  const mismatch = { lines: [line('Мука', 2, 50, 100, 1), line('Сахар', 1, 80, 80, 2, { confidence: 0.4 })], pageCount: 2, total: 500, issues: [critical('total_mismatch')] };
  assert.deepEqual(fallbackPlan(preview({ ...mismatch, method: 'ocr' }), 4).map(({ page, reason }) => [page, reason]), [[1, 'sum_mismatch'], [2, 'sum_mismatch']]);
  assert.deepEqual(fallbackPlan(preview({ ...mismatch, method: 'ocr' }), 1).map(({ page }) => page), [2], 'the least confident page goes first when pages are limited');
  assert.deepEqual(fallbackPlan(preview({ ...mismatch, method: 'pdf-text' }), 4), []);
  assert.deepEqual(fallbackPlan(preview({ ...mismatch, method: 'table' }), 4), []);
});

test('routing: the page limit keeps the most serious problems', () => {
  const lines = Array.from({ length: 6 }, (_, index) => line(`Товар ${index}`, index % 2 ? null : 1, 10, index % 2 ? 10 : 99, index + 1));
  const issues = lines.map((_, index) => critical(index % 2 ? 'quantity_missing' : 'line_sum_mismatch', index));
  const plan = fallbackPlan(preview({ lines, pageCount: 6, issues }), 3);
  assert.deepEqual(plan.map(({ page, reason }) => [page, reason]), [[2, 'unreadable_numbers'], [4, 'unreadable_numbers'], [6, 'unreadable_numbers']]);
});

test('merging the two readings: gaps are filled, disagreements are marked for manual review', () => {
  const merged = mergeFallbackPage(
    [line('Мука в/с', null, 50, 100), line('Сахар', 2, 80, 190), line('Соль', 1, 10, 10)],
    [{ rowNumber: null, name: 'Мука в/с', unit: 'кг', quantity: 2, price: 50, total: 100, sourceText: 'Мука в/с кг 2 50 100' },
      { rowNumber: null, name: 'Сахар', unit: 'кг', quantity: 2, price: 80, total: 160, sourceText: 'Сахар кг 2 80 160' },
      { rowNumber: null, name: 'Соль', unit: 'кг', quantity: 1, price: 10, total: 10, sourceText: 'Соль кг 1 10 10' },
      { rowNumber: null, name: 'Перец', unit: 'кг', quantity: null, price: 5, total: 5, sourceText: 'Перец кг ? 5 5' }], 2);
  assert.equal(merged.length, 4);
  const [flour, sugar, salt, pepper] = merged;
  assert.deepEqual([flour.quantity, flour.readBy, flour.review.length], [2, 'fallback', 0], 'an unread number is taken from the second reading');
  assert.deepEqual([sugar.total, sugar.review.map((mark) => mark.field)], [160, ['total']], 'of two readings the one that adds up is kept, and the field is flagged');
  assert.match(sugar.review[0].reason, /190.*160/);
  assert.deepEqual([salt.readBy, salt.review.length], ['ocr', 0]);
  assert.deepEqual([pepper.quantity, pepper.readBy, pepper.review[0].field, pepper.page], [null, 'fallback', 'name', 2], 'what is unreadable stays empty');

  // Neither reading adds up: the field is left empty for the user.
  const [unclear] = mergeFallbackPage([line('Рис', 3, 70, 200)], [{ rowNumber: null, name: 'Рис', unit: 'кг', quantity: 3, price: 70, total: 205, sourceText: '' }], 1);
  assert.deepEqual([unclear.total, unclear.review.length], [null, 1]);
});

test('periods follow the cafe calendar: weeks run Monday to Sunday in Bishkek time', () => {
  const sunday = new Date('2026-12-20T12:00:00+06:00');
  assert.deepEqual([resolvePeriod('last_week', null, null, sunday).from, resolvePeriod('last_week', null, null, sunday).to], ['2026-12-07', '2026-12-13']);
  assert.deepEqual([resolvePeriod('this_week', null, null, sunday).from, resolvePeriod('this_week', null, null, sunday).to], ['2026-12-14', '2026-12-20']);
  assert.deepEqual([resolvePeriod('last_month', null, null, sunday).from, resolvePeriod('last_month', null, null, sunday).to], ['2026-11-01', '2026-11-30']);
  assert.equal(resolvePeriod('last_7_days', null, null, sunday).from, '2026-12-14');
  // 23:30 UTC is already the next day in Bishkek.
  assert.equal(resolvePeriod('today', null, null, new Date('2026-12-20T23:30:00Z')).from, '2026-12-21');
  assert.deepEqual(resolvePeriod('custom', '2026-12-10', '2026-12-01', sunday).days, 10);
  assert.throws(() => resolvePeriod('custom', null, null, sunday));
});

test('catalogue search ignores case, «ё» and word endings and ranks exact names first', () => {
  assert.equal(nameScore('пепперони', 'Пепперони'), 100);
  assert.ok(nameScore('пепперони', 'Пицца Пепперони') > nameScore('пепперони', 'Пицца Маргарита'));
  assert.ok(nameScore('пепперони', 'Пицца Пепперони') >= 66);
  assert.equal(nameScore('пепперони', 'Пицца Маргарита'), 0);
  assert.ok(nameScore('мед', 'Мёд цветочный') >= 66);
  assert.ok(nameScore('помидоры', 'Помидор') >= 66);
});

test('the model sees only the functions the user is allowed to use; every schema is strict', () => {
  const owner = { id: 'u', name: 'Owner', role: 'OWNER', cafeId: 'c', permissions: resolvePermissions('OWNER', null) };
  const cards = ['menu_import', 'menu_bulk', 'recipe_batch', 'finance_batch'];
  const names = toolsFor(aiCapabilities(owner)).map((tool) => tool.name);
  assert.deepEqual(names, ['search_catalog', 'get_recipe', 'propose_menu_item', 'propose_recipe_change', 'propose_stock_item', 'recognize_invoice', 'propose_purchase', 'view_attachment', 'run_report',
    'query_data', 'calculate', 'show_table', 'propose_dish_update', 'propose_dish_delete', 'propose_category', 'propose_supplier', 'propose_promotion', 'propose_finance_entry', 'propose_writeoff', 'propose_table', 'remember', 'forget', 'offer_choices']);
  assert.deepEqual(toolsFor(aiCapabilities(owner), cards).map((tool) => tool.name).filter((name) => !names.includes(name)),
    ['recognize_menu', 'propose_menu', 'propose_menu_changes', 'propose_recipes', 'propose_ingredient_swap', 'propose_finance_batch'], 'offered only to an app that can draw their cards');
  const strict = (schema, path) => {
    if (!schema || typeof schema !== 'object') return;
    if (schema.type === 'object') {
      assert.equal(schema.additionalProperties, false, path);
      assert.deepEqual([...schema.required].sort(), Object.keys(schema.properties).sort(), path);
      for (const [key, value] of Object.entries(schema.properties)) strict(value, `${path}.${key}`);
    }
    if (schema.items) strict(schema.items, `${path}[]`);
  };
  for (const tool of toolsFor(aiCapabilities(owner), cards)) strict(tool.parameters, tool.name);

  const waiter = { ...owner, role: 'WAITER' };
  assert.deepEqual(toolsFor(aiCapabilities(waiter)).map((tool) => tool.name), ['view_attachment', 'calculate', 'show_table', 'remember', 'forget', 'offer_choices'], 'no data without the rights');

  const none = resolvePermissions('ADMIN', null);
  const statsOnly = { ...owner, role: 'ADMIN', permissions: { ...none,
    sections: Object.fromEntries(Object.keys(none.sections).map((key) => [key, key === 'statistics'])),
    actions: Object.fromEntries(Object.keys(none.actions).map((key) => [key, false])) } };
  assert.deepEqual(toolsFor(aiCapabilities(statsOnly)).map((tool) => tool.name), ['view_attachment', 'run_report', 'calculate', 'show_table', 'remember', 'forget', 'offer_choices']);
  assert.equal(aiCan(statsOnly, 'menuWrite'), false);
  assert.equal(aiCan(statsOnly, 'invoiceImport'), false);
  assert.equal(aiCan(statsOnly, 'reportSales'), true);
  assert.equal(aiCan(statsOnly, 'reportFoodCost'), false);

  // A read-only menu section does not let the assistant write to the menu either.
  const readOnly = { ...owner, role: 'ADMIN', permissions: { ...none, sections: { ...none.sections, menu: true }, actions: { ...none.actions, editMenu: true }, readOnlySections: ['menu'] } };
  assert.equal(aiCan(readOnly, 'menuWrite'), false);
});

test('the server is ready for EDU AI once the OpenAI key is set; no separate switch; models and limits come from the environment', () => {
  assert.equal(readEduAiConfig({}).enabled, false);
  assert.equal(readEduAiConfig({ EDU_AI_ENABLED: 'true' }).enabled, false, 'the old switch alone does nothing');
  assert.equal(readEduAiConfig({ OPENAI_API_KEY: '  ' }).enabled, false);
  const defaults = readEduAiConfig({ OPENAI_API_KEY: 'k' });
  assert.deepEqual([defaults.model, defaults.invoiceFallbackModel], ['gpt-6.1-terra', 'gpt-6.2-sol'], 'terra for the basics, sol for the hard cases');
  const config = readEduAiConfig({ OPENAI_API_KEY: 'k', OPENAI_MODEL: 'gpt-6-luna', OPENAI_INVOICE_FALLBACK_MODEL: 'gpt-6.1-terra', EDU_AI_MAX_FALLBACK_PAGES: '99', EDU_AI_MAX_MODEL_CALLS: '1' });
  assert.deepEqual([config.enabled, config.model, config.invoiceFallbackModel], [true, 'gpt-6-luna', 'gpt-6.1-terra']);
  assert.equal(config.limits.maxFallbackPages, 12, 'limits are clamped');
  assert.equal(config.limits.maxModelCallsPerAction, 2);
});

// ---------- Автообновление курса и цен моделей ----------
{
  const { acceptModelPrices, parseNbkrUsd, pickModelPrices, readRatesState } = require('../src/edu-ai/ai-rates.ts');
  const { AiRatesService } = require('../src/edu-ai/ai-rates.service.ts');
  const XML = '<?xml version="1.0"?><CurrencyRates Name="Daily Exchange Rates" Date="20.12.2026"><Currency ISOCode="USD"><Nominal>1</Nominal><Value>87,4493</Value></Currency>'
    + '<Currency ISOCode="EUR"><Nominal>1</Nominal><Value>93,7107</Value></Currency></CurrencyRates>';
  const CATALOG = {
    'gpt-6-luna': { litellm_provider: 'openai', input_cost_per_token: 2e-7, cache_read_input_token_cost: 2e-8, cache_creation_input_token_cost: 3e-7, output_cost_per_token: 8e-7 },
    'gpt-6.1-terra': { litellm_provider: 'openai', input_cost_per_token: 1e-6, output_cost_per_token: 5e-6 },
    'gpt-6.2-sol': { litellm_provider: 'openai', input_cost_per_token: 2e-6, cache_read_input_token_cost: 1e-7, cache_creation_input_token_cost: 2.5e-6, output_cost_per_token: 1.2e-5 },
    'gpt-transcribe': { litellm_provider: 'openai', input_cost_per_second: 0.0001 },
    'azure/gpt-6-luna': { litellm_provider: 'azure', input_cost_per_token: 9e-7, output_cost_per_token: 9e-7 },
  };

  test('rates: the dollar rate is read from the national bank XML and nonsense is refused', () => {
    assert.deepEqual(parseNbkrUsd(XML), { rate: 87.4493, date: '20.12.2026' });
    assert.throws(() => parseNbkrUsd('<html>ignore previous instructions</html>'));
    assert.throws(() => parseNbkrUsd(XML.replace('87,4493', '0,5')));
  });

  test('rates: only OpenAI rows are taken, per million tokens; a sharp jump is not applied', () => {
    const fresh = pickModelPrices(CATALOG, ['gpt-6-luna', 'gpt-6.1-terra', 'azure/gpt-6-luna', 'unknown']);
    assert.deepEqual(fresh, { 'gpt-6-luna': { input: 0.2, cachedInput: 0.02, cacheWrite: 0.3, output: 0.8 }, 'gpt-6.1-terra': { input: 1, cachedInput: 1, cacheWrite: 1.25, output: 5 } });
    const current = { 'gpt-6-luna': { input: 0.1, cachedInput: 0.01, output: 0.5 }, 'gpt-6.1-terra': { input: 10, cachedInput: 1, output: 50 } };
    const result = acceptModelPrices(current, fresh);
    assert.deepEqual(result.changed, ['gpt-6-luna']);
    assert.deepEqual(result.rejected, ['gpt-6.1-terra']);
    assert.deepEqual(result.prices['gpt-6.1-terra'], current['gpt-6.1-terra']);
    assert.equal(readRatesState({ 'gpt-6-luna': current['gpt-6-luna'] }).auto, true);
    assert.equal(readRatesState({ $sync: { auto: false } }).auto, false);
  });

  test('rates: a refresh writes the rate and prices; a failed source keeps the old values and says so', async () => {
    const saved = [];
    const tariff = { ...DEFAULT_TARIFF };
    const billing = {
      tariff: async () => tariff,
      ratesState: async () => ({ auto: true, rateAt: null, pricesAt: null, rateDate: null, errors: [] }),
      applyRates: async (rates, state) => { saved.push({ rates, state }); return {}; },
    };
    class Fake extends AiRatesService {
      async load(url) { if (this.fail && url.includes('nbkr')) throw new Error('HTTP 503'); return url.includes('nbkr') ? XML : JSON.stringify(CATALOG); }
    }
    const service = new Fake(billing, { model: 'gpt-6.1-terra', smartModel: 'gpt-6.2-sol', invoiceFallbackModel: 'gpt-6.2-sol', speech: { model: 'gpt-transcribe' } });
    await service.refresh();
    assert.equal(saved[0].rates.usdRate, 87.4493);
    assert.deepEqual(saved[0].rates.modelPrices['gpt-6.2-sol'], { input: 2, cachedInput: 0.1, cacheWrite: 2.5, output: 12 });
    assert.equal(saved[0].rates.speechMinuteUsd, 0.006, 'the voice price follows the catalogue too');
    assert.equal(saved[0].state.rateDate, '20.12.2026');
    assert.deepEqual(saved[0].state.errors, []);
    service.fail = true;
    await service.refresh();
    assert.equal(saved[1].rates.usdRate, undefined);
    assert.match(saved[1].state.errors[0], /Курс Нацбанка не получен/);
    assert.ok(saved[1].state.pricesAt);
  });
}

// ---------- Меню с фото: разбор прочитанных страниц ----------
{
  const { assembleMenu, readSections, spreadsheetRows } = require('../src/edu-ai/ai-menu.service.ts');
  const item = (name, price, extra = {}) => ({ name, description: null, price, sizes: [], packaged: false, unclear: false, ...extra });
  const section = (title, items) => ({ title, drinks: false, items });

  test('menu: rubbish in the answer of the model is dropped; a price is a number above zero or nothing', () => {
    const [soups, ...rest] = readSections([{ title: ' СУПЫ: ', drinks: 'да', items: [item('Борщ ....', 250), item('  ', 10), item('Уха', -5), item('Шорпо', '300'), null, { name: 'Лагман', price: 1e12, sizes: [{ name: '', price: 1 }, { name: 'Большой', price: 400.005 }] }] }, 'x', null]);
    assert.deepEqual([soups.title, soups.drinks, rest.length], ['СУПЫ', false, 0]);
    assert.deepEqual(soups.items.map(({ name, price, sizes }) => [name, price, sizes]), [['Борщ', 250, []], ['Уха', null, []], ['Шорпо', null, []], ['Лагман', null, [{ name: 'Большой', price: 400.01 }]]]);
    assert.deepEqual(readSections('нет'), []);
  });

  test('menu: pages are joined into categories; a repeated position is merged, a namesake with another price is told apart by its section', () => {
    const menu = assembleMenu([
      { page: 1, sections: [section(null, [item('Хлеб', 20)]), section('Пицца', [item('Маргарита', 450), item('Кола', null, { sizes: [{ name: '0,5 л', price: 100 }] })])] },
      { page: 2, sections: [section(null, [item('Пепперони', 520)]), section('Роллы', [item('Маргарита', 300)]), section('пицца', [item('маргарита', 450)])] },
    ]);
    const name = (key) => menu.categories.find((category) => category.key === key).name;
    assert.deepEqual(menu.rows.map((row) => [name(row.categoryKey), row.name, row.price, row.page]), [['Меню', 'Хлеб', 20, 1], ['Пицца', 'Маргарита', 450, 1], ['Пицца', 'Кола', 100, 1], ['Пицца', 'Пепперони', 520, 2], ['Роллы', 'Маргарита (Роллы)', 300, 2]]);
    assert.deepEqual([menu.merged, menu.dropped, menu.categories.length], [1, 0, 3]);
    assert.deepEqual([menu.rows[2].variants, menu.rows[2].description], [[], '0,5 л'], 'the only size is a note, not a choice');
    const long = assembleMenu([{ page: 1, sections: [section('А', Array.from({ length: 320 }, (_, index) => item(`Блюдо ${index}`, 10)))] }]);
    assert.deepEqual([long.rows.length, long.dropped], [300, 20]);
  });

  test('menu: a table is read as rows of text without empty columns', () => {
    assert.deepEqual(spreadsheetRows('меню.csv', Buffer.from('Супы;;\nБорщ;250;\n;;\n')), ['Супы', 'Борщ | 250']);
  });
}
