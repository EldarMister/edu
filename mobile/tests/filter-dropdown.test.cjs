const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../src/utils/filterSummary.ts'), 'utf8');
const module_ = { exports: {} };
new Function('module', 'exports', 'require', ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(
  module_, module_.exports, (id) => { throw new Error('Unexpected dependency: ' + id); });
const { rangeFilterSummary, conditionNeedsValue, conditionFilterSummary } = module_.exports;

const operators = [{ value: 'contains', label: 'Содержит' }, { value: 'gt', label: 'Больше' }, { value: 'empty', label: 'Пусто' }];
const valueless = ['empty'];

test('a sum filter names only the bounds that are filled in', () => {
  assert.equal(rangeFilterSummary('5', '10'), '5 – 10');
  assert.equal(rangeFilterSummary('5', ' '), 'от 5');
  assert.equal(rangeFilterSummary('', '10'), 'до 10');
  assert.equal(rangeFilterSummary('', ''), '');
});

test('a condition asks for a value unless it is one of the valueless ones', () => {
  assert.equal(conditionNeedsValue('contains', operators, valueless), true);
  assert.equal(conditionNeedsValue('empty', operators, valueless), false);
  assert.equal(conditionNeedsValue('', operators, valueless), false);
});

test('a condition shows its value, or only its name while the value is missing', () => {
  assert.equal(conditionFilterSummary('contains', ' молоко ', operators, valueless), 'содержит молоко');
  assert.equal(conditionFilterSummary('contains', ' ', operators, valueless), 'Содержит');
  assert.equal(conditionFilterSummary('empty', '', operators, valueless), 'Пусто');
  assert.equal(conditionFilterSummary('', 'молоко', operators, valueless), '');
});
