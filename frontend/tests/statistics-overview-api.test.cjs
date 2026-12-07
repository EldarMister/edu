const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const test = require('node:test');
const ts = require('typescript');

function load(path, imports = {}) {
  const { outputText } = ts.transpileModule(readFileSync(resolve(__dirname, path), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const exports = {};
  new Function('exports', 'require', outputText)(exports, (name) => imports[name]);
  return exports;
}

const warehousePeriod = load('../src/features/admin/pages/warehouse/warehouse-period.ts');
const getCalls = [];
const { overviewPeriodQuery, overviewDelta, useStatisticsOverview } = load(
  '../src/features/admin/pages/statistics-overview-api.ts',
  {
    './warehouse/warehouse-period': warehousePeriod,
    '@tanstack/react-query': { useQuery: (options) => options },
    '@/lib/api': { api: { get: async (url, config) => {
      getCalls.push({ url, config });
      return { data: { test: true } };
    } } },
  },
);

test('overview converts presets to inclusive Bishkek dates and omits dates for all time', () => {
  const startOfMarch = new Date('2028-02-29T18:00:00.000Z');
  assert.deepEqual(overviewPeriodQuery('today', startOfMarch, '', ''), { from: '2028-03-01', to: '2028-03-01' });
  assert.deepEqual(overviewPeriodQuery('yesterday', startOfMarch, '', ''), { from: '2028-02-29', to: '2028-02-29' });
  assert.deepEqual(overviewPeriodQuery('week', startOfMarch, '', ''), { from: '2028-02-24', to: '2028-03-01' });
  assert.deepEqual(overviewPeriodQuery('currentMonth', startOfMarch, '', ''), { from: '2028-03-01', to: '2028-03-01' });
  assert.deepEqual(overviewPeriodQuery('lastMonth', startOfMarch, '', ''), { from: '2028-02-01', to: '2028-02-29' });
  assert.deepEqual(overviewPeriodQuery('all', startOfMarch, '', ''), {});
});

test('overview sends custom date boundaries as calendar dates without converting to timestamps', () => {
  const later = new Date('2028-03-05T16:00:00.000Z');
  assert.deepEqual(overviewPeriodQuery('custom', later, '2028-02-29', '2028-03-02'), { from: '2028-02-29', to: '2028-03-02' });
});

test('overview comparison preserves meaningful zero and treats shrinking losses as improvements', () => {
  assert.equal(overviewDelta(110, 100), 10);
  assert.equal(overviewDelta(0, 100), -100);
  assert.equal(overviewDelta(5, 0), null);
  assert.equal(overviewDelta(-75, -100), 25);
  assert.equal(overviewDelta(-125, -100), -25);
  assert.equal(overviewDelta(null, 100), null);
  assert.equal(overviewDelta(100, undefined), null);
});

test('overview loads its endpoint with the requested dates and query cancellation', async () => {
  const params = { from: '2026-12-01', to: '2026-12-07' };
  const options = useStatisticsOverview(params);
  const { signal } = new AbortController();
  assert.deepEqual(options.queryKey, ['admin', 'stats', 'overview', params]);
  assert.deepEqual(await options.queryFn({ signal }), { test: true });
  assert.deepEqual(getCalls, [{ url: '/admin/statistics/overview', config: { params, signal } }]);
  assert.equal(useStatisticsOverview({}, false).enabled, false);
});
