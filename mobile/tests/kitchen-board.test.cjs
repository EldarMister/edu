const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

// Load the production pure functions without requiring native UI modules.
const source = fs.readFileSync(path.join(__dirname, '../src/screens/kitchen/KitchenBoardScreen.tsx'), 'utf8');
const ast = ts.createSourceFile('KitchenBoardScreen.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
function load(name, globals = {}) {
  const fn = ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name);
  assert.ok(fn, `${name} exists`);
  const compiled = ts.transpileModule(source.slice(fn.getStart(ast), fn.end), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const sandbox = { exports: {}, ...globals };
  vm.runInNewContext(compiled, sandbox);
  return sandbox.exports[name];
}

const columnWidth = load('kitchenColumnWidth');
const orderItemDisplayName = item => item.dishVariantNameSnapshot
  ? `${item.dishNameSnapshot} · ${item.dishVariantNameSnapshot}`
  : item.dishNameSnapshot;
const readyDishNames = load('readyDishNames', { orderItemDisplayName });

test('a board column keeps the PWA clamp(17rem, 31vw, 21.5rem)', () => {
  assert.equal(columnWidth(640), 272);
  assert.equal(columnWidth(800), 272);
  assert.equal(columnWidth(1000), 310);
  assert.equal(columnWidth(1340), 344);
  assert.equal(columnWidth(1920), 344);
});

test('a compact 8.7 inch tablet shows three columns in landscape and the edge of the next one', () => {
  const gap = 12;
  for (const width of [960, 1005, 1024, 1280, 1340]) {
    const column = columnWidth(width);
    // Three whole columns with the paddings and gaps fit the screen...
    assert.ok(gap + 3 * column + 2 * gap <= width, `${width}: three columns fit`);
    // ...and the fourth one never fits whole, so the row reads as scrollable.
    assert.ok(gap + 4 * column + 3 * gap > width, `${width}: the fourth column is cut`);
  }
  // Portrait of the same tablet: two readable columns.
  for (const width of [640, 800]) assert.ok(gap + 2 * columnWidth(width) + gap <= width);
});

const order = {
  items: [
    { id: 'a', dishNameSnapshot: 'Плов', quantity: 2 },
    { id: 'b', dishNameSnapshot: 'Лагман', dishVariantNameSnapshot: 'большой', quantity: 1 },
    { id: 'c', dishNameSnapshot: 'Чай', quantity: 3 },
    {
      id: 'set', dishNameSnapshot: 'Сет', quantity: 1,
      setComponents: [
        { id: 's1', originalNameSnapshot: 'Манты', finalNameSnapshot: '', quantity: 2 },
        { id: 's2', originalNameSnapshot: 'Салат', finalNameSnapshot: 'Салат без лука', quantity: 1 },
      ],
    },
  ],
};

test('the ready notification names the dishes with their quantities', () => {
  assert.equal(readyDishNames(order, { itemIds: ['a', 'b'], setComponentIds: [] }), 'Плов ×2, Лагман · большой');
  assert.equal(readyDishNames(order, { itemIds: [], setComponentIds: ['s1', 's2'] }), 'Манты ×2, Салат без лука');
});

test('a part of the quantity is named by the part that is ready', () => {
  assert.equal(readyDishNames(order, { itemIds: ['c'], setComponentIds: [], partial: [{ itemId: 'c', quantity: 1 }] }), 'Чай');
  assert.equal(readyDishNames(order, { itemIds: ['c'], setComponentIds: [], partial: [{ itemId: 'c', quantity: 2 }] }), 'Чай ×2');
});

test('a long list keeps the first three names and counts the rest', () => {
  assert.equal(
    readyDishNames(order, { itemIds: ['a', 'b', 'c'], setComponentIds: ['s1', 's2'] }),
    'Плов ×2, Лагман · большой, Чай ×3 и ещё 2',
  );
  assert.equal(readyDishNames(order, { itemIds: [], setComponentIds: [] }), '');
});
