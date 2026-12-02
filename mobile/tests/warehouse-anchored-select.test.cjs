const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../src/utils/anchoredSelect.ts'), 'utf8');
const loaded = { exports: {} };
new Function('module', 'exports', ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText)(loaded, loaded.exports);
const { anchoredSelectPosition: position, anchoredFitPosition, anchoredSidePosition, selectSearchMatches } = loaded.exports;
const insets = { top: 0, bottom: 0, left: 0, right: 0 };

test('warehouse selector stays attached below its trigger and inside screen edges', () => {
  const location = position({ x: 274, y: 116, width: 92, height: 36 }, { width: 411, height: 860 },
    { width: 260, height: 192 }, insets);
  assert.deepEqual(location, { left: 143, top: 158, width: 260, height: 192 });
});

test('warehouse selector flips upwards in the keyboard’s remaining viewport', () => {
  const location = position({ x: 12, y: 385, width: 320, height: 36 }, { width: 411, height: 435 },
    { width: 160, height: 210 }, { ...insets, top: 16 });
  assert.deepEqual(location, { left: 12, top: 169, width: 320, height: 210 });
});

test('warehouse selector can search labels and barcode metadata without changing stored IDs', () => {
  const option = { label: 'Рис QA', searchText: '469013 Бакалея' };
  assert.equal(selectSearchMatches(option, '  рИс '), true);
  assert.equal(selectSearchMatches(option, '469013'), true);
  assert.equal(selectSearchMatches(option, 'молоко'), false);
  assert.equal(selectSearchMatches({ label: 'Основной склад' }, ''), true);
});

test('compact sidebar flyout opens right of the icon and stays above the bottom safe area', () => {
  const location = anchoredSidePosition({ x: 8, y: 520, width: 40, height: 40 }, { width: 1100, height: 600 },
    { width: 210, height: 180 }, { ...insets, bottom: 20 });
  assert.deepEqual(location, { left: 64, top: 392, width: 210, height: 180 });
});

test('the compact profile flyout ends level with its avatar button', () => {
  const location = anchoredSidePosition({ x: 8, y: 520, width: 40, height: 40 }, { width: 1100, height: 600 },
    { width: 224, height: 170 }, insets, 'end');
  assert.deepEqual(location, { left: 64, top: 390, width: 224, height: 170 });
});

test('a PWA mt-2 popover sits 8px below its trigger', () => {
  const location = position({ x: 300, y: 100, width: 80, height: 32 }, { width: 411, height: 860 },
    { width: 256, height: 200 }, insets, 8);
  assert.deepEqual(location, { left: 147, top: 140, width: 256, height: 200 });
});

test('a content-sized popup below its trigger may grow into the room left below', () => {
  const location = anchoredFitPosition({ x: 16, y: 200, width: 320, height: 40 }, { width: 390, height: 844 },
    { width: 260, maxHeight: 304, contentHeight: 120 }, insets, 4);
  assert.deepEqual(location, { left: 16, top: 244, width: 320, maxHeight: 304 });
});

test('a content-sized popup that only fits above is pinned by its bottom edge', () => {
  const location = anchoredFitPosition({ x: 16, y: 700, width: 320, height: 40 }, { width: 390, height: 844 },
    { width: 260, maxHeight: 304, contentHeight: 200 }, insets, 4);
  assert.deepEqual(location, { left: 16, width: 320, bottom: 148, maxHeight: 304 });
});
