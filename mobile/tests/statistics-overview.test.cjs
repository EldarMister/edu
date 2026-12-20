const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const output = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/screens/admin/statisticsOverview.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const loaded = { exports: {} };
vm.runInNewContext(output, { module: loaded, exports: loaded.exports });
const overview = loaded.exports;
const plain = (value) => JSON.parse(JSON.stringify(value));

test('the change against the previous period says nothing against zero or no period', () => {
  assert.equal(overview.overviewChange(150, 100), 50);
  assert.equal(overview.overviewChange(50, -100), 150);
  assert.equal(overview.overviewChange(80, 0), null);
  assert.equal(overview.overviewChange(80, null), null);
  assert.equal(overview.overviewChange(80, undefined), null);
});

test('axes end on round figures; a loss takes the axis below zero', () => {
  assert.equal(overview.niceCeil(2300), 2500);
  assert.equal(overview.niceCeil(4100), 5000);
  assert.equal(overview.niceCeil(0), 1);
  assert.deepEqual(plain(overview.trendScale([100, 1800, -300])), { high: 2000, low: -500, ticks: [-500, 125, 750, 1375, 2000] });
  // Counts: 7 checks give an axis of 10 with 5 in the middle, never half a check.
  assert.equal(overview.columnHigh([3, 7, 1]), 10);
  assert.equal(overview.columnHigh([1, 1]), 2);
  assert.equal(overview.columnHigh([120.5, 80]), 200);
  assert.equal(overview.shortNumber(1500), '1.5k');
  assert.equal(overview.shortNumber(-2_000_000), '-2M');
  assert.equal(overview.shortNumber(12.25), '12.3');
});

test('chart days read like the PWA short dates and labels thin out to the width', () => {
  assert.equal(overview.overviewDay('2026-12-16'), '16 дек.');
  assert.equal(overview.overviewDay('2026-05-01'), '1 мая');
  assert.equal(overview.overviewDay('bad'), 'bad');
  const show = overview.thinned(30, 320);
  assert.deepEqual([0, 1, 5, 6].map(show), [true, false, false, true]);
});

test('the ring gives every part its share of the turn with a gap between neighbours', () => {
  const round = 100;
  const { total, arcs } = overview.donutArcs([{ value: 30 }, { value: 0 }, { value: 70 }], round);
  assert.equal(total, 100);
  assert.deepEqual(arcs.map(({ offset, dash }) => [offset, dash]), [[0, 27.5], [30, 67.5]]);
  assert.deepEqual(overview.donutArcs([{ value: 5 }], round).arcs.map(({ dash }) => dash), [100]);
  assert.equal(overview.sharePercent(1, 3), 33);
  assert.equal(overview.sharePercent(-5, 10), 0);
});

test('the chart colours follow the theme', () => {
  assert.equal(overview.vizPalette('light').viz[0], '#257de0');
  assert.equal(overview.vizPalette('dark').viz[0], '#338ced');
  assert.equal(overview.vizPalette('dark').other, '#6b7280');
});
