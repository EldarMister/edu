const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const ts = require('typescript');

const source = readFileSync(resolve(__dirname, '../src/lib/menu-category-scope.ts'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } });
const helpers = {};
new Function('exports', compiled.outputText)(helpers);

test('nested menu categories keep same-named branches distinct and exclude descendants from the parent picker', () => {
  const tree = [
    { id: 'menu-root:1', name: 'Главный экран' },
    { id: 'bar', name: 'Бар' }, { id: 'cafe', name: 'Кафе' },
    { id: 'bar-coffee', name: 'Кофе', parentId: 'bar', ancestorIds: ['bar'] },
    { id: 'cafe-coffee', name: 'Кофе', parentId: 'cafe', ancestorIds: ['cafe'] },
    { id: 'iced', name: 'Со льдом', parentId: 'bar-coffee', ancestorIds: ['bar','bar-coffee'] },
  ];
  assert.deepEqual(helpers.menuCategoryOptions(tree, { excludeId: 'bar' }).map(({ label }) => label), ['Кафе', 'Кафе / Кофе']);
  assert.equal(helpers.menuCategoryOptions(tree, { includeMain: true })[0].value, 'menu-root:1');
  assert.deepEqual([...helpers.menuCategoryScope(tree, 'bar')], ['bar', 'bar-coffee', 'iced']);
  assert.deepEqual([...helpers.menuCategoryScope(tree, 'iced')], ['iced']);
});

test('the side menu lists only the categories in use, with the ones above them and each parent opening its whole branch', () => {
  const menu = [
    { id: 'menu-root:1', name: 'Главный экран' },
    { id: 'hot', name: 'Горячее', parentId: 'menu-root:1' }, { id: 'coffee', name: 'Кофе', parentId: 'drinks' },
    { id: 'drinks', name: 'Напитки' }, { id: 'tea', name: 'Чай', parentId: 'drinks' }, { id: 'iced', name: 'Со льдом', parentId: 'coffee' },
    { id: 'empty', name: 'Пустая' }, { id: 'lost', name: 'Без родителя', parentId: 'deleted' },
  ];
  const rows = (used) => helpers.menuCategoryTree(menu, used).map(({ id, depth, scope }) => [id, depth, scope.join('+')]);
  assert.deepEqual(rows(['iced', 'hot', 'iced', 'lost']), [
    ['hot', 0, 'hot'], ['drinks', 0, 'drinks+coffee+iced'], ['coffee', 1, 'coffee+iced'], ['iced', 2, 'iced'], ['lost', 0, 'lost'],
  ]);
  assert.deepEqual(rows(['menu-root:1', 'tea']), [['menu-root:1', 0, 'menu-root:1'], ['drinks', 0, 'drinks+tea'], ['tea', 1, 'tea']]);
  assert.deepEqual(rows([]), []);
  assert.deepEqual(rows(['unknown']), []);
});
