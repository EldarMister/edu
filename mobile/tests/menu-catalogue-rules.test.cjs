const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

/** Loads a pure TypeScript module of the admin screens; its imports are types only. */
function load(file, stubs = {}) {
  const source = fs.readFileSync(path.join(__dirname, '../src', file), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } });
  const module = { exports: {} };
  vm.runInNewContext(outputText, { module, exports: module.exports, require: (name) => {
    if (name in stubs) return stubs[name];
    throw new Error(`Unexpected import ${name}`);
  } });
  return module.exports;
}
const plain = (value) => JSON.parse(JSON.stringify(value));

test('an entry without a photo shows its initials', () => {
  const { nameInitials } = load('screens/admin/menuCatalogue.ts');
  assert.equal(nameInitials('Плов'), 'ПЛ');
  assert.equal(nameInitials('  чай с лимоном и мёдом '), 'ЧСЛ');
  assert.equal(nameInitials(''), '');
});

test('the import guesses the category number apart from the category', () => {
  const { guessImportMapping, validImportMapping } = load('screens/admin/ingredientImport.ts');
  const mapping = guessImportMapping(['Наименование', 'Категория', '№ категории', 'Ед. измерения']);
  assert.deepEqual(plain(mapping), { name: 0, category: 1, unit: 3, categoryNumber: 2 });
  assert.equal(validImportMapping(mapping), true);
  assert.equal(validImportMapping({ ...mapping, category: 0 }), false);
  assert.equal(validImportMapping({ ...mapping, category: -1, categoryNumber: -1 }), true);
  assert.equal(validImportMapping({ ...mapping, unit: -1 }), false);
  assert.equal(guessImportMapping(['Название категории', 'Ед. изм.']).name, -1);
});

test('the import sends a category number only for the rows that have one', () => {
  const { importPayload, invalidCategoryNumberRow, mapImportRows } = load('screens/admin/ingredientImport.ts');
  const mapping = { name: 0, category: 1, unit: 2, categoryNumber: 3 };
  const rows = mapImportRows([['Мука', 'Бакалея', 'кг', ' 4 '], ['Соль', '', 'кг']], mapping);
  assert.equal(invalidCategoryNumberRow(rows), null);
  assert.deepEqual(plain(importPayload(rows)), [
    { name: 'Мука', category: 'Бакалея', unit: 'кг', categoryNumber: 4 }, { name: 'Соль', category: '', unit: 'кг' }]);
  for (const bad of ['0', '-1', '1,5', '4a', '2147483648'])
    assert.equal(invalidCategoryNumberRow(mapImportRows([['Мука', '', 'кг', '1'], ['Соль', '', 'кг', bad]], mapping)), 3);
});
