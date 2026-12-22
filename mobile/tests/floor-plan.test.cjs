const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const source = fs.readFileSync(path.resolve(__dirname, '../src/utils/floorPlan.ts'), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const exportsObject = {};
vm.runInNewContext(compiled, { exports: exportsObject });
const { floorPlanBounds, layoutFloorTables, shiftFloorTable, tableLabel, wideFloorTables, hasWidePlan, placeWideTable, dropWidePlan,
  WIDE_FRAME, fitFloorMap } = exportsObject;
const plain = (value) => JSON.parse(JSON.stringify(value));
const rectangle = (tableId, x, y, width = 4, height = 4) => ({ tableId, x, y, width, height, shape: 'rectangle' });

test('preexisting table positions and labels survive when another table is added', () => {
  const saved = { ...rectangle('second', 1, 1), label: 'VIP', shape: 'round' };
  const placed = plain(layoutFloorTables([{ id: 'first' }, { id: 'second' }], [saved, rectangle('removed', 7, 1)]));
  assert.deepEqual(placed, [rectangle('first', 7, 1), saved]);
  assert.deepEqual(plain(floorPlanBounds(placed, true)), { x: 0, y: 0, columns: 24, rows: 6 });
  assert.deepEqual(plain(floorPlanBounds([rectangle('edge', 20, 9)], true)), { x: 0, y: 0, columns: 24, rows: 14 });
  assert.deepEqual(plain(floorPlanBounds(placed, false)), { x: 0, y: 0, columns: 24, rows: 32 });
});

test('dragging and resizing constrain the complete table to the grid', () => {
  const table = rectangle('table', 17, 590, 5, 5);
  assert.deepEqual(plain(shiftFloorTable(table, 30, 30, false)), { x: 19, y: 595 });
  assert.deepEqual(plain(shiftFloorTable(table, 30, 30, true)), { width: 7, height: 10 });
  assert.deepEqual(plain(shiftFloorTable(table, -30, -30, true)), { width: 4, height: 4 });
});

test('a filled plan stops fallback placement so terminal can show all tables as buttons', () => {
  const saved = rectangle('first', 0, 0, 24, 600);
  assert.deepEqual(plain(layoutFloorTables([{ id: 'first' }, { id: 'second' }], [saved])), [saved]);
  assert.equal(tableLabel({ number: 8 }), 'Стол 8');
  assert.equal(tableLabel({ number: 8, name: '  Терраса  ' }), 'Терраса');
});

test('the register plan stretches the phone plan until a table is moved there, then pins every table', () => {
  const phone = [rectangle('a', 0, 0), rectangle('b', 12, 4)];
  assert.equal(hasWidePlan(phone), false);
  // 9 phone rows (b ends at 8, +1) stretched to 27; 24 columns to 48.
  assert.deepEqual(plain(wideFloorTables(phone)), [rectangle('a', 0, 0, 8, 12), rectangle('b', 24, 12, 8, 12)]);
  const moved = plain(placeWideTable(phone, 'b', { x: 40, y: 15 }));
  assert.equal(hasWidePlan(moved), true);
  assert.deepEqual(moved.map(({ wide }) => wide), [{ x: 0, y: 0, width: 8, height: 12 }, { x: 40, y: 15, width: 8, height: 12 }]);
  // The phone plan itself is unchanged.
  assert.deepEqual(moved.map(({ x, y }) => [x, y]), [[0, 0], [12, 4]]);
  assert.deepEqual(plain(dropWidePlan(moved)), phone);
});

test('the editor map fits the visible area: the grid fills it, a taller hall is drawn smaller', () => {
  // 240 wide = 10-point cells, 400 high = 40 rows: the grid fills the area.
  assert.deepEqual(plain(fitFloorMap([rectangle('a', 0, 0)], { width: 240, height: 400 }, false)), { columns: 24, rows: 40, width: 240 });
  // 58 rows needed in the same area: the map keeps its height and narrows.
  const tall = fitFloorMap([rectangle('a', 0, 52)], { width: 240, height: 400 }, false);
  assert.equal(tall.rows, 58);
  assert.ok(Math.abs(tall.width - 400 * 24 / 58) < 0.001);
  // A very low area still leaves room for a table; the register's plan keeps its own frame.
  assert.equal(fitFloorMap([], { width: 240, height: 10 }, false).rows, 6);
  assert.deepEqual(plain(fitFloorMap([rectangle('a', 0, 52)], { width: 960, height: 270 }, true)), { columns: 48, rows: 27, width: 480 });
  // Before the area is measured the map takes the whole width with the default number of rows.
  assert.deepEqual(plain(fitFloorMap([], null, false)), { columns: 24, rows: 32 });
});

test('moves on the register plan stay inside its 48 × 27 frame, tables at least 3 cells', () => {
  const table = rectangle('t', 40, 20, 6, 6);
  assert.deepEqual(plain(shiftFloorTable(table, 30, 30, false, WIDE_FRAME)), { x: 42, y: 21 });
  assert.deepEqual(plain(shiftFloorTable(table, -30, -30, true, WIDE_FRAME)), { width: 3, height: 3 });
  assert.deepEqual(plain(floorPlanBounds([table], false, 48, 27)), { x: 0, y: 0, columns: 48, rows: 27 });
});
