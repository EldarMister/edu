require('ts-node/register/transpile-only');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { PrismaClient } = require('@prisma/client');
const XLSX = require('xlsx');
const { TaxesService } = require('../src/settings/taxes.service.ts');
const { runWithTenant } = require('../src/tenant/tenant-context.ts');

const url = process.env.ORDER_FEATURE_TEST_DATABASE_URL;
if (url && (!['localhost', '127.0.0.1'].includes(new URL(url).hostname) || !new URL(url).pathname.includes('test'))) {
  throw new Error('Only a dedicated local test database is allowed');
}

test('tax directory and XLSX sort numeric rates in both directions, using name for equal rates', { skip: !url }, async () => {
  const db = new PrismaClient({ datasourceUrl: url });
  const service = new TaxesService(db, {});
  const cafe = await db.cafe.create({ data: { name: 'Tax directory sort' } });
  try {
    await db.menuTax.createMany({ data: [
      { name: 'A', rate: 12 }, { name: 'B', rate: 7.25 }, { name: 'C', rate: 2 }, { name: 'D', rate: 7.25 },
    ].map((tax) => ({ ...tax, cafeId: cafe.id, type: 'vat' })) });
    await runWithTenant({ cafeId: cafe.id }, async () => {
      assert.deepEqual((await service.list()).map((tax) => tax.name), ['A', 'B', 'C', 'D']);
      for (const [sort, expected] of [['asc', ['C', 'B', 'D', 'A']], ['desc', ['A', 'B', 'D', 'C']]]) {
        const query = { sortBy: 'rate', sort, type: 'vat' };
        const rows = await service.list(query);
        assert.deepEqual(rows.map((tax) => tax.name), expected);
        const book = XLSX.read(await service.exportList({ ...query, columns: 'name,rate' }));
        const [, ...sheet] = XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { header: 1 });
        assert.deepEqual(sheet, rows.map((tax) => [tax.name, tax.rate.toNumber()]));
      }
    });
  } finally {
    await db.menuTax.deleteMany({ where: { cafeId: cafe.id } });
    await db.cafe.delete({ where: { id: cafe.id } });
    await db.$disconnect();
  }
});
