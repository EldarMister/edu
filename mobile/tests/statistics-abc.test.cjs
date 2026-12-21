const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(file, dependencies = {}) {
  const output = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(output, { module, exports: module.exports, require: (name) => {
    if (name in dependencies) return dependencies[name];
    throw new Error('Unexpected dependency: ' + name);
  } });
  return module.exports;
}

const calendar = load('src/utils/calendarDate.ts');
const reportPeriod = load('src/screens/admin/reportPeriod.ts', { '@/utils/calendarDate': calendar });
const period = load('src/screens/admin/statsPeriod.ts', { './reportPeriod': reportPeriod });
const abc = load('src/screens/admin/statisticsAbc.ts');
const plain = (value) => JSON.parse(JSON.stringify(value));

const row = (name, dishId, profit = { value: 50, share: 40, class: 'A', partial: false }) => ({
  id: name, dishId, name,
  quantity: { value: 3, share: 12.5, class: 'B' },
  revenue: { value: 1234.5, share: 60, class: 'A' },
  profit,
});

test('ABC opens from the same day of the previous month, clamped to its length', () => {
  assert.equal(period.previousCalendarMonth('2026-12-21'), '2026-11-21');
  assert.equal(period.previousCalendarMonth('2026-03-31'), '2026-02-28');
  assert.equal(period.previousCalendarMonth('2026-01-15'), '2025-12-15');
});

test('a report opens with its own default until a period is chosen, then every report shares it', () => {
  assert.deepEqual(plain(period.resolveStatsPeriod({}, 'week', '2026-12-21')),
    { preset: 'week', range: { dateFrom: '2026-12-15', dateTo: '2026-12-21' } });
  assert.deepEqual(plain(period.resolveStatsPeriod({}, 'custom', '2026-12-21', period.previousCalendarMonth)),
    { preset: 'custom', range: { dateFrom: '2026-11-21', dateTo: '2026-12-21' } });
  assert.deepEqual(plain(period.resolveStatsPeriod({ preset: 'all' }, 'custom', '2026-12-21', period.previousCalendarMonth)),
    { preset: 'all', range: {} });
  assert.deepEqual(plain(period.resolveStatsPeriod({ preset: 'custom', from: '2026-12-01', to: '2026-12-05' }, 'week', '2026-12-21')),
    { preset: 'custom', range: { dateFrom: '2026-12-01', dateTo: '2026-12-05' } });
  // A custom period without days starts 30 days back, as the PWA's useListPeriod.
  assert.deepEqual(plain(period.resolveStatsPeriod({ preset: 'custom' }, 'week', '2026-12-21')),
    { preset: 'custom', range: { dateFrom: '2026-11-22', dateTo: '2026-12-21' } });
});

test('the profit columns are shown only with cost access', () => {
  assert.equal(abc.abcColumns(true).length, 9);
  assert.deepEqual(plain(abc.abcColumns(false).map(({ metric }) => metric)), ['quantity', 'quantity', 'revenue', 'revenue', 'quantity', 'revenue']);
});

test('cells read as in the PWA: pieces, shares, money, classes and — for unknown values', () => {
  const [sales, salesShare, revenue, , profit, profitShare, salesClass] = abc.ABC_COLUMNS;
  const item = row('Лагман', 'dish-1', { value: 50, share: null, class: null, partial: true });
  assert.equal(abc.abcCellText(item, sales, 'шт.').replace(/\s/g, ' '), '3,00 шт.');
  assert.equal(abc.abcCellText(item, salesShare, 'шт.'), '12,50%');
  assert.equal(abc.abcCellText(item, revenue, 'шт.').replace(/\s/g, ' '), '1 234,50 с');
  assert.equal(abc.abcCellText(item, profitShare, 'шт.'), '—');
  assert.equal(abc.abcCellText(item, salesClass, 'шт.'), 'B');
  assert.equal(abc.abcIsPartial(item, profit), true);
  assert.equal(abc.abcIsPartial(item, profitShare), false);
  assert.equal(abc.abcCellText(row('Чай', null, null), profit, 'шт.'), '—');
});

test('the search keeps each row at its place in the server list', () => {
  const rows = [row('Лагман', 'a'), row('Чай зелёный', 'b'), row('Плов', 'c'), row('чай чёрный', null)];
  assert.deepEqual(plain(abc.abcRows(rows, ' ЧАЙ ').map(({ row: item, position }) => [item.name, position])),
    [['Чай зелёный', 2], ['чай чёрный', 4]]);
  assert.equal(abc.abcRows(rows, '').length, 4);
});

test('the printed caption names the period, the waiter and the category', () => {
  const data = { range: { from: '2026-11-21', to: '2026-12-21' }, access: { costs: true }, rows: [],
    filters: { waiters: [{ id: 'w', name: 'Айбек' }], categories: [{ id: 'c', name: 'Супы' }] } };
  assert.equal(abc.abcPrintCaption(data, 'w', 'c', 'Всё время'), '21 нояб. 2026 г. — 21 дек. 2026 г. · Айбек · Супы');
  assert.equal(abc.abcPrintCaption({ ...data, range: { from: '2026-12-21', to: '2026-12-21' } }, '', '', 'Всё время'), '21 дек. 2026 г.');
  assert.equal(abc.abcPrintCaption({ ...data, range: { from: null, to: '2026-12-21' } }, '', 'c', 'Всё время'), 'Всё время · Супы');
});

test('every report is its own menu item, in the PWA order; «Чеки» needs the orders section', () => {
  const navigation = load('src/navigation/adminWorkspaceNavigation.ts');
  assert.deepEqual(plain(navigation.statisticsEntries(true).map(({ label }) => label)),
    ['Обзор', 'Продажи', 'Сотрудники', 'Категории', 'Товары', 'ABC-анализ', 'Чеки', 'Оплаты', 'Налоги']);
  assert.equal(navigation.statisticsEntries(false).some(({ key }) => key === 'receipts'), false);
  assert.equal(navigation.statisticsTitle('sales'), 'Статистика продаж');
  assert.equal(navigation.statisticsTitle('abc'), 'ABC');
  assert.equal(navigation.statisticsTitle('payments'), 'Оплаты');
  assert.equal(navigation.statisticsTitle('receipts'), 'Чеки');
});

test('the tax report names the «без налога» and summary lines, sums exactly and captions the print', () => {
  const balance = load('src/utils/warehouseBalance.ts');
  const taxes = { TAX_REPORT_LABELS: { fiscal: 'Продажи с фискальным чеком', reversal: 'Все возвраты', fiscalReversal: 'Возвраты с чеком ККМ' },
    TAX_TYPE_LABELS: { vat: 'Добавленная стоимость', turnover: 'С оборота' } };
  const report = load('src/screens/admin/taxReport.ts', { '@/services/api/taxes': taxes, '@/utils/warehouseBalance': balance,
    './statisticsAbc': abc });
  const rows = [
    { taxId: 't', name: 'НДС', rate: 12, type: 'vat', kind: 'fiscal', operation: 'fiscal', salesAmount: '0.10', amount: '0.01' },
    { taxId: null, name: 'Без налога', rate: null, type: null, kind: 'all', operation: null, salesAmount: '0.20', amount: '0.00' },
    { taxId: 't2', name: 'НсП', rate: '0.5', type: 'turnover', kind: 'reversal', operation: 'fiscalReversal', salesAmount: '-0.10', amount: '0.02' },
  ];
  const cells = rows.map((row) => plain(report.taxReportCells(row)).slice(0, 4));
  assert.deepEqual(cells, [['НДС', '12%', 'Добавленная стоимость', 'Продажи с фискальным чеком'],
    ['Без налога', '—', '—', 'Все операции'], ['НсП', '0,5%', 'С оборота', 'Возвраты с чеком ККМ']]);
  assert.deepEqual(plain(report.taxReportTotals(rows)).map((value) => value.replace(/\s/g, ' ')), ['0,20 с', '0,03 с']);
  assert.equal(report.taxReportTotals([]), undefined);
  assert.equal(report.taxReportCaption('2026-12-15', '2026-12-21', 'fiscal', 'НДС'),
    '15 дек. 2026 г. — 21 дек. 2026 г. · Продажи с фискальным чеком · Поиск «НДС»');
  assert.equal(report.taxReportCaption(undefined, undefined, '', ''), 'За всё время · Все операции');
});
