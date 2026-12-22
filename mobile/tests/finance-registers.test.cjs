const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

// PWA FinanceRegister, transaction-report.ts, transaction-workbook.ts, cash-flow-workbook.ts and finance-workbook.ts.
function source(file, modules = {}) {
  const output = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/features/finance/', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(output, { exports: module.exports, TextEncoder, require: (name) => {
    if (!modules[name]) throw new Error('Unexpected dependency: ' + name);
    return modules[name];
  } });
  return module.exports;
}

const format = source('format.ts');
const rules = source('rules.ts', { './format': format });
const flow = source('cash-flow-table.ts', { './format': format });
const report = source('transaction-report.ts', { './format': format, './rules': rules });
const output = source('register-output.ts');
const workbook = source('workbook.ts');
const books = source('report-workbooks.ts', {
  './cash-flow-table': flow, './format': format, './transaction-report': report, './workbook': workbook,
});
const plain = (value) => JSON.parse(JSON.stringify(value));

/** Files of a stored zip, read by its central directory; every checksum is verified. */
function unzip(base64) {
  const bytes = Buffer.from(base64, 'base64');
  const end = bytes.length - 22;
  assert.equal(bytes.readUInt32LE(end), 0x06054b50);
  const files = {};
  let at = bytes.readUInt32LE(end + 16);
  for (let index = 0; index < bytes.readUInt16LE(end + 10); index++) {
    assert.equal(bytes.readUInt32LE(at), 0x02014b50);
    const size = bytes.readUInt32LE(at + 24);
    const nameLength = bytes.readUInt16LE(at + 28);
    const local = bytes.readUInt32LE(at + 42);
    const name = bytes.toString('utf8', at + 46, at + 46 + nameLength);
    const start = local + 30 + bytes.readUInt16LE(local + 26);
    const data = bytes.subarray(start, start + size);
    assert.equal(workbook.crc32(data), bytes.readUInt32LE(at + 16), name);
    files[name] = data.toString('utf8');
    at += 46 + nameLength;
  }
  return files;
}

const accounts = [{ id: 'cash', name: 'Касса', type: 'cash' }, { id: 'bank', name: 'Банк', type: 'noncash' }];
const categories = [
  { id: 'supply', name: 'Закупки', parentId: null, kind: 'expense' }, { id: 'milk', name: 'Молоко', parentId: 'supply', kind: 'expense' },
];
const entry = (id, accountId, kind, amount, day, other = {}) => ({
  id, accountId, kind, amount, occurredAt: day + 'T09:30:00.000Z', createdAt: day + 'T09:30:00.000Z', ...other,
});
const data = { canViewAll: true, accounts, categories, entries: [
  entry('sale', 'cash', 'sale', 500, '2026-12-20', { balanceAfter: 500 }),
  entry('milk', 'cash', 'expense', -120.5, '2026-12-21', { categoryId: 'milk', note: 'Утро', actorName: 'Айгуль' }),
  entry('out', 'cash', 'transfer', -100, '2026-12-22', { counterpartyAccountId: 'bank' }),
  entry('in', 'bank', 'transfer', 100, '2026-12-22', { counterpartyAccountId: 'cash' }),
  entry('gone', 'cash', 'expense', -7, '2026-12-19', { reversedAt: '2026-12-19T10:00:00.000Z' }),
] };
const filters = { scope: '', kind: '', categoryId: '', search: '', sortKey: 'date', ascending: false };

test('the journal shows a transfer once, hides deleted records and totals without transfers', () => {
  const all = report.transactionReport(data, filters);
  assert.deepEqual(plain(all.entries.map(({ id }) => id)), ['out', 'milk', 'sale']);
  assert.equal(all.total, 379.5);
  assert.deepEqual(plain(all.values(data.entries[2])), {
    date: format.financeDateTime(data.entries[2].occurredAt), time: '15:30', dealDate: null, category: 'Переводы', note: '—',
    amount: 100, balance: null, account: 'Касса → Банк', type: 'Перевод', actor: '—',
  });
  // One account: both sides of a transfer count with their sign.
  const bank = report.transactionReport(data, { ...filters, scope: 'bank' });
  assert.deepEqual(plain(bank.entries.map(({ id }) => id)), ['in']);
  assert.equal(bank.total, 100);
  const deleted = report.transactionReport(data, { ...filters, kind: 'reversal' });
  assert.deepEqual([deleted.showDeleted, ...deleted.entries.map(({ id }) => id)], [true, 'gone']);
});

test('the journal finds a parent category, a text and sorts by amount', () => {
  const ids = (next) => plain(report.transactionReport(data, { ...filters, ...next }).entries.map(({ id }) => id));
  assert.deepEqual(ids({ categoryId: 'supply' }), ['milk']);
  assert.deepEqual(ids({ search: 'айгуль' }), ['milk']);
  assert.deepEqual(ids({ search: '21 декабря' }), ['milk']);
  assert.deepEqual(ids({ sortKey: 'amount', ascending: true }), ['milk', 'out', 'sale']);
});

test('register CSV keeps a comma in numbers and quotes texts that look like formulas', () => {
  assert.equal(output.registerCsv([['Дата', 'Сумма'], ['=SUM("A")', -12.5], [null, 3]]),
    '"Дата";"Сумма"\r\n"\'=SUM(""A"")";-12,50\r\n"";3,00');
});

test('register print escapes its texts and formats sums', () => {
  const html = output.registerHtml('Счета <b>', [['Название', 'Баланс'], ['A & B', 1234.5], ['Итого', null]], { caption: 'Все счета' });
  assert.ok(html.includes('<h1>Счета &lt;b&gt;</h1><p>Все счета</p>'));
  assert.ok(html.includes('<thead><tr><th>Название</th><th>Баланс</th></tr></thead>'));
  assert.ok(html.includes('<td>A &amp; B</td><td class="number">1\u00a0234,50</td>'));
  assert.ok(html.includes('<td>Итого</td><td></td>'));
});

test('the transactions workbook is a readable package without the balance for a limited view', () => {
  const columns = [{ key: 'date', label: 'Дата', width: 132 }, { key: 'note', label: 'Комментарий' },
    { key: 'amount', label: 'Сумма', width: 128 }, { key: 'balance', label: 'Баланс', width: 128 }];
  const files = unzip(books.transactionWorkbook({ ...data, canViewAll: false }, { ...filters, search: 'утро' }, columns));
  assert.deepEqual(Object.keys(files), ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels',
    'xl/worksheets/sheet1.xml', 'xl/styles.xml']);
  const sheet = files['xl/worksheets/sheet1.xml'];
  assert.ok(sheet.includes('<cols><col min="1" max="1" width="19" customWidth="1"/><col min="2" max="2" width="20" customWidth="1"/>'));
  assert.ok(sheet.includes('>2026-12-21</t>') && sheet.includes('>Утро</t>'));
  assert.ok(sheet.includes('<c r="C2" s="1"><v>-120.5</v></c>'));
  assert.ok(!sheet.includes('Баланс'));
  assert.ok(files['xl/styles.xml'].includes('<numFmt numFmtId="164" formatCode="#,##0.00"/>'));
  assert.ok(files['xl/workbook.xml'].includes('<sheet name="Транзакции"'));
});

test('workbook texts are escaped and columns go past Z', () => {
  assert.deepEqual([0, 25, 26, 51, 52, 701, 702].map(workbook.columnName), ['A', 'Z', 'AA', 'AZ', 'BA', 'ZZ', 'AAA']);
  const sheet = unzip(workbook.financeWorkbook('A/B', [{ label: '<Статья> & "др."', width: 10 }], [['\u0001=1+1'], [null]]))['xl/worksheets/sheet1.xml'];
  assert.ok(sheet.includes('&lt;Статья&gt; &amp; &quot;др.&quot;'));
  assert.ok(sheet.includes('<t xml:space="preserve">=1+1</t>') && sheet.includes('<row r="3"></row>'));
});

test('cash-flow rows keep every nested article and give percents as a share', () => {
  const snapshot = { opening: 100, closing: 479.5, accountOpening: { cash: 100, bank: 0 },
    days: [{ date: '2026-12-20', net: 500 }, { date: '2026-12-21', net: -120.5 }] };
  const table = flow.buildCashFlowTable(snapshot, accounts, categories, data.entries, '2026-12-01', '2026-12-31');
  const total = table.periods.find(({ key }) => key === 'total');
  const columns = [{ id: 'total', label: 'За период', period: total }, { id: 'cash%', label: 'наличн. %', period: total, type: 'cash', percent: true }];
  const rows = plain(flow.cashFlowRows(table.lines, columns, table.byAccount));
  assert.deepEqual(rows.find(([label]) => label === 'Расходы'), ['Расходы', -120.5, 1]);
  assert.deepEqual(rows.find(([label]) => label === '    Молоко'), ['    Молоко', -120.5, 1]);
  const sheet = unzip(books.cashFlowWorkbook(table.lines, columns, table.byAccount))['xl/worksheets/sheet1.xml'];
  assert.ok(sheet.includes('width="42"') && sheet.includes(' s="1"') && sheet.includes(' s="2"'));
});

test('a whole month is the payroll month, any other range only shows the calculation', () => {
  assert.equal(rules.payrollWholeMonth('2026-11-01', '2026-11-30', '2026-12-22'), true);
  assert.equal(rules.payrollWholeMonth('2026-12-01', '2026-12-22', '2026-12-22'), true);
  assert.equal(rules.payrollWholeMonth('2026-12-01', '2026-12-20', '2026-12-22'), false);
  assert.equal(rules.payrollWholeMonth('2026-11-02', '2026-11-30', '2026-12-22'), false);
  assert.deepEqual(plain(rules.payrollCalendarPeriod('2026-02', undefined, '2026-12-22')), { from: '2026-02-01', to: '2026-02-28' });
  assert.deepEqual(plain(rules.payrollCalendarPeriod('2027-02', undefined, '2026-12-22')), { from: '2026-12-01', to: '2026-12-31' });
});
