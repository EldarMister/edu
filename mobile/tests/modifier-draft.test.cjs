// Port of PWA frontend/tests/modifier-draft.test.cjs.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../src/screens/admin/modifierDraft.ts'), 'utf8');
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

test('shared attachments send a version and keep a named mode even when both limits are one', () => {
  const item = group([milk], { id: 'shared', version: 2, attach: true, usedBy: [{ id: 'coffee', name: 'Кофе' }],
    selectionMode: 'multiple', minSelections: 1, maxSelections: 1 });
  const result = draft.modifierPayload({ allowIngredientExclusions: false, groups: [item] }).groups[0];
  assert.equal(result.id, 'shared');
  assert.equal(result.version, 2);
  assert.equal(result.attach, true);
  assert.equal(result.selectionMode, 'multiple');
  assert.equal(result.usedBy, undefined);
  assert.equal(result.options[0].id, 'o1');
  assert.equal(draft.isSingleChoice(result), false);
});

test('a catalogue position keeps its own gross, while no write-off sends zero', () => {
  const catalog = { name: 'Тост', price: 0, targetDishId: 'menu-item', amount: 2, unit: 'pcs' };
  const without = { name: 'Без списания', price: 0, ingredientId: null, targetDishId: null, amount: 8 };
  const makeDraft = (options) => ({ allowIngredientExclusions: false, groups: [group(options)] });
  const result = draft.modifierPayload(makeDraft([catalog, without])).groups[0].options;
  assert.deepEqual(result.map(({ targetDishId, ingredientId, amount, unit }) => ({ targetDishId, ingredientId, amount, unit })), [
    { targetDishId: 'menu-item', ingredientId: null, amount: 2, unit: 'pcs' },
    { targetDishId: null, ingredientId: null, amount: 0, unit: undefined },
  ]);
  assert.match(draft.modifierDraftError(makeDraft([{ ...catalog, amount: 0 }])), /брутто/);
});

test('a set of one choice has one modifier chosen at once; a switched off modifier keeps its place in the set', () => {
  const cow = { id: 'cow', name: 'Обычное', price: 0, ingredientId: null, isDefault: true };
  const oat = { id: 'oat', name: 'Овсяное', price: 50, ingredientId: null };
  const single = group([cow, oat], { selectionMode: 'single', minSelections: 1, maxSelections: 1 });
  const options = draft.withOptionSettings(single, 1, { isDefault: true });
  assert.deepEqual(options.map(({ isDefault }) => !!isDefault), [false, true]);
  const several = group([cow, oat], { selectionMode: 'multiple', maxSelections: 1 });
  const both = { ...several, options: draft.withOptionSettings(several, 1, { isDefault: true }) };
  assert.match(draft.modifierDraftError({ allowIngredientExclusions: false, groups: [both] }), /«Выбран сразу» больше/);
  const off = { ...several, options: draft.withOptionSettings(both, 0, { isActive: false, isDefault: false }) };
  assert.equal(draft.modifierDraftError({ allowIngredientExclusions: false, groups: [off] }), '');
  const [sent] = draft.modifierPayload({ allowIngredientExclusions: false, groups: [off] }).groups;
  assert.deepEqual(sent.options.map(({ id, isActive, isDefault }) => [id, isActive, isDefault]), [['cow', false, false], ['oat', undefined, true]]);
});
