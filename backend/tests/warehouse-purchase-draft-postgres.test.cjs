require('ts-node/register/transpile-only');
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { runWithTenant, tenantPrismaMiddleware } = require('../src/tenant/tenant-context.ts');
const { IngredientsService } = require('../src/warehouse/ingredients.service.ts');
const { WarehouseLocationsService } = require('../src/warehouse/locations.service.ts');
const { PurchasesService } = require('../src/warehouse/purchases.service.ts');
const { InvoiceMatchingService } = require('../src/warehouse/invoice-matching.service.ts');
const { newInvoicePreview } = require('../src/warehouse/invoice-lines.ts');

const url = process.env.ORDER_FEATURE_TEST_DATABASE_URL;
if (url && (!['localhost', '127.0.0.1'].includes(new URL(url).hostname) || !new URL(url).pathname.includes('test'))) {
  throw new Error('Only a dedicated local test database is allowed');
}

// The editor state of a receipt filled from an invoice: one matched line, one without a product, one without a price.
const editor = (flourId, extra = []) => ({ version: 1, total: 1300,
  invoice: { filename: 'накладная.pdf', number: '000127', total: 2235, supplier: 'ОсОО «Юг Бакалея»' },
  rows: [
    { key: 'a', ingredientId: flourId, quantity: '1', unit: 'kg', price: '35', total: '1050', sourceName: 'Мука пшеничная 1-го сорта, мешок 30 кг',
      packaging: { type: 'мешок', size: 30, unit: 'kg' } },
    { key: 'b', ingredientId: '', quantity: '10', unit: '', price: '25', total: '250', sourceName: 'Дрожжи сухие хлебопекарные, упаковка 20 г',
      packaging: { type: 'упаковка', size: 20, unit: 'g' } },
    { key: 'c', ingredientId: '', quantity: '', unit: '', price: '', sourceName: 'Соль пищевая йодированная' },
    ...extra,
  ] });

test('PostgreSQL: a receipt draft keeps every editor row, changes no stock or money, and is updated instead of duplicated', { skip: !url }, async () => {
  const db = new PrismaClient({ datasourceUrl: url });
  db.$use(tenantPrismaMiddleware);
  const cafe = await db.cafe.create({ data: { name: 'Receipt draft ' + randomUUID() } });
  const other = await db.cafe.create({ data: { name: 'Other cafe ' + randomUUID() } });
  try {
    await runWithTenant({ cafeId: cafe.id }, async () => {
      const ingredients = new IngredientsService(db);
      const purchases = new PurchasesService(db);
      const [main] = (await new WarehouseLocationsService(db, { emitBroadcast() {} }).list(cafe.id)).locations;
      const flour = await ingredients.create({ name: 'Мука', unit: 'kg', stock: 2, avgCost: 40 });
      const yeast = await ingredients.create({ name: 'Дрожжи', unit: 'g' });
      const supplier = await db.warehouseSupplier.create({ data: { cafeId: cafe.id, name: 'Юг Бакалея' } });
      const ledger = async () => ({
        stock: (await ingredients.findAll({ warehouseId: main.id })).map((row) => [row.name, row.stock, row.avgCost]).sort(),
        movements: await db.stockMovement.count(), finance: await db.financeEntry.count(),
        supplierDebt: (await db.purchase.aggregate({ where: { status: 'completed' }, _sum: { totalAmount: true } }))._sum.totalAmount,
      });
      const before = await ledger();
      const flourLine = { ingredientId: flour.id, quantity: 30, unit: 'kg', total: 1050, sourceName: 'Мука пшеничная 1-го сорта, мешок 30 кг' };
      const requestKey = randomUUID();

      // Nothing matched yet: the draft is still saved, with no posted line at all.
      const empty = await purchases.create({ supplier: '', warehouseId: main.id, items: [], requestKey: randomUUID(),
        draft: { version: 1, rows: [{ key: 'x', ingredientId: '', quantity: '2', unit: '', price: '30', sourceName: 'Соль пищевая йодированная' }] } });
      assert.equal(empty.status, 'draft');
      assert.deepEqual([empty.items.length, empty.itemsCount, empty.totalAmount], [0, 1, 0]);
      assert.equal(empty.draft.rows[0].sourceName, 'Соль пищевая йодированная');
      await assert.rejects(purchases.create({ supplier: '', warehouseId: main.id, items: [] }), /хотя бы одну позицию/,
        'without the editor state an empty receipt is still refused');
      await assert.rejects(purchases.create({ supplier: '', warehouseId: main.id, items: [], complete: true, draft: editor(flour.id) }),
        /хотя бы одну позицию/, 'a receipt cannot be posted with editor rows only');
      await assert.rejects(purchases.complete(empty.id), /несопоставленные или неполные/);

      const draft = await purchases.create({ supplierId: supplier.id, supplier: supplier.name, warehouseId: main.id, requestKey,
        discount: 0, note: 'Накладная № 000127', items: [flourLine], draft: editor(flour.id) });
      assert.equal(draft.status, 'draft');
      assert.equal(draft.items.length, 1);
      assert.equal(draft.itemsCount, 3, 'the list counts every row of the editor');
      assert.equal(draft.totalAmount, 1300, 'the draft shows the total of its editor');
      assert.equal(Number((await db.purchase.findUnique({ where: { id: draft.id } })).totalAmount), 1050, 'only finished rows are receipt lines');
      assert.deepEqual(draft.draft, editor(flour.id), 'unmatched and incomplete rows, pack sizes and invoice details come back as saved');
      assert.deepEqual(await ledger(), before, 'a draft changes neither stock, cost, cash nor supplier debt');
      assert.deepEqual([draft.paymentStatus, draft.debtAmount], [null, null]);

      // The same form saved again (double press, lost response, «save and leave»): one draft, with the latest rows.
      const retried = await purchases.create({ supplierId: supplier.id, supplier: supplier.name, warehouseId: main.id, requestKey,
        discount: 0, items: [flourLine], draft: editor(flour.id, [{ key: 'd', ingredientId: '', quantity: '5', unit: '', price: '175', sourceName: 'Масло' }]) });
      assert.equal(retried.id, draft.id);
      assert.equal(retried.draft.rows.length, 4);
      assert.equal(await db.purchase.count({ where: { requestKey } }), 1);
      const listed = await purchases.findAll({});
      const inList = (Array.isArray(listed) ? listed : listed.items).filter((row) => row.id === draft.id);
      assert.deepEqual(inList.map((row) => [row.status, row.itemsCount]), [['draft', 4]]);

      // Reopen, edit, save again: the same document is updated.
      const reopened = await purchases.findOne(draft.id);
      const edited = await purchases.update(draft.id, { expectedUpdatedAt: reopened.updatedAt, items: [flourLine], draft: editor(flour.id) });
      assert.equal(edited.id, draft.id);
      assert.equal(edited.draft.rows.length, 3);
      assert.equal(await db.purchase.count({ where: { status: 'draft' } }), 2);
      assert.deepEqual(await ledger(), before);
      await assert.rejects(purchases.complete(draft.id), /несопоставленные или неполные/, 'a draft with unfinished rows is not posted from the list');
      await assert.rejects(purchases.update(draft.id, { items: [flourLine], draft: { rows: 'x' } }), /Некорректные данные черновика/);

      // A client that does not know about the editor state saves lines only: the stale copy is dropped.
      const plain = await purchases.update(draft.id, { items: [flourLine] });
      assert.equal(plain.draft, null);
      assert.equal(plain.itemsCount, 1);

      // Finish the rows and post: stock and cost change once, the editor state is gone, names are remembered.
      const yeastLine = { ingredientId: yeast.id, quantity: 200, unit: 'g', total: 250, sourceName: 'Дрожжи сухие хлебопекарные, упаковка 20 г' };
      const posted = await purchases.update(draft.id, { items: [flourLine, yeastLine], complete: true,
        draft: editor(flour.id) /* ignored when posting */ });
      assert.equal(posted.status, 'completed');
      assert.equal(posted.draft, null);
      assert.equal((await db.purchase.findUnique({ where: { id: draft.id } })).draftData, null);
      assert.equal(posted.totalAmount, 1300);
      const after = await ledger();
      assert.deepEqual(after.stock, [['Дрожжи', 200, 1.25], ['Мука', 32, 35.31]].sort(), 'weighted average: (2 × 40 + 1 050) / 32');
      assert.equal(after.movements, before.movements + 2);
      assert.equal(after.finance, before.finance, 'posting an unpaid receipt creates no cash entry');

      const aliases = await db.invoiceProductAlias.findMany({ orderBy: { sourceName: 'asc' } });
      assert.deepEqual(aliases.map((alias) => [alias.sourceName, alias.ingredientId, alias.supplierKey, alias.hits]), [
        ['Дрожжи сухие хлебопекарные, упаковка 20 г', yeast.id, supplier.id, 1],
        ['Мука пшеничная 1-го сорта, мешок 30 кг', flour.id, supplier.id, 1]]);

      // The next invoice of that supplier finds the remembered products; the supplier is found by its printed name.
      const rare = await ingredients.create({ name: 'Разрыхлитель', unit: 'g' });
      await purchases.create({ supplierId: supplier.id, supplier: supplier.name, warehouseId: main.id, complete: true,
        items: [{ ingredientId: rare.id, quantity: 10, unit: 'g', total: 30, sourceName: 'Дрожжи сухие хлебопекарные, упаковка 20 г' }] });
      const matching = new InvoiceMatchingService(db);
      const preview = () => ({ ...newInvoicePreview(), supplier: 'ОсОО «Юг Бакалея» (условное наименование)', lines: [
        { name: 'Дрожжи сухие хлебопекарные, упаковка 100 г', unit: 'шт', quantity: 1, price: 90, total: 90 },
        { name: 'Мука пшеничная 1 сорт', unit: 'кг', quantity: 5, price: 40, total: 200 },
        { name: 'Сода пищевая', unit: 'кг', quantity: 1, price: 50, total: 50 }] });
      const enriched = await matching.enrich(preview());
      assert.equal(enriched.supplierId, supplier.id);
      assert.deepEqual(enriched.lines.map((line) => [line.match.ingredientId, line.match.source]),
        [[rare.id, 'confirmed'], [flour.id, 'confirmed'], [null, null]], 'the latest confirmation of the supplier wins; unknown goods stay unmatched');
      assert.deepEqual([enriched.lines[0].price, enriched.lines[1].price], [90, 40], 'matching never touches the printed price');

      // Another cafe sees neither the draft nor the remembered names.
      await runWithTenant({ cafeId: other.id }, async () => {
        await assert.rejects(new PurchasesService(db).findOne(draft.id), /не найдена/);
        assert.equal(await db.invoiceProductAlias.count(), 0);
        const foreign = await new InvoiceMatchingService(db).enrich(preview());
        assert.deepEqual([foreign.supplierId, ...foreign.lines.map((line) => line.match.ingredientId)], [null, null, null, null]);
      });
    });
  } finally {
    await db.cafe.deleteMany({ where: { id: { in: [cafe.id, other.id] } } }).catch(() => {});
    await db.$disconnect();
  }
});
