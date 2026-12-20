const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(file, dependencies = {}) {
  const output = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(output, { module, exports: module.exports, require: (name) => {
    if (name in dependencies) return dependencies[name];
    throw new Error('Unexpected dependency: ' + name);
  } });
  return module.exports;
}

const calendar = load('src/utils/calendarDate.ts');
const period = load('src/screens/admin/reportPeriod.ts', { '@/utils/calendarDate': calendar });
const plain = (value) => JSON.parse(JSON.stringify(value));

test('the caption leaves the year out only for a period of the current year', () => {
  assert.equal(period.reportRangeCaption('2026-12-14', '2026-12-20', '2026-12-21'), '14 декабря — 20 декабря');
  assert.equal(period.reportRangeCaption('2026-12-20', '2026-12-20', '2026-12-21'), '20 декабря');
  assert.equal(period.reportRangeCaption('2025-12-01', '2025-12-31', '2026-12-21'), '1 декабря — 31 декабря 2025 г.');
  assert.equal(period.reportRangeCaption('2025-12-25', '2026-01-05', '2026-12-21'), '25 декабря 2025 г. — 5 января 2026 г.');
  assert.equal(period.reportRangeCaption('', '2026-01-05', '2026-12-21'), 'Выбрать период');
});

test('presets cover the calendar days they name', () => {
  assert.deepEqual(plain(period.reportPeriodRange('week', '2026-12-21')), { dateFrom: '2026-12-15', dateTo: '2026-12-21' });
  assert.deepEqual(plain(period.reportPeriodRange('lastMonth', '2026-03-10')), { dateFrom: '2026-02-01', dateTo: '2026-02-28' });
  assert.deepEqual(plain(period.reportPeriodRange('all', '2026-03-10')), {});
});

test('a press and a drag across the days pick the period on letting go, either way round', () => {
  let { draft, press } = period.pressDay(period.EMPTY_DRAFT, '2026-12-10');
  assert.deepEqual(plain(draft), { start: '2026-12-10', hover: '' });
  ({ draft, press } = period.enterDay(draft, press, '2026-12-07', '2026-12-21'));
  assert.equal(press.moved, true);
  assert.deepEqual(plain(period.draftRange(draft)), { rangeStart: '2026-12-07', rangeEnd: '2026-12-10' });
  assert.deepEqual(plain(period.releaseDay(draft, press, '2026-12-07')), { from: '2026-12-07', to: '2026-12-10' });
});

test('a drag never stops on a future day and ends on the last day reached when let go away from the days', () => {
  let { draft, press } = period.pressDay(period.EMPTY_DRAFT, '2026-12-18');
  ({ draft, press } = period.enterDay(draft, press, '2026-12-20', '2026-12-21'));
  ({ draft, press } = period.enterDay(draft, press, '2026-12-23', '2026-12-21'));
  assert.equal(draft.hover, '2026-12-20');
  assert.deepEqual(plain(period.releaseAway(draft, press)), { from: '2026-12-18', to: '2026-12-20' });
});

test('a single tap marks the start, the second tap ends the period; dragging back onto the first day picks that day', () => {
  let { draft, press } = period.pressDay(period.EMPTY_DRAFT, '2026-12-05');
  assert.equal(period.releaseDay(draft, press, '2026-12-05'), null);
  ({ draft, press } = period.pressDay(draft, '2026-12-02'));
  assert.deepEqual(plain(period.releaseDay(draft, press, '2026-12-02')), { from: '2026-12-02', to: '2026-12-05' });

  ({ draft, press } = period.pressDay(period.EMPTY_DRAFT, '2026-12-05'));
  ({ draft, press } = period.enterDay(draft, press, '2026-12-06', '2026-12-21'));
  ({ draft, press } = period.enterDay(draft, press, '2026-12-05', '2026-12-21'));
  assert.deepEqual(plain(period.releaseDay(draft, press, '2026-12-05')), { from: '2026-12-05', to: '2026-12-05' });
  assert.deepEqual(plain(period.chooseDay(period.EMPTY_DRAFT, '2026-12-09')), { draft: { start: '2026-12-09', hover: '' }, pick: null });
});

test('the finger is followed from the cell it came down in', () => {
  const grid = { stride: 50, row: 36, rows: 6 };
  // Down in the middle of the third cell of the first week, moved one column right and two weeks down.
  assert.equal(period.cellUnderFinger(2, 25, 18, 50, 72, grid), 17);
  assert.equal(period.cellUnderFinger(2, 25, 18, -200, 0, grid), -1);
  assert.equal(period.cellUnderFinger(40, 25, 18, 0, 72, grid), -1);
  assert.equal(period.cellUnderFinger(6, 25, 18, 60, 0, grid), -1);
});
