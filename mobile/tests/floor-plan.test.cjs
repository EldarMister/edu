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
const { floorPlanBounds, layoutFloorTables, shiftFloorTable, tableLabel } = exportsObject;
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

test('the register plan, once drawn, is the plan a phone stretches; tables never placed there follow the phone plan', () => {
  const { hasWidePlan, wideFloorTables, WIDE_COLUMNS, WIDE_ROWS } = exportsObject;
  const phone = [
    { tableId: 'a', x: 0, y: 0, width: 4, height: 4, shape: 'round', wide: { x: 2, y: 4, width: 5, height: 4 } },
    { tableId: 'b', x: 12, y: 5, width: 4, height: 4, shape: 'rectangle' },
  ];
  assert.equal(hasWidePlan(phone), true);
  assert.equal(hasWidePlan(phone.map(({ wide, ...table }) => table)), false);
  const [a, b] = wideFloorTables(phone);
  assert.deepEqual([a.x, a.y, a.width, a.height], [2, 4, 5, 4]);
  // The phone frame here is 24 × 10 cells, so b is scaled into the 48 × 27 register frame.
  assert.deepEqual([b.x, b.y, b.width, b.height], [24, Math.round(5 * WIDE_ROWS / 10), 8, Math.round(4 * WIDE_ROWS / 10)]);
  assert.ok(b.x + b.width <= WIDE_COLUMNS && b.y + b.height <= WIDE_ROWS);
});
