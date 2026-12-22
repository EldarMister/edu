const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const { outputText } = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/screens/public/platform/ai-tariff.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const moduleValue = { exports: {} };
vm.runInNewContext(outputText, { module: moduleValue, exports: moduleValue.exports });
const { capFor, capacityOf, priceFor, sharePercent, shownModels, switchPriceMode, tariffBody, tariffForm, tariffNumbers } = moduleValue.exports;
const plain = (value) => JSON.parse(JSON.stringify(value));
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} ≠ ${expected}`);

const overview = (tariff = {}, change = {}) => ({
  tariff: {
    modelPrices: { 'gpt-main': { input: 0.25, cachedInput: 0.025, cacheWrite: 0.3125, output: 2 }, 'gpt-old': { input: 2, cachedInput: 0.2, cacheWrite: 2.5, output: 8 } },
    speechMinuteUsd: 0.006, usdRate: 87.45, feePercent: 0, marginPercent: 60, budgetUsd: 4, proBudgetUsd: 12, trialBudgetUsd: 1, autoPrice: true, proPriceMonthly: null, ...tariff,
  },
  rates: { auto: false, rateAt: null, pricesAt: null, rateDate: null, errors: [] },
  models: { main: 'gpt-main-2026', smart: 'gpt-main', invoiceFallback: 'gpt-main', speech: 'whisper', keyConfigured: true },
  product: { id: 'p', isAvailable: true, trialDays: 14, price: '880.00' },
  calculation: { pro: { price: 2630 } },
  last30Days: { models: [] },
  ...change,
});

test('the price is the limit in som over the share left for OpenAI, rounded up to tens', () => {
  // 4 × 87.45 ÷ 0.4 = 874.5 → 880
  assert.equal(priceFor(4, 87.45, 60), 880);
  assert.equal(priceFor(4, 100, 50), 800);
  assert.equal(priceFor(4.001, 100, 50), 810);
  near(capFor(880, 87.45, 60), 4.0251);
  // The cap never costs more than the share of the price.
  assert.ok(capFor(880, 87.45, 60) * 87.45 <= 880 * 0.4);
});

test('the rate surcharge raises the price; the cafe gets the limit its price pays for', () => {
  const numbers = tariffNumbers(tariffForm(overview({ feePercent: 2.9 })));
  assert.equal(numbers.valid, true);
  near(numbers.somPerUsd, 87.45 * 1.029);
  // 4 × 89.98605 ÷ 0.4 = 899.86 → 900
  assert.equal(numbers.basic.price, 900);
  near(numbers.basic.cap, 4.0006);
  assert.ok(numbers.basic.profit >= 900 * 0.6);
  assert.ok(numbers.pro.cap > numbers.basic.cap);
});

test('a price set by hand gives the limit that keeps the margin; a free plan keeps the typed limit', () => {
  const form = { ...tariffForm(overview()), autoPrice: false, price: '1000', proPrice: '0' };
  const { basic, pro } = tariffNumbers(form);
  assert.equal(basic.price, 1000);
  near(basic.cap, 4.574);
  assert.ok(basic.profit >= 600);
  assert.equal(pro.price, 0);
  assert.equal(pro.cap, 4);
  assert.ok(pro.profit < 0);
});

test('switching how the prices are set carries the calculated numbers over', () => {
  const form = tariffForm(overview());
  assert.deepEqual(plain(switchPriceMode(form, tariffNumbers(form), false)), { autoPrice: false, price: '880', proPrice: '2630' });
  const manual = { ...form, autoPrice: false, price: '1000', proPrice: '' };
  // An unreadable price leaves the limit as it was.
  assert.deepEqual(plain(switchPriceMode(manual, tariffNumbers(manual), true)), { autoPrice: true, budget: '4.574', proBudget: '12' });
});

test('the tariff cannot be saved with an empty field, a margin over 95 or a zero price of a model', () => {
  const form = tariffForm(overview());
  const valid = (change) => tariffNumbers({ ...form, ...change }).valid;
  assert.equal(valid({}), true);
  for (const change of [{ usdRate: '' }, { margin: '96' }, { margin: '' }, { fee: '101' }, { fee: '' }, { budget: '0' }, { proBudget: '' }, { trial: '' }, { speech: '0' },
    { prices: { m: { input: '1', cachedInput: '0', cacheWrite: '0', output: '0' } } }]) assert.equal(valid(change), false, JSON.stringify(change));
  assert.equal(valid({ trial: '0', fee: '0' }), true);
});

test('the saved body holds the limits or the prices, and the rates only when they are typed by hand', () => {
  const form = tariffForm(overview());
  const body = (change) => { const next = { ...form, ...change }; return plain(tariffBody(next, tariffNumbers(next))); };
  assert.deepEqual(body({ autoRates: true }), {
    autoRates: true, autoPrice: true, feePercent: 0, marginPercent: 60, trialBudgetUsd: 1, budgetUsd: 4, proBudgetUsd: 12, proPriceMonthly: null,
  });
  const manual = body({ autoPrice: false, price: '900', proPrice: '2500', usdRate: '88,1' });
  assert.equal(manual.priceMonthly, 900);
  assert.equal(manual.proPriceMonthly, 2500);
  assert.equal(manual.usdRate, 88.1);
  assert.equal(manual.speechMinuteUsd, 0.006);
  assert.equal('budgetUsd' in manual, false);
  assert.deepEqual(manual.modelPrices['gpt-main'], { input: 0.25, cachedInput: 0.025, cacheWrite: 0.3125, output: 2 });
});

test('the limit is shown as answers and their part of it; the kept share is cut down to a tenth', () => {
  assert.deepEqual(plain(capacityOf(4, 0.5)), { times: 8, percent: 12.5 });
  assert.deepEqual(plain(capacityOf(1, 4)), { times: 0, percent: 100 });
  assert.equal(sharePercent(599.99, 1000), 59.9);
  assert.equal(sharePercent(600, 1000), 60);
});

test('models of earlier versions are hidden until they are in the spending', () => {
  const form = tariffForm(overview());
  assert.deepEqual(plain(shownModels(form.prices, overview())).map(([model]) => model), ['gpt-main']);
  const spent = overview({}, { last30Days: { models: [{ model: 'gpt-old-2025' }] } });
  assert.deepEqual(plain(shownModels(form.prices, spent)).map(([model]) => model), ['gpt-main', 'gpt-old']);
});
