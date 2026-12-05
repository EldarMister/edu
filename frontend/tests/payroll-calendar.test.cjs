const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');

test('the payroll picker shows the month actually calculated and reopens a single-month period in that month', async () => {
  const { createServer } = await import('vite');
  const vite = await createServer({ root: path.resolve(__dirname, '..'), configFile: false,
    server: { middlewareMode: true, watch: null }, appType: 'custom', logLevel: 'silent' });
  try {
    const { payrollCalendarPeriod } = await vite.ssrLoadModule('/src/features/admin/pages/finance/finance-format.ts');
    const today = '2026-12-05';
    const period = (month, range) => payrollCalendarPeriod(month, range, today);
    assert.deepEqual(period('2026-11'), { month: '2026-11', from: '2026-11-01', to: '2026-11-30' });
    assert.equal(period('2024-02').to, '2024-02-29');
    assert.equal(period('2026-02').to, '2026-02-28');
    assert.equal(period('2026-12').to, '2026-12-31');
    const november = { from: '2026-11-09', to: '2026-11-16' };
    assert.deepEqual(period('2026-12', november), { month: '2026-11', ...november });
    const crossMonth = { from: '2026-11-30', to: '2026-12-02' };
    assert.deepEqual(period('2026-10', crossMonth), { month: '2026-10', ...crossMonth });
    assert.deepEqual(period('2027-01'), period('2026-12'));
  } finally {
    await vite.close();
  }
});
