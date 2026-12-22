const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const output = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/screens/admin/tableLayout.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const module_ = { exports: {} };
vm.runInNewContext(output, { module: module_, exports: module_.exports });
const { tableLayout, textWidth } = module_.exports;
const total = (widths) => widths.reduce((sum, width) => sum + width, 0);

const sales = () => tableLayout([
  { header: 'Дата ↓', cells: ['22 дек. 2026 г.', 'Итого'] }, { header: 'Чеки', cells: ['6'] },
  { header: 'Продажи до возвратов', cells: ['8 740,00 с'] }, { header: 'Возвраты', cells: ['0,00 с'] },
  { header: 'Выручка', cells: ['8 740,00 с'] }, { header: 'Себестоимость', cells: ['0,00 с*'] },
  { header: 'Прибыль', cells: ['8 740,00 с*'] }, { header: 'Средний чек', cells: ['1 456,67 с'] }, { header: 'Скидка', cells: ['0,00 с'] },
]);

test('a text is never measured narrower than Inter draws it', () => {
  // Widths measured in the browser with the same font.
  for (const [text, size, drawn] of [['Продажи до возвратов', 14, 161.4], ['22 дек. 2026 г.', 15, 110.2], ['Себестоимость', 14, 110.3], ['8 740,00 с', 15, 79]]) {
    const width = textWidth(text, size);
    assert.ok(width >= drawn && width < drawn + 14, `${text}: ${width}`);
  }
});

test('the sales report fits a 1280 px tablet beside the side menu', () => {
  const layout = sales();
  assert.ok(layout.min <= 1040, String(layout.min));
  const widths = layout.widths(1040);
  assert.equal(total(widths), 1040);
  assert.ok(widths[0] >= textWidth('22 дек. 2026 г.', 15) + 32, 'the date stays on one line');
});

test('a wide screen shares the spare room, a narrow one scrolls at the least width', () => {
  const layout = sales();
  assert.equal(total(layout.widths(1600)), 1600);
  assert.ok(layout.widths(1600).every((width, index) => width >= layout.widths(1040)[index]));
  assert.equal(total(layout.widths(400)), layout.min);
});

test('long names wrap, figures do not', () => {
  const name = 'Салат с хрустящими баклажанами и сыром фета';
  const [wrapped, figure] = tableLayout([{ header: 'Товар', cells: [name], wrap: true }, { header: 'Выручка', cells: ['1 234 567,00 с'] }]).widths(0);
  assert.equal(wrapped, 160 + 32);
  assert.equal(figure, textWidth('1 234 567,00 с', 15) + 32);
  assert.deepEqual([...tableLayout([]).widths(500)], []);
});
