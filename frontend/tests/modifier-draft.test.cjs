const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../src/features/admin/pages/warehouse/modifier-draft.ts'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } });
const draft = {};
new Function('exports', compiled.outputText)(draft);

const milk = { id: 'o1', key: 'k1', name: 'Молоко', price: 20, ingredientId: 'milk', amount: 100, unit: 'ml',
  replacesIngredientName: 'Сливки', sortOrder: 4, imageUrl: null };
const group = (options, extra = {}) => ({ key: 'g', name: 'молоко', minSelections: 0, maxSelections: null, sortOrder: 3, options, ...extra });

test('only fields the server accepts are sent, in the order on screen, without empty rows', () => {
  const empty = { key: 'k2', name: '', price: 0 };
  const sugar = { key: 'k3', name: 'Без сахара', price: 0, ingredientId: null, amount: 5 };
  const payload = draft.modifierPayload({ allowIngredientExclusions: false, groups: [group([sugar, empty, milk])] });
  assert.deepEqual(payload.groups[0], {
    name: 'молоко', minSelections: 0, maxSelections: null, sortOrder: 0,
    options: [
      { name: 'Без сахара', price: 0, ingredientId: null, amount: 0, sortOrder: 0 },
      { id: 'o1', name: 'Молоко', price: 20, ingredientId: 'milk', amount: 100, unit: 'ml', sortOrder: 1, imageUrl: null },
    ],
  });
});

test('a set needs a name and modifiers; a stock modifier needs its gross', () => {
  assert.equal(draft.modifierDraftError({ allowIngredientExclusions: false, groups: [group([milk])] }), '');
  assert.match(draft.modifierDraftError({ allowIngredientExclusions: false, groups: [group([{ key: 'e', name: '', price: 0 }])] }), /Добавьте модификаторы/);
  assert.match(draft.modifierDraftError({ allowIngredientExclusions: false, groups: [group([{ ...milk, amount: undefined }])] }), /брутто/);
  assert.match(draft.modifierDraftError({ allowIngredientExclusions: false, groups: [group([{ ...milk, name: ' ' }])] }), /наименование/);
});

test('the set label reads as in Poster', () => {
  assert.equal(draft.selectionLabel({ name: 'соус', minSelections: 1, maxSelections: 1 }), 'Выбор одного вида из нескольких');
  assert.equal(draft.selectionLabel({ name: 'молоко', minSelections: 0, maxSelections: null }), 'Несколько из набора');
  assert.equal(draft.selectionLabel({ name: 'топпинги', minSelections: 1, maxSelections: 10 }), 'Несколько из набора, от 1 до 10');
});
