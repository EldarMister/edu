const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');
const XLSX = require('xlsx');

test('cash flow downloads a numeric XLSX for the selected accounts, months and optional percentages', async () => {
  const { createServer } = await import('vite');
  const vite = await createServer({ root: path.resolve(__dirname, '..'), configFile: false,
    server: { middlewareMode: true, watch: null }, appType: 'custom', logLevel: 'silent' });
  try {
    const { buildCashFlowTable } = await vite.ssrLoadModule('/src/features/admin/pages/finance/cash-flow-table.ts');
    const { cashFlowWorkbook } = await vite.ssrLoadModule('/src/features/admin/pages/finance/cash-flow-workbook.ts');
    const from = '2026-10-01', to = '2026-12-05';
    const accounts = [{ id: 'test', name: 'EDU QA', type: 'noncash' }];
    const categories = [{ id: 'qa', name: '=QA' }];
    const movement = { occurredAt: '2026-12-05T07:00:00Z', categoryId: 'qa', accountId: 'test', note: 'QA' };
    const entries = [
      { ...movement, id: 'deposit', kind: 'income', amount: 125 },
      { ...movement, id: 'payment', kind: 'expense', amount: -35 },
      { ...movement, id: 'excluded', kind: 'income', amount: 900, accountId: 'other' },
    ];
    const flow = { opening: 0, closing: 90, accountOpening: { test: 0 }, days: [{ date: to, net: 90 }] };
    const { periods, lines, byAccount } = buildCashFlowTable(flow, accounts, categories, entries, from, to);
    const columns = periods.map((period) => ({ id: period.key, label: period.label, period }));
    const sheet = async (cols) => {
      const blob = cashFlowWorkbook(lines, cols, byAccount);
      const book = XLSX.read(await blob.arrayBuffer(), { type: 'array', cellNF: true });
      assert.deepEqual(book.SheetNames, ['Движение денег']);
      return book.Sheets[book.SheetNames[0]];
    };
    const standard = await sheet(columns);
    assert.equal(standard['!ref'], 'A1:E10');
    const matches = Object.keys(standard).filter((address) => /^A\d+$/.test(address) && standard[address].v.trim() === '=QA');
    assert.equal(matches.length, 2);
    for (const [index, address] of matches.entries()) {
      const row = address.slice(1);
      const cells = ['B', 'C', 'D', 'E'].map((letter) => standard[letter + row]);
      assert.equal(standard[address].t, 's');
      assert.equal(standard[address].f, undefined);
      assert.deepEqual(cells.map(({ t }) => t), ['n', 'n', 'n', 'n']);
      assert.deepEqual(cells.map(({ v }) => v), index ? [0, 0, -35, -35] : [0, 0, 125, 125]);
    }
    const [october, , december, total] = columns;
    const custom = await sheet([
      december, { ...december, label: 'Карта %', type: 'noncash', percent: true },
      { ...december, label: 'Наличные %', type: 'cash', percent: true },
      { ...october, label: 'Октябрь %', type: 'noncash', percent: true }, total,
    ]);
    const row = matches[0].slice(1);
    assert.equal(custom.B1.v, 'Декабрь');
    assert.deepEqual([custom['C' + row].t, custom['C' + row].v, custom['C' + row].z], ['n', 1, '0.00%']);
    assert.equal(custom['D' + row].v, 0);
    assert.equal(custom['E' + row], undefined);
    assert.equal(custom['F' + row].v, 125);
  } finally {
    await vite.close();
  }
});
