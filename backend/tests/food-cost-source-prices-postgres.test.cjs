require('ts-node/register/transpile-only');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { randomUUID } = require('node:crypto');
const { Prisma, PrismaClient } = require('@prisma/client');
const { OrdersService } = require('../src/orders/orders.service.ts');
const { SettingsService } = require('../src/settings/settings.service.ts');
const { IngredientStockService } = require('../src/warehouse/ingredient-stock.service.ts');
const { WarehouseReportsService } = require('../src/warehouse/reports.service.ts');
const { warehouseDay } = require('../src/warehouse/report-range.ts');
const { saveMenuPrices } = require('../src/admin/menu-prices.ts');
const { getDefaultPermissionsByRole } = require('../src/common/permissions.ts');
const { runWithTenant, tenantPrismaMiddleware } = require('../src/tenant/tenant-context.ts');

const url = process.env.ORDER_FEATURE_TEST_DATABASE_URL;
if (url && (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname) || !new URL(url).pathname.includes('test'))) {
  throw new Error('Only a dedicated local test database is allowed');
}

test('food cost uses current source and variant rules; a base menu price plan only changes inherited terminal prices',
  { skip: !url }, async () => {
    const db = new PrismaClient({ datasourceUrl: url });
    db.$use(tenantPrismaMiddleware);
    try {
      const cafe = await db.cafe.create({ data: { name: 'Food cost QA ' + randomUUID() } });
      await runWithTenant({ cafeId: cafe.id }, async () => {
        const user = await db.user.create({ data: { name: 'QA', phone: randomUUID(), role: 'OWNER', passwordHash: 'fixture' } });
        const owner = { ...user, permissions: getDefaultPermissionsByRole('OWNER') };
        const audit = { log: async () => {} };
        const events = new Proxy({}, { get: () => () => {} });
        const settings = new SettingsService(db, audit, events);
        await settings.ensure();
        const orders = new OrdersService(db, events, { shiftForTerminalOrder: async () => null },
          { notifyRole: async () => {}, notifyWaiter: async () => {} }, settings,
          { recalculateDishes: async () => {} }, audit, new IngredientStockService());
        const reports = new WarehouseReportsService(db);
        const date = warehouseDay(new Date());
        const report = () => reports.foodCost({ from: date, to: date });
        const source = await db.orderSource.create({ data: { name: 'QA delivery' } });
        const hall = await db.hall.create({ data: { name: 'QA' } });
        const category = await db.category.create({ data: { name: 'QA', prepStation: 'none' } });
        const [plain, variants, discounted] = await Promise.all(['Plain', 'Variants', 'Discounted'].map(name => db.dish.create({
          data: { categoryId: category.id, name, price: 100, discountType: name === 'Discounted' ? 'percent' : 'none', discountValue: name === 'Discounted' ? 10 : 0 },
        })));
        const [fixed, inherited] = await Promise.all(['Fixed', 'Inherited'].map(name => db.dishVariant.create({
          data: { dishId: variants.id, name, price: 110 },
        })));
        await db.dishSourceRule.createMany({ data: [plain, variants, discounted].map(({ id }) => ({
          cafeId: cafe.id, sourceId: source.id, dishId: id, price: id === variants.id ? 999 : 150,
        })) });
        await db.dishVariantSourcePrice.create({ data: { cafeId: cafe.id, sourceId: source.id, variantId: fixed.id, price: 170 } });
        const items = [{ dishId: plain.id }, { dishId: variants.id, variantId: fixed.id },
          { dishId: variants.id, variantId: inherited.id }, { dishId: discounted.id }].map(i => ({ ...i, quantity: 1 }));
        let tableNumber = 1;
        async function sale(orderSourceId) {
          const table = await db.table.create({ data: { hallId: hall.id, number: tableNumber++ } });
          const order = await orders.create(owner, { tableId: table.id, orderSourceId, items, idempotencyKey: randomUUID() });
          await db.orderItem.updateMany({ where: { orderId: order.id }, data: { status: 'served' } });
          await db.order.update({ where: { id: order.id }, data: { status: 'served' } });
          await orders.markPaid(order.id, owner, 'cash');
          return order;
        }
        const old = await sale();
        await sale(source.id);
        const before = await report();
        const row = (result, i) => result.positions.find(p => p.dishId === items[i].dishId && p.variantId === (items[i].variantId ?? null));
        const prices = (r, i) => row(r, i).priceProjection.terms.map(t => t.sourcePrice).sort((a, b) => (a ?? -1) - (b ?? -1));
        assert.deepEqual(items.map((_, i) => row(before, i).current.revenue), [250, 280, 220, 225]);
        assert.deepEqual(items.map((_, i) => prices(before, i)), [[null, 150], [null, 170], [null], [null, 150]]);
        assert.equal(row(before, 2).priceProjection.terms[0].revenueWeight, 2);
        assert.equal(row(before, 3).priceProjection.discountType, 'percent');
        assert.equal(row(before, 3).priceProjection.discountValue, 10);
        await saveMenuPrices(db, { changes: items.map(i => ({ ...i, expectedUnit: 'pcs', expectedPriceBase: 1,
          expectedPrice: i.variantId ? 110 : 100, price: 120 })) }, owner);
        const standard = await sale();
        const delivery = await sale(source.id);
        const newRevenue = items.map(i => [standard, delivery].reduce((sum, order) => sum + Number(order.items.find(
          line => line.dishId === i.dishId && line.dishVariantId === (i.variantId ?? null)).finalPrice), 0));
        assert.deepEqual(newRevenue, [270, 290, 240, 243]);
        await db.dishSourceRule.updateMany({ where: { dishId: plain.id, sourceId: source.id }, data: { price: 0 } });
        await db.dishVariantSourcePrice.deleteMany({ where: { sourceId: source.id, variantId: fixed.id } });
        await db.dish.update({ where: { id: discounted.id }, data: { discountType: 'fixed', discountValue: 10 } });
        const changed = await report();
        assert.equal(row(changed, 0).current.revenue, 520);
        assert.deepEqual(prices(changed, 0), [null, 0]);
        assert.deepEqual(prices(changed, 1), [null]);
        assert.equal(row(changed, 3).priceProjection.discountType, 'fixed');
        await db.orderItem.updateMany({ where: { orderId: old.id, dishId: plain.id }, data: { modifierSelections: Prisma.DbNull } });
        assert.equal(row(await report(), 0).priceProjection, null);
      });
    } finally {
      await db.$disconnect();
    }
  });
