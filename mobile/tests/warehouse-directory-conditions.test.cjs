const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const file = path.join(__dirname, '../src/utils/warehouseDirectoryConditions.ts');
const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const conditions = {};
new Function('exports', 'require', outputText)(conditions, () => ({}));

test('text conditions compare case-insensitively, as PWA DirectoryConditions', () => {
  const match = conditions.directoryConditionMatches;
  assert.equal(match('Ферма Ак-Суу', 'text', 'contains', 'ак-суу'), true);
  assert.equal(match('Ферма', 'text', 'excludes', 'ферм'), false);
  assert.equal(match(' Ферма ', 'text', 'eq', 'ферма'), true);
  assert.equal(match(null, 'text', 'empty', ''), true);
  assert.equal(match('  ', 'text', 'present', ''), false);
  assert.equal(match(null, 'text', 'contains', 'x'), false);
  assert.equal(match('a', 'text', 'contains', '  '), true);
});

test('number conditions accept a comma and need a numeric value', () => {
  const match = conditions.directoryConditionMatches;
  assert.equal(match(10.5, 'number', 'ge', '10,5'), true);
  assert.equal(match(10, 'number', 'gt', '10'), false);
  assert.equal(match(3, 'number', 'le', 'abc'), false);
  assert.equal(match(undefined, 'number', 'lt', '5'), false);
});

test('rows pass every chosen condition; summaries name the operator and value', () => {
  const fields = [{ key: 'name', label: 'Имя', kind: 'text', read: (row) => row.name },
    { key: 'count', label: 'Количество поставок', kind: 'number', read: (row) => row.count }];
  const chosen = { name: { op: 'contains', value: 'мол' }, count: { op: 'gt', value: '2' } };
  assert.equal(conditions.directoryAccepts({ name: 'Молоко', count: 3 }, fields, chosen), true);
  assert.equal(conditions.directoryAccepts({ name: 'Молоко', count: 1 }, fields, chosen), false);
  assert.equal(conditions.directoryAccepts({ name: 'Хлеб', count: 1 }, fields, { name: { op: 'bogus', value: 'x' } }), true);
  assert.equal(conditions.directoryConditionSummary('text', chosen.name), 'содержит мол');
  assert.equal(conditions.directoryConditionSummary('text', { op: 'empty', value: '' }), 'Пусто');
  assert.equal(conditions.directoryConditionSummary('number', undefined), '');
});
