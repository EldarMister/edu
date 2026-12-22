const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(name, dependencies = {}) {
  const source = fs.readFileSync(path.join(__dirname, '../src', name), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const module = { exports: {} };
  vm.runInNewContext(outputText, {
    module, exports: module.exports, Intl,
    require: (dependency) => {
      if (!(dependency in dependencies)) throw new Error(`Unexpected dependency: ${dependency}`);
      return dependencies[dependency];
    },
  });
  return module.exports;
}
const plain = (value) => JSON.parse(JSON.stringify(value));

// The tariff by actions of a server before the percentage limit; the present one is in platform-ai-tariff.test.cjs.
const ai = load('screens/public/platform/ai-tariff-legacy.ts');
const billing = load('features/settings/billing/billing-format.ts', { '@/utils/format': load('utils/format.ts') });

const overview = (change = {}) => ({
  tariff: {
    modelPrices: { 'gpt-main': { input: 2.5, cachedInput: 0.25, output: 15 } },
    usdRate: 87.5, marginPercent: 60, actionsPerMonth: 100, trialActions: 20, actionCostUsd: 0.03, autoPrice: true,
  },
  models: { main: 'gpt-main', invoiceFallback: 'gpt-big' },
  product: { id: 'p', isAvailable: true, trialDays: 14, price: '900.00' },
  ...change,
});

test('the price of EDU AI covers the models and the margin, rounded up to tens', () => {
  const form = ai.aiForm(overview());
  const { valid, base, pro, trialCapUsd } = ai.aiNumbers(form, '900.00');
  assert.equal(valid, true);
  // 100 × 0.03 × 87.5 ÷ 0.4 = 656.25 → 660
  assert.equal(base.recommended, 660);
  assert.equal(base.price, 660);
  assert.equal(base.keeps, 396);
  assert.ok(Math.abs(base.capUsd - 660 * 0.4 / 87.5) < 1e-9);
  // A server without «Про» in the tariff: 300 actions.
  assert.equal(pro.actions, 300);
  assert.equal(pro.price, 1970);
  assert.ok(Math.abs(trialCapUsd - 0.6) < 1e-9);
  assert.equal(ai.ceil10(1200), 1200);
  assert.equal(ai.ceil10(1200.01), 1210);
});

test('a price typed by hand is compared with the calculated one', () => {
  const form = { ...ai.aiForm(overview()), autoPrice: false, proPrice: '1500' };
  const { valid, base, pro } = ai.aiNumbers(form, '500.00');
  assert.equal(valid, true);
  assert.equal(base.price, 500);
  assert.equal(base.recommended, 660);
  assert.equal(pro.price, 1500);
  assert.equal(pro.recommended, 1970);
});

test('the tariff cannot be saved with a missing rate, margin over 95 or a zero model price', () => {
  const form = ai.aiForm(overview());
  assert.equal(ai.aiNumbers({ ...form, usdRate: '' }, '0').valid, false);
  assert.equal(ai.aiNumbers({ ...form, marginPercent: '96' }, '0').valid, false);
  assert.equal(ai.aiNumbers({ ...form, actionsPerMonth: '0' }, '0').valid, false);
  assert.equal(ai.aiNumbers({ ...form, prices: { 'gpt-main': { ...form.prices['gpt-main'], output: '0' } } }, '0').valid, false);
});

test('a cache write defaults to 1.25 of the input price', () => {
  assert.equal(ai.aiForm(overview()).prices['gpt-main'].cacheWrite, '3.125');
});

test('automatic rates are not sent back to the server', () => {
  const form = ai.aiForm(overview({ rates: { auto: true, rateAt: null, pricesAt: null, rateDate: null, errors: [] } }));
  assert.deepEqual(plain(ai.aiTariffBody(form)), {
    proActionsPerMonth: 300, proPriceMonthly: null, marginPercent: 60, actionsPerMonth: 100, trialActions: 20, actionCostUsd: 0.03,
    autoPrice: true, autoRates: true,
  });
  const manual = plain(ai.aiTariffBody({ ...form, autoRates: false, autoPrice: false, proPrice: '1500', usdRate: '88,1' }));
  assert.equal(manual.usdRate, 88.1);
  assert.equal(manual.proPriceMonthly, 1500);
  assert.equal(manual.autoRates, false);
  assert.deepEqual(manual.modelPrices, { 'gpt-main': { input: 2.5, cachedInput: 0.25, cacheWrite: 3.125, output: 15 } });
});

test('a chosen day lasts to its end and comes back as the same day', () => {
  assert.equal(billing.dateInputValue(billing.endOfDayIso('2026-12-22')), '2026-12-22');
  assert.equal(new Date(billing.endOfDayIso('2026-12-22')).getHours(), 23);
  assert.equal(billing.dateInputValue(null), '');
});
