const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');
const XLSX = require('xlsx');

test('transaction XLSX matches the filtered register, preserves numeric amounts and has no synthetic total', async () => {
  const { createServer } = await import('vite');
  const vite = await createServer({ root: path.resolve(__dirname, '..'), configFile: false,
    server: { middlewareMode: true, watch: null }, appType: 'custom', logLevel: 'silent' });
  try {
    const { transactionWorkbook } = await vite.ssrLoadModule('/src/features/admin/pages/finance/transaction-workbook.ts');
    const cols = [['date','Дата'], ['category','Категория'], ['note','Комментарий'], ['amount','Сумма'], ['account','Счёт']]
      .map(([key, label]) => ({ key, label }));
    const settings = { scope: '', kind: '', search: 'EDU QA', categoryId: '', transactionSortKey: 'amount', ascending: true };
    const base = { occurredAt: '2026-12-04T20:01:00Z', categoryId: 'child', accountId: 'qa' };
    const amounts = [-35, 125, -47.25, 47.25];
    const visible = amounts.map((amount, i) => ({ ...base, id: 'qa' + i, note: 'EDU QA ' + i,
      kind: amount < 0 ? 'expense' : 'income', amount, dealDate: i === 2 ? '2026-11-30T00:00:00.000Z' : null }));
    const data = { canViewAll: true, accounts: [{ id: 'qa', name: 'Касса' }],
      categories: [{ id: 'parent', name: 'Группа' }, { id: 'child', parentId: 'parent', name: 'Категория' }],
      entries: [...Array.from({ length: 350 }, (_, i) => ({ ...base, id: 'normal' + i, kind: 'income', amount: 6 })), ...visible] };
    const sheet = async (filters, columns, snapshot = data) => {
      const blob = transactionWorkbook(snapshot, filters, columns);
      const book = XLSX.read(await blob.arrayBuffer(), { type: 'array', cellNF: true });
      assert.deepEqual(book.SheetNames, ['Транзакции']);
      return book.Sheets[book.SheetNames[0]];
    };
    const filtered = await sheet({ ...settings, categoryId: 'parent' }, cols);
    assert.equal(filtered['!ref'], 'A1:E5');
    assert.equal(filtered.A2.t, 's');
    assert.equal(filtered.A2.v, '2026-12-05');
    assert.deepEqual([2, 3, 4, 5].map((r) => filtered['D' + r].v), [-47.25, -35, 47.25, 125]);
    assert.equal(filtered.D5.t, 'n');
    assert.equal(filtered.D5.z, '#,##0.00');
    assert.equal([2, 3, 4, 5].reduce((sum, r) => sum + filtered['D' + r].v, 0), 90);
    const all = await sheet({ ...settings, search: '', ascending: false }, cols);
    assert.equal(all['!ref'], 'A1:E355');
    assert.equal(all.D2.v, 125);
    assert.equal(all.D355.v, -47.25);
    const narrow = await sheet({ ...settings, scope: 'qa', kind: 'expense' },
      [cols[3], { key: 'balance', label: 'Баланс' }, cols[2]], { ...data, canViewAll: false });
    assert.equal(narrow['!ref'], 'A1:B3');
    assert.deepEqual([narrow.A1.v, narrow.B1.v, narrow.A2.v, narrow.A3.v], ['Сумма', 'Комментарий', -47.25, -35]);
    const dates = await sheet({ ...settings, scope: 'qa', kind: 'expense' },
      [cols[0], { key: 'dealDate', label: 'Дата сделки' }, { key: 'balance', label: 'Баланс' }, cols[3]],
      { ...data, canViewAll: false });
    assert.deepEqual([dates.A1.v, dates.B1.v, dates.C1.v], ['Дата', 'Дата сделки', 'Сумма']);
    assert.deepEqual([dates.A2.v, dates.B2.v, dates.C2.v], ['2026-12-05', '2026-11-30', -47.25]);
    assert.equal(dates.B2.t, 's');
    assert.equal(dates.B3, undefined);
  } finally {
    await vite.close();
  }
});
