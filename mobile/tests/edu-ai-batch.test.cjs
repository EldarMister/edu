const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const output = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/screens/admin/ai/aiBatch.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const moduleValue = { exports: {} };
vm.runInNewContext(output, { module: moduleValue, exports: moduleValue.exports });
const {
  aiAbilities, aiAttachLabel, aiCanAttach, aiCanUse, aiFilesProblem, aiFileTypes, aiInsightWidth, aiMostFiles, aiUploadParts,
  bulkNeedsLook, financeKindChange, financeNeedsLook, importCategoryName, importIncludeAll, importNeedsLook, patchRow, sameData,
} = moduleValue.exports;
const plain = (value) => JSON.parse(JSON.stringify(value));

const CARDS = ['menu_import', 'menu_bulk', 'recipe_batch', 'finance_batch'];
const LIMITS = { maxFileMb: 10, maxFiles: 2, maxFilesPerMessage: 6, maxMessageChars: 4000 };

test('an ability is offered only with its rights and with a card this server knows', () => {
  const status = { capabilities: { menuWrite: true, financeRead: true }, cards: ['menu_import'] };
  const groups = plain(aiAbilities(status));
  assert.deepEqual(groups.map(({ title }) => title), ['Меню', 'Финансы', 'Память']);
  assert.deepEqual(groups[0].items.map(({ text }) => text), ['Добавь блюда из этого меню и распредели по категориям']);
  assert.equal(groups[0].items[0].attach, true);
  assert.deepEqual(groups[1].items.map(({ text }) => text), ['Покажи все транзакции за сегодня']);
  // The previous server names no cards: nothing that needs one is offered.
  assert.equal(aiCanUse({ capabilities: { menuWrite: true } }, { needs: ['menuWrite'], card: 'menu_import' }), false);
  assert.equal(aiCanUse({ capabilities: { menuWrite: true } }, { needs: ['menuWrite'] }), true);
  const all = { menuWrite: true, recipeWrite: true, recipeContent: true, invoiceImport: true, reportStock: true, financeWrite: true, financeRead: true, reportSales: true, reportOrders: true, reportFoodCost: true };
  assert.equal(aiAbilities({ capabilities: all, cards: CARDS }).reduce((sum, { items }) => sum + items.length, 0), 16);
});

test('attachments follow the server: what is taken, how many and how big', () => {
  assert.deepEqual(plain(aiFileTypes(undefined)), ['application/pdf', 'image/jpeg', 'image/png']);
  assert.deepEqual(plain(aiFileTypes(['.pdf', '.jpg', '.jpeg', '.png', '.xlsx', '.xls', '.csv'])), ['application/pdf', 'image/jpeg', 'image/png',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel', 'text/csv', 'text/comma-separated-values']);
  // An extension this app does not know opens all files; photos can still be taken with the camera.
  assert.deepEqual(plain(aiFileTypes(['.pdf', '.docx'])), ['image/*', '*/*']);

  assert.equal(aiCanAttach({ capabilities: { invoiceImport: true } }), true);
  assert.equal(aiCanAttach({ capabilities: { invoiceImport: true }, attachments: [] }), false);
  assert.equal(aiCanAttach({ capabilities: { menuWrite: true }, attachments: ['.jpg'] }), true);
  assert.equal(aiAttachLabel(undefined), 'Прикрепить фото или PDF накладной');
  assert.equal(aiAttachLabel({ attachments: ['.jpg'] }), 'Прикрепить фото, PDF или таблицу');

  const old = { maxFileMb: 10, maxFiles: 2, maxMessageChars: 4000 };
  assert.equal(aiMostFiles(old), 2);
  assert.equal(aiMostFiles(LIMITS), 6);
  const files = (count, size = 1000) => Array.from({ length: count }, () => ({ size }));
  assert.equal(aiFilesProblem(files(6), 0, LIMITS), null);
  assert.equal(aiFilesProblem(files(5), 2, LIMITS), 'count');
  assert.equal(aiFilesProblem(files(3), 0, old), 'count');
  assert.equal(aiFilesProblem(files(1, 10 * 1024 * 1024), 0, LIMITS), null);
  assert.equal(aiFilesProblem(files(1, 10 * 1024 * 1024 + 1), 0, LIMITS), 'size');
  assert.equal(aiFilesProblem([{ size: null }], 0, LIMITS), null);
});

test('pages of a menu are uploaded in parts of maxFiles, in their order', () => {
  assert.deepEqual(plain(aiUploadParts([1, 2, 3, 4, 5], 2)), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(plain(aiUploadParts([1], 2)), [[1]]);
  assert.deepEqual(plain(aiUploadParts([], 2)), []);
  assert.deepEqual(plain(aiUploadParts([1, 2], 0)), [[1], [2]]);
});

test('hints stand in as many columns of 300 as fit, not more than there are hints', () => {
  assert.equal(aiInsightWidth(366, 3), 366);
  assert.equal(aiInsightWidth(608, 3), 300);
  assert.equal(aiInsightWidth(760, 4), 376);
  assert.equal(aiInsightWidth(760, 1), 760);
  assert.equal(aiInsightWidth(280, 2), 280);
});

const importRow = (key, categoryKey, change = {}) => ({ key, categoryKey, include: true, type: 'dish', name: key, description: '', price: 100, variants: [], page: 1, unclear: false, ...change });
const importView = (key, change = {}) => ({ key, action: 'create', problem: null, hint: null, was: null, ...change });

test('a menu from a photo: positions already on the menu are never taken by «Отметить все»', () => {
  const payload = { rows: [importRow('a', 'k1'), importRow('b', 'k1', { include: false }), importRow('c', 'k2', { include: false }), importRow('d', 'k2')], categories: [] };
  const views = new Map([importView('a'), importView('b', { action: 'same' }), importView('c', { action: 'price' }), importView('d')].map((view) => [view.key, view]));
  const marks = (next) => next.rows.map(({ include }) => include);
  assert.deepEqual(marks(importIncludeAll(payload, views, true)), [true, false, true, true]);
  assert.deepEqual(marks(importIncludeAll(payload, views, false)), [false, false, false, false]);
  assert.deepEqual(marks(importIncludeAll(payload, views, true, 'k1')), [true, false, false, true]);
  assert.deepEqual(marks(payload), [true, false, false, true]);
});

test('a menu from a photo: the rows to look at and the name of a section', () => {
  assert.equal(importNeedsLook(importRow('a', 'k'), importView('a')), false);
  assert.equal(importNeedsLook(importRow('a', 'k', { unclear: true }), importView('a')), true);
  assert.equal(importNeedsLook(importRow('a', 'k'), importView('a', { problem: 'Укажите цену' })), true);
  assert.equal(importNeedsLook(importRow('a', 'k'), importView('a', { hint: 'Похоже на «Плов»' })), true);
  assert.equal(importNeedsLook(importRow('a', 'k', { unclear: true }), importView('a', { action: 'same' })), false);

  const preview = { categories: [{ key: 'k', isNew: false, name: 'Напитки' }], options: { categories: [{ id: 'c1', name: 'Горячие напитки' }], stations: [] } };
  assert.equal(importCategoryName({ key: 'k', name: 'НАПИТКИ', categoryId: null, station: null }, preview), 'НАПИТКИ');
  assert.equal(importCategoryName({ key: 'k', name: 'НАПИТКИ', categoryId: 'c1', station: null }, preview), 'Горячие напитки');
  // The chosen category is no longer in the list: the name the server gave stays.
  assert.equal(importCategoryName({ key: 'k', name: 'НАПИТКИ', categoryId: 'gone', station: null }, preview), 'Напитки');
});

test('bulk changes and financial operations: the rows to look at', () => {
  assert.equal(bulkNeedsLook({ include: true }, { problem: null }), false);
  assert.equal(bulkNeedsLook({ include: false }, { problem: null }), true);
  assert.equal(bulkNeedsLook({ include: true }, { problem: 'Блюдо удалено' }), true);
  const row = { key: '1', include: true, kind: 'expense', amount: 500, date: '2026-12-24', categoryId: 'rent', note: '' };
  assert.equal(financeNeedsLook(row, { key: '1', problem: null, repeated: false }), false);
  assert.equal(financeNeedsLook(row, { key: '1', problem: null, repeated: true }), true);
  assert.equal(financeNeedsLook({ ...row, categoryId: null }, { key: '1', problem: null, repeated: false }), true);
});

test('changing the kind of an operation drops a category of the other kind only', () => {
  const categories = [{ id: 'rent', name: 'Аренда', kind: 'expense' }, { id: 'other', name: 'Прочее', kind: 'both' }];
  const row = { key: '1', include: true, kind: 'expense', amount: 500, date: null, categoryId: 'rent', note: '' };
  assert.deepEqual(plain(financeKindChange(row, 'income', categories)), { kind: 'income', categoryId: null });
  assert.deepEqual(plain(financeKindChange({ ...row, categoryId: 'other' }, 'income', categories)), { kind: 'income' });
  assert.deepEqual(plain(financeKindChange({ ...row, categoryId: null }, 'income', categories)), { kind: 'income' });
});

test('a changed row is new, the others stay the same objects; the same data are not drawn again', () => {
  const rows = [{ key: 'a', price: 1 }, { key: 'b', price: 2 }];
  const next = patchRow(rows, 'b', { price: 3 });
  assert.equal(next[0], rows[0]);
  assert.deepEqual(plain(next[1]), { key: 'b', price: 3 });
  assert.equal(rows[1].price, 2);
  assert.equal(sameData(rows, plain(rows)), true);
  assert.equal(sameData(rows, next), false);
  assert.equal(sameData(undefined, undefined), true);
  assert.equal(sameData(undefined, rows[0]), false);
});
