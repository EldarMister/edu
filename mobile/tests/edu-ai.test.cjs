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
const {
  aiClock, aiDictated, aiExamples, aiFileSize, aiGreeting, aiNumber, aiParseNumber, aiPercentText, aiPlainText, aiReportCell, aiReportChart, aiReportRows,
  aiRichText, aiShimmer, aiTableWidths, aiTookSeconds, aiUsedPercent, aiVoiceLevel, mixHex, parseAiLink, unitTypeOf,
} = moduleValue.exports;
const plain = (value) => JSON.parse(JSON.stringify(value));

const T = (text, mark) => (mark ? { text, mark } : { text });

test('an answer is headings, paragraphs, lists, quotes and rules (PWA AiRichText)', () => {
  const blocks = plain(aiRichText('## **Итог**\r\nВыручка **12 000** сом\n---\n- Плов\n  - порция 250 г\n  продолжение\n- Лагман\n> Проверьте `остатки`\n\nГотово'));
  assert.deepEqual(blocks, [
    { type: 'heading', parts: [T('Итог')] },
    { type: 'p', parts: [T('Выручка '), T('12 000', 'bold'), T(' сом')] },
    { type: 'rule' },
    { type: 'list', items: [{ parts: [T('Плов продолжение')], nested: [[T('порция 250 г')]] }, { parts: [T('Лагман')], nested: [] }] },
    { type: 'quote', parts: [T('Проверьте '), T('остатки', 'code')] },
    { type: 'p', parts: [T('Готово')] },
  ]);
});

test('a numbered list keeps its numbering over empty lines and takes bullets under its items', () => {
  const [list, ...rest] = plain(aiRichText('3. Первое\n   - деталь\n\n4. Второе\n\nДальше'));
  assert.equal(list.start, 3);
  assert.deepEqual(list.items, [{ parts: [T('Первое')], nested: [[T('деталь')]] }, { parts: [T('Второе')], nested: [] }]);
  assert.deepEqual(rest, [{ type: 'p', parts: [T('Дальше')] }]);
});

test('a table aligns its number columns and fills missing cells; code stays as it is', () => {
  const [table, code] = plain(aiRichText('| Блюдо | Выручка | Доля |\n|---|---:|---|\n| Плов | 12 500 сом | **34,5%** |\n| Чай | — |\n\n```\n**a** | b\n  c\n```'));
  assert.equal(table.type, 'table');
  assert.deepEqual(table.head, [[T('Блюдо')], [T('Выручка')], [T('Доля')]]);
  assert.deepEqual(table.numeric, [false, true, true]);
  assert.deepEqual(table.rows[0][2], [T('34,5%', 'bold')]);
  assert.deepEqual(table.rows[1], [[T('Чай')], [T('—')], []]);
  assert.deepEqual(code, { type: 'code', text: '**a** | b\n  c' });
  const widths = plain(aiTableWidths(['Блюдо', 'Выручка'], [['Плов праздничный с говядиной и нутом', '12 500 сом']], [false, true]));
  assert.ok(widths[0] >= 150 && widths[0] <= 256);
  assert.equal(widths[1], 96);
});

test('a link in an answer leaves only its text: the address is never opened', () => {
  assert.deepEqual(plain(aiRichText('Откройте [отчёт](https://example.com/x) сейчас')), [{ type: 'p', parts: [T('Откройте '), T('отчёт'), T(' сейчас')] }]);
  assert.deepEqual(plain(aiRichText('<b>x</b>')), [{ type: 'p', parts: [T('<b>x</b>')] }]);
});

const report = (change = {}) => ({
  title: 'Выручка', period: '1–3 декабря', currency: 'сом', columns: [{ key: 'day', label: 'День', kind: 'date' }, { key: 'sum', label: 'Сумма', kind: 'money' }],
  rows: [{ day: '2026-12-01', sum: '100.00' }, { day: '2026-12-02', sum: 250 }], ...change,
});

test('an answer is copied without marks, its reports as tab separated tables', () => {
  const text = aiPlainText({ text: '## Итог\n**Плов** лучше', blocks: [{ type: 'report', report: report() }, { type: 'choices', options: ['Да'] }] }, (key) => key);
  assert.equal(text, 'Итог\nПлов лучше\n\nВыручка · 1–3 декабря\nДень\tСумма\n01.12.2026\t100\n02.12.2026\t250');
});

test('a report draws a line for days, rows for long names, columns for short ones and nothing for one point', () => {
  const chart = { type: 'line', x: 'day', y: 'sum' };
  const line = plain(aiReportChart(report({ chart })));
  assert.equal(line.kind, 'trend');
  assert.equal(line.valueKind, 'money');
  assert.deepEqual(line.points, [{ label: '01.12', value: 100 }, { label: '02.12', value: 250 }]);
  const names = (first, sum = 5) => ({ chart: { type: 'bar', x: 'name', y: 'sum' }, columns: [{ key: 'name', label: 'Блюдо', kind: 'text' }, { key: 'sum', label: 'Сумма', kind: 'money' }],
    rows: [{ name: first, sum }, { name: 'Чай', sum: 2 }] });
  assert.equal(aiReportChart(names('Плов праздничный')).kind, 'rank');
  assert.equal(aiReportChart(names('Плов')).kind, 'columns');
  assert.equal(aiReportChart(names('Плов', -5)).kind, 'trend');
  assert.equal(aiReportChart(report()), null);
  assert.equal(aiReportChart(report({ chart: { type: 'line', x: 'day', y: 'no' } })), null);
  assert.equal(aiReportChart({ ...report({ chart }), rows: [{ day: '2026-12-01', sum: 1 }, { day: '2026-12-02', sum: 'x' }] }), null);
});

test('a long report shows ten rows until it is opened; two or three more are not folded', () => {
  const rows = (count) => Array.from({ length: count }, (_, index) => index);
  assert.equal(aiReportRows(rows(13), false).length, 13);
  assert.equal(aiReportRows(rows(14), false).length, 10);
  assert.equal(aiReportRows(rows(14), true).length, 14);
});

test('the limit is a percentage: 100% only when it is spent, «<1%» for the first answers', () => {
  assert.equal(aiPercentText(0), '0%');
  assert.equal(aiPercentText(0.04), '<1%');
  assert.equal(aiPercentText(99.9), '99%');
  assert.equal(aiPercentText(100), '100%');
  assert.equal(aiUsedPercent({ usedPercent: 12.5, used: 90, limit: 100 }), 12.5);
  // A server of the previous version reports numbers only.
  assert.equal(aiUsedPercent({ used: 30, limit: 200 }), 15);
  assert.equal(aiUsedPercent({ used: 250, limit: 200 }), 100);
  assert.equal(aiUsedPercent({ used: 3, limit: 0 }), 0);
});

test('the home page greets by the hour and offers what the person may ask', () => {
  assert.deepEqual([4, 5, 11, 12, 17, 18, 23].map(aiGreeting), ['Добрый вечер', 'Доброе утро', 'Доброе утро', 'Добрый день', 'Добрый день', 'Добрый вечер', 'Добрый вечер']);
  assert.deepEqual(plain(aiExamples({ reportSales: true })), ['Кто из официантов продаёт лучше?']);
  assert.equal(aiExamples({}).length, 0);
  assert.equal(aiExamples({ financeRead: true, reportSales: true, reportOrders: true, reportStock: true, recipeContent: true }).length, 4);
});

test('dictated text goes on from the draft within the message limit', () => {
  assert.equal(aiDictated('', 'покажи выручку', 100), 'покажи выручку');
  assert.equal(aiDictated('Привет,  ', 'покажи', 100), 'Привет, покажи');
  assert.equal(aiDictated('12345', '6789', 7), '12345 6');
});

test('the recording shows its time and a level between 0 and 1', () => {
  assert.equal(aiClock(0), '0:00');
  assert.equal(aiClock(67), '1:07');
  assert.equal(aiVoiceLevel(undefined, 5), 0);
  assert.equal(aiVoiceLevel(-Infinity, 5), 0);
  assert.equal(aiVoiceLevel(0, 5), 1);
  assert.ok(Math.abs(aiVoiceLevel(-40, 5) - 0.05) < 1e-9);
  assert.equal(aiTookSeconds(300), 1);
  assert.equal(aiTookSeconds(12_400), 12);
  assert.equal(aiTookSeconds(null), null);
});

test('the light of the running status starts left of the text, passes it and leaves', () => {
  assert.equal(aiShimmer(0.5, 0), 0);
  assert.equal(aiShimmer(0, 0.4 / 3), 1);
  assert.ok(Math.abs(aiShimmer(0.5, 0.4) - 1) < 1e-9);
  assert.equal(aiShimmer(0.5, 0.99), 0);
  assert.equal(mixHex('#000000', '#FFFFFF', 0.5), '#808080');
  assert.equal(mixHex('#102030', '#FFFFFF', 0), '#102030');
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
  assert.equal(aiReportCell('2026-12-20', 'date'), '20.12.2026');
  assert.equal(aiReportCell('2026-12-20 10:05:33', 'date'), '20.12.2026 10:05');
  assert.equal(aiReportCell('Плов', 'text'), 'Плов');
  assert.equal(aiNumber(1234.5).replace(/\s/g, ' '), '1 234,5');
  assert.equal(aiNumber('abc'), '—');
});

test('attachment sizes and typed numbers follow the PWA', () => {
  assert.equal(aiFileSize(300), '1 КБ');
  assert.equal(aiFileSize(1.5 * 1024 * 1024), '1,5 МБ');
  assert.deepEqual(plain(aiParseNumber('12,5 кг')), { text: '12,5', value: 12.5 });
  assert.deepEqual(plain(aiParseNumber('')), { text: '', value: null });
  assert.equal(aiParseNumber('0,').value, 0);
  assert.equal(unitTypeOf('ml'), 'volume');
});
