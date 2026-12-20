const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const output = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/utils/eduAi.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const moduleValue = { exports: {} };
vm.runInNewContext(output, { module: moduleValue, exports: moduleValue.exports });
const { aiFileSize, aiNumber, aiParseNumber, aiReportCell, aiRichText, aiUsageShare, parseAiLink, unitTypeOf } = moduleValue.exports;
const plain = (value) => JSON.parse(JSON.stringify(value));

test('answer text keeps paragraphs, lists and bold, and drops heading marks (PWA RichText)', () => {
  const blocks = plain(aiRichText('## Итог\nВыручка **12 000** сом\n- Плов\n2) Лагман\n\nГотово'));
  assert.deepEqual(blocks, [
    { type: 'p', parts: [{ text: 'Итог', bold: false }] },
    { type: 'p', parts: [{ text: 'Выручка ', bold: false }, { text: '12 000', bold: true }, { text: ' сом', bold: false }] },
    { type: 'list', items: [[{ text: 'Плов', bold: false }], [{ text: 'Лагман', bold: false }]] },
    { type: 'p', parts: [{ text: 'Готово', bold: false }] },
  ]);
});

test('assistant links open sections of this workspace with their view and record', () => {
  const link = plain(parseAiLink('?section=warehouse&view=supplies&editor=purchase&id=4f1c'));
  assert.equal(link.section, 'warehouse');
  assert.equal(link.view, 'supplies');
  assert.equal(link.editor, 'purchase');
  assert.equal(link.id, '4f1c');
  assert.deepEqual(plain(parseAiLink('?section=finance')), { section: 'finance', view: null, editor: null, id: null, params: { section: 'finance' } });
  assert.equal(parseAiLink('?section=stats&view=sales&statsFrom=2026-12-01').params.statsFrom, '2026-12-01');
});

test('report cells show «—» for missing data and format money, amounts, percents and dates', () => {
  assert.equal(aiReportCell(null, 'money'), '—');
  assert.equal(aiReportCell('', 'text'), '—');
  assert.equal(aiReportCell(0, 'money'), '0');
  assert.equal(aiReportCell('660.00', 'money'), '660');
  assert.equal(aiReportCell(12.345, 'percent'), '12,3%');
  assert.equal(aiReportCell('2026-12-20T10:00:00Z', 'date'), '20.12.2026');
  assert.equal(aiReportCell('Плов', 'text'), 'Плов');
  assert.equal(aiNumber(1234.5).replace(/\s/g, ' '), '1 234,5');
  assert.equal(aiNumber('abc'), '—');
});

test('attachment sizes, typed numbers and the usage meter follow the PWA', () => {
  assert.equal(aiFileSize(300), '1 КБ');
  assert.equal(aiFileSize(1.5 * 1024 * 1024), '1,5 МБ');
  assert.deepEqual(plain(aiParseNumber('12,5 кг')), { text: '12,5', value: 12.5 });
  assert.deepEqual(plain(aiParseNumber('')), { text: '', value: null });
  assert.equal(aiParseNumber('0,').value, 0);
  assert.equal(aiUsageShare(30, 200), 15);
  assert.equal(aiUsageShare(250, 200), 100);
  assert.equal(aiUsageShare(3, 0), 0);
  assert.equal(unitTypeOf('ml'), 'volume');
});
