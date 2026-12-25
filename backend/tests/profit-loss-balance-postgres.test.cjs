require('ts-node/register/transpile-only');
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient, Prisma } = require('@prisma/client');
const { tenantPrismaMiddleware, runWithTenant } = require('../src/tenant/tenant-context.ts');
const { IngredientStockService } = require('../src/warehouse/ingredient-stock.service.ts');
const { IngredientsService } = require('../src/warehouse/ingredients.service.ts');
const { PurchasesService } = require('../src/warehouse/purchases.service.ts');
const { PurchaseSettlementService } = require('../src/warehouse/purchase-settlement.ts');
const { MenuModifiersService } = require('../src/warehouse/menu-modifiers.ts');
const { RecipesService } = require('../src/warehouse/recipes.service.ts');
const { WarehouseDocumentsService } = require('../src/warehouse/documents.service.ts');
const { WarehouseLocationsService } = require('../src/warehouse/locations.service.ts');
const { OrdersService } = require('../src/orders/orders.service.ts');
const { SettingsService } = require('../src/settings/settings.service.ts');
const { readProfitLoss } = require('../src/finance/profit-loss.ts');
const { buildStatisticsOverview, overviewRange } = require('../src/admin/statistics-overview.ts');
const { buildStatisticsReports, statisticsMovementSelect, statisticsOrderSelect } = require('../src/admin/statistics-reports.ts');

const url = process.env.ORDER_FEATURE_TEST_DATABASE_URL;
if (url && (!['localhost', '127.0.0.1'].includes(new URL(url).hostname) || !new URL(url).pathname.includes('test'))) {
  throw new Error('Only a dedicated local test database is allowed');
}

/**
 * The books must balance: everything bought and no longer in stock is a cost in P&L.
 * Purchases − value of what is left = cost of sales + losses + write-offs + counts + changes in the price of the stock.
 */
test('PostgreSQL: P&L cost equals purchases minus the stock that is left', { skip: !url }, async (t) => {
  const db = new PrismaClient({ datasourceUrl: url });
  db.$use(tenantPrismaMiddleware);
  const cafeIds = [];
  async function cafe(run) {
    const created = await db.cafe.create({ data: { name: 'P&L balance ' + randomUUID() } });
    cafeIds.push(created.id);
    await runWithTenant({ cafeId: created.id }, async () => {
      const owner = await db.user.create({ data: { name: 'Owner', role: 'OWNER', phone: randomUUID(), passwordHash: 'test' } });
      const events = new Proxy({}, { get: () => () => {} }), audit = { log: async () => {} };
      const push = { notifyRole: async () => {}, notifyUser: async () => {}, notifyWaiter: async () => {} };
      const settings = new SettingsService(db, audit, events);
      await settings.ensure();
      await settings.update({ allowNegativeIngredientStock: true }, owner);
      const shift = await db.waiterShift.create({ data: { waiterId: owner.id } });
      const hall = await db.hall.create({ data: { name: 'Зал' } });
      const kitchen = await db.category.create({ data: { name: 'Кухня', prepStation: 'kitchen' } });
      const stock = new IngredientStockService(), ingredients = new IngredientsService(db);
      const recipes = new RecipesService(db), purchases = new PurchasesService(db);
      const main = (await new WarehouseLocationsService(db, events).list(created.id)).locations.find((row) => row.isDefault);
      const orders = new OrdersService(db, events, { shiftForTerminalOrder: async () => shift }, push, settings,
        { recalculateDishes: async () => {} }, audit, stock);
      let table = 1;
      const bounds = { from: new Date(Date.now() - 86_400_000), to: new Date(Date.now() + 86_400_000) };
      const kit = { db, cafeId: created.id, owner, settings, orders, purchases, ingredients, recipes, main,
        documents: new WarehouseDocumentsService(db),
        newTable: () => db.table.create({ data: { hallId: hall.id, number: table++ } }),
        async dish(name, price, items) {
          const dish = await db.dish.create({ data: { name, categoryId: kitchen.id, price } });
          if (items) await recipes.saveDraft(dish.id, { expectedVersion: 1, items });
          return dish;
        },
        async order(items, extra = {}) {
          return orders.create(owner, { tableId: (await kit.newTable()).id, items, idempotencyKey: randomUUID(), ...extra });
        },
        async pay(order) {
          await db.orderItem.updateMany({ where: { orderId: order.id, status: { notIn: ['cancelled', 'rejected'] } }, data: { status: 'served' } });
          return orders.markPaid(order.id, owner, 'cash');
        },
        async buy(ingredientId, quantity, unit, total) {
          const purchase = await purchases.create({ supplier: 'Рынок', warehouseId: main.id, items: [{ ingredientId, quantity, unit, total }] }, owner);
          return purchases.complete(purchase.id, owner);
        },
        async report(returned = 0) {
          const { rows } = await readProfitLoss(db, created.id, bounds);
          const value = (label) => rows.find((row) => row.label === label)?.value ?? 0;
          const purchased = Number((await db.purchase.aggregate({ where: { status: 'completed' }, _sum: { totalAmount: true } }))._sum.totalAmount ?? 0);
          const balances = [...await db.ingredient.findMany(), ...await db.warehouseStock.findMany()];
          const left = balances.reduce((sum, row) => sum.add(row.stock.mul(row.avgCost)), new Prisma.Decimal(0));
          return { rows, value, used: new Prisma.Decimal(purchased).sub(returned).sub(left).toDecimalPlaces(2).toNumber() };
        },
        async overview() {
          const day = new Date(Date.now() + 6 * 3_600_000).toISOString().slice(0, 10);
          return buildStatisticsOverview(db, overviewRange({ from: day, to: day }, new Date(), null), { costs: true, profitLoss: true }, created.id, ['cash']);
        },
        async statistics() {
          const paid = await db.order.findMany({ where: { status: 'paid' }, select: statisticsOrderSelect });
          const movements = await db.stockMovement.findMany({ where: { sourceType: 'order', sourceId: { in: paid.map(({ id }) => id) } }, select: statisticsMovementSelect });
          return buildStatisticsReports(paid, movements, true);
        },
      };
      await run(kit);
    });
  }

  try {
    await t.test('packaging of a dish and of the whole order is part of the cost of sales in every report', () => cafe(async (kit) => {
      const beef = await kit.ingredients.create({ name: 'Говядина', unit: 'g' });
      const box = await kit.ingredients.create({ name: 'Контейнер', unit: 'pcs', kind: 'packaging' });
      const bag = await kit.ingredients.create({ name: 'Пакет', unit: 'pcs', kind: 'packaging' });
      await kit.buy(beef.id, 1000, 'g', 600);
      await kit.buy(box.id, 10, 'pcs', 80);
      await kit.buy(bag.id, 10, 'pcs', 30);
      const stew = await kit.dish('Гуляш', 300, [{ ingredientId: beef.id, amount: 200, unit: 'g' }, { ingredientId: box.id, amount: 1, unit: 'pcs' }]);
      const order = await kit.order([{ dishId: stew.id, quantity: 2, takeaway: true }]);
      await kit.db.$transaction(async (tx) => {
        await tx.order.update({ where: { id: order.id }, data: { packaging: [{ ingredientId: bag.id, amount: '1' }] } });
        await new IngredientStockService().syncOrderPackaging(tx, order.id);
      });
      await kit.pay(order);

      const { value, used } = await kit.report();
      assert.equal(used, 259); // 400 g of beef 240 + 2 boxes 16 + 1 bag 3
      assert.equal(value('Себестоимость продаж'), 259);
      assert.equal(value('Себестоимость'), used);
      const overview = await kit.overview();
      assert.deepEqual(overview.totals.salesCost, { value: 259, partial: false });
      assert.equal(overview.topProducts[0].cost.value, 259);
      const { products, sales } = await kit.statistics();
      assert.equal(products[0].cost, 259);
      assert.equal(sales[0].cost, 259);
    }));

    await t.test('a dish cancelled after cooking and a wholly cancelled order are losses in P&L', () => cafe(async (kit) => {
      const beef = await kit.ingredients.create({ name: 'Говядина', unit: 'g' });
      await kit.buy(beef.id, 1000, 'g', 1000);
      const stew = await kit.dish('Гуляш', 300, [{ ingredientId: beef.id, amount: 100, unit: 'g' }]);
      const order = await kit.order([{ dishId: stew.id, quantity: 1 }, { dishId: stew.id, quantity: 1, comment: 'без соли' }]);
      await kit.db.orderItem.updateMany({ where: { orderId: order.id }, data: { status: 'cooking' } });
      await kit.db.$transaction(async (tx) => {
        const [item] = await tx.orderItem.findMany({ where: { orderId: order.id }, take: 1 });
        await new IngredientStockService().restoreDishSale(tx, order.id, [{ ...item, sourceStatus: 'cooking' }], 'Гость ушёл');
        await tx.orderItem.update({ where: { id: item.id }, data: { status: 'cancelled' } });
        await tx.order.update({ where: { id: order.id }, data: { totalAmount: 300, finalAmount: 300 } });
      });
      await kit.pay(order);

      const abandoned = await kit.order([{ dishId: stew.id, quantity: 2 }]);
      await kit.db.orderItem.updateMany({ where: { orderId: abandoned.id }, data: { status: 'cooking' } });
      await kit.orders.cancelOrder(abandoned.id, kit.owner, 'Гость ушёл');
      const untouched = await kit.order([{ dishId: stew.id, quantity: 1 }]);
      await kit.orders.cancelOrder(untouched.id, kit.owner, 'Ошибка');

      const { value, used } = await kit.report();
      assert.equal(used, 400);
      assert.equal(value('Себестоимость продаж'), 100);
      assert.equal(value('Отменённые после приготовления'), 300);
      assert.equal(value('Себестоимость'), used);
      assert.equal(value('Прибыль до налогообложения'), 300 - 400);
      assert.equal((await kit.overview()).totals.netProfit.value, -100);
    }));

    await t.test('a dish cooked, cancelled and opened again is a sale, and a second cancellation is a loss again', () => cafe(async (kit) => {
      const beef = await kit.ingredients.create({ name: 'Говядина', unit: 'g' });
      await kit.buy(beef.id, 1000, 'g', 1000);
      const stew = await kit.dish('Гуляш', 300, [{ ingredientId: beef.id, amount: 100, unit: 'g' }]);
      const left = async () => Number((await kit.db.ingredient.findUniqueOrThrow({ where: { id: beef.id } })).stock);
      const cooked = async (quantity) => {
        const order = await kit.order([{ dishId: stew.id, quantity }]);
        await kit.db.orderItem.updateMany({ where: { orderId: order.id }, data: { status: 'cooking' } });
        return order;
      };
      const paid = await cooked(1);
      await kit.orders.cancelOrder(paid.id, kit.owner, 'Ошибка');
      await kit.orders.adminUpdateStatus(paid.id, kit.owner, 'ready');
      await kit.pay(paid);
      let report = await kit.report();
      assert.equal(report.used, 100);
      assert.equal(report.value('Себестоимость продаж'), 100);
      assert.equal(report.value('Отменённые после приготовления'), 0);
      assert.equal((await kit.statistics()).sales[0].cost, 100);

      // Opened as a new dish: the goods are used all the same and must not come back to the stock.
      const lost = await cooked(1);
      for (let round = 0; round < 2; round++) {
        await kit.orders.cancelOrder(lost.id, kit.owner, 'Ошибка');
        await kit.orders.adminUpdateStatus(lost.id, kit.owner, 'sent_to_kitchen');
      }
      await kit.orders.cancelOrder(lost.id, kit.owner, 'Гость ушёл');
      assert.equal(await left(), 800);

      // One portion went back to the stock, the other was cooked.
      const mixed = await kit.order([{ dishId: stew.id, quantity: 2 }]);
      await kit.orders.editOrder(mixed.id, kit.owner, [{ id: mixed.items[0].id, dishId: stew.id, quantity: 1 }], undefined, 'Одна лишняя');
      await kit.db.orderItem.updateMany({ where: { orderId: mixed.id, status: { not: 'cancelled' } }, data: { status: 'cooking' } });
      await kit.orders.cancelOrder(mixed.id, kit.owner, 'Ошибка');
      assert.equal(await left(), 700);
      await kit.orders.adminUpdateStatus(mixed.id, kit.owner, 'cooking');
      assert.equal(await left(), 600);
      await kit.orders.cancelOrder(mixed.id, kit.owner, 'Гость ушёл');
      assert.equal(await left(), 600);
      const losses = await kit.db.stockMovement.findMany({ where: { sourceId: { in: [lost.id, mixed.id] }, type: 'writeoff', recipeSnapshot: { path: ['kind'], equals: 'prepared_loss' } } });
      assert.equal(losses.reduce((sum, row) => sum + Number(row.recipeSnapshot.lossQuantity), 0), 300);
      report = await kit.report();
      assert.equal(report.used, 400);
      assert.equal(report.value('Себестоимость продаж'), 100);
      assert.equal(report.value('Отменённые после приготовления'), 300);
    }));

    await t.test('sales beyond the stock use the last known price; the next supply settles the difference', () => cafe(async (kit) => {
      const beef = await kit.ingredients.create({ name: 'Говядина', unit: 'g' });
      await kit.buy(beef.id, 100, 'g', 95);
      const stew = await kit.dish('Гуляш', 300, [{ ingredientId: beef.id, amount: 100, unit: 'g' }]);
      const sell = async (quantity) => kit.pay(await kit.order([{ dishId: stew.id, quantity }]));
      await sell(1);
      await sell(5);
      const before = await kit.report();
      // 100 g from the stock and 500 g beyond it, all at 0.95.
      assert.equal(before.value('Себестоимость продаж'), 570);
      assert.equal(before.rows.find(({ label }) => label === 'Себестоимость продаж').partial, true);
      assert.equal(before.value('Себестоимость'), before.used);

      await kit.buy(beef.id, 1000, 'g', 1000);
      const { value, used } = await kit.report();
      assert.equal(used, 595);
      assert.equal(value('Себестоимость продаж'), 570);
      assert.equal(value('Пересчёт стоимости склада'), 25);
      assert.equal(value('Себестоимость'), used);
      const { sales } = await kit.statistics();
      assert.equal(sales[0].partialCost, 570);
      assert.equal((await kit.overview()).totals.salesCost.value, 570);
    }));

    await t.test('goods sold before the very first supply get their cost when it arrives', () => cafe(async (kit) => {
      const salt = await kit.ingredients.create({ name: 'Соль', unit: 'g' });
      const soup = await kit.dish('Суп', 200, [{ ingredientId: salt.id, amount: 50, unit: 'g' }]);
      await kit.pay(await kit.order([{ dishId: soup.id, quantity: 1 }]));
      assert.equal((await kit.report()).value('Себестоимость'), 0);
      await kit.buy(salt.id, 100, 'g', 10);
      const { value, used } = await kit.report();
      assert.equal(used, 5);
      assert.equal(value('Пересчёт стоимости склада'), 5);
      assert.equal(value('Себестоимость'), used);
    }));

    await t.test('the report on modifiers counts what guests paid for them and what they cost', () => cafe(async (kit) => {
      const beef = await kit.ingredients.create({ name: 'Говядина', unit: 'g' });
      const cheese = await kit.ingredients.create({ name: 'Сыр', unit: 'g' });
      await kit.buy(beef.id, 1000, 'g', 1000);
      await kit.buy(cheese.id, 1000, 'g', 500);
      const burger = await kit.dish('Бургер', 300, [{ ingredientId: beef.id, amount: 100, unit: 'g' }, { ingredientId: cheese.id, amount: 20, unit: 'g' }]);
      const { groups } = await new MenuModifiersService(kit.db).save(burger.id, { allowIngredientExclusions: false, groups: [
        { name: 'Добавки', minSelections: 0, maxSelections: null, options: [
          { name: 'Сыр', price: 40, ingredientId: cheese.id, amount: 30, unit: 'g', maxQuantity: 3 }, { name: 'Без лука', price: 0 }] }] });
      const [extra, onion] = groups[0].options;
      const order = await kit.order([{ dishId: burger.id, quantity: 2, modifierSelections: [{ optionId: extra.id, quantity: 2 }, { optionId: onion.id, quantity: 1 }] },
        { dishId: burger.id, quantity: 1 }]);
      await kit.pay(order);
      const { modifiers, products } = await kit.statistics();
      // 2 burgers with 2 portions of cheese: 4 × 40 paid, 4 × 30 g at 0.5; the cheese of the recipe is not counted here.
      assert.deepEqual(modifiers.map(({ name, quantity, revenue, cost, profit }) => [name, quantity, revenue, cost, profit]),
        [['Сыр', 4, 160, 60, 100], ['Без лука', 2, 0, 0, 0]]);
      assert.deepEqual([products[0].quantity, products[0].revenue, products[0].cost], [3, 1060, 390]);
      const { value, used } = await kit.report();
      assert.equal(value('Себестоимость'), used);
    }));

    await t.test('packaging follows its dish to another table', () => cafe(async (kit) => {
      const beef = await kit.ingredients.create({ name: 'Говядина', unit: 'g' });
      const box = await kit.ingredients.create({ name: 'Контейнер', unit: 'pcs', kind: 'packaging' });
      await kit.buy(beef.id, 1000, 'g', 1000);
      await kit.buy(box.id, 10, 'pcs', 80);
      const stew = await kit.dish('Гуляш', 300, [{ ingredientId: beef.id, amount: 100, unit: 'g' }, { ingredientId: box.id, amount: 1, unit: 'pcs' }]);
      const order = await kit.order([{ dishId: stew.id, quantity: 1, takeaway: true }, { dishId: stew.id, quantity: 1, comment: 'в зале' }]);
      const packed = order.items.find((item) => item.takeaway);
      await kit.orders.moveItemsToTable(order.id, kit.owner, { idempotencyKey: randomUUID(), targetTableId: (await kit.newTable()).id,
        items: [{ itemId: packed.id, quantity: 1 }] });
      const target = await kit.db.orderItem.findUniqueOrThrow({ where: { id: packed.id } });
      assert.notEqual(target.orderId, order.id);
      await kit.pay({ id: target.orderId });
      const [sold] = (await kit.statistics()).products;
      assert.equal(sold.cost, 108);
      await kit.pay(order);
      const { value, used } = await kit.report();
      assert.equal(used, 208);
      assert.equal(value('Себестоимость продаж'), used);
      assert.equal(value('Себестоимость'), used);
    }));

    await t.test('a transfer that covers a minus and a corrected supply keep the balance', () => cafe(async (kit) => {
      const { documents, owner, main, purchases } = kit;
      const bar = await kit.db.warehouse.create({ data: { cafeId: kit.cafeId, name: 'Бар' } });
      const rice = await kit.ingredients.create({ name: 'Рис', unit: 'g' });
      await kit.buy(rice.id, 1000, 'g', 100);
      const transfer = (quantity, from, to) => documents.create(owner, { kind: 'transfer', warehouseId: from, destinationWarehouseId: to, finalize: 'post',
        items: [{ ingredientId: rice.id, quantity, unit: 'g' }] });
      const plov = await kit.dish('Плов', 300, [{ ingredientId: rice.id, amount: 200, unit: 'g', warehouseId: bar.id }]);
      await transfer(100, main.id, bar.id);
      await kit.pay(await kit.order([{ dishId: plov.id, quantity: 1 }]));
      await kit.buy(rice.id, 1000, 'g', 300);
      await transfer(400, main.id, bar.id);
      const settled = await kit.report();
      assert.equal(settled.value('Себестоимость'), settled.used);
      assert.ok(settled.value('Пересчёт стоимости склада') > 0);

      const beef = await kit.ingredients.create({ name: 'Говядина', unit: 'g' });
      const receipt = await kit.buy(beef.id, 1000, 'g', 1000);
      await purchases.update(receipt.id, { expectedUpdatedAt: receipt.updatedAt.toISOString(),
        items: [{ ingredientId: beef.id, quantity: 1000, unit: 'g', total: 1200 }] }, owner);
      const corrected = await kit.report();
      assert.equal(corrected.value('Себестоимость'), corrected.used);
      assert.equal(corrected.value('Пересчёт стоимости склада'), settled.value('Пересчёт стоимости склада'));
    }));

    await t.test('goods sent back to the supplier leave the debt at the price of the supply', () => cafe(async (kit) => {
      const { documents, owner, main, purchases } = kit;
      const beef = await kit.ingredients.create({ name: 'Говядина', unit: 'g' });
      await kit.buy(beef.id, 1000, 'g', 100);
      const supply = await kit.buy(beef.id, 1000, 'g', 200);
      const back = await documents.create(owner, { kind: 'supplier_return', warehouseId: main.id, sourcePurchaseId: supply.id, finalize: 'post',
        items: [{ ingredientId: beef.id, quantity: 400, unit: 'g' }] });
      const card = await purchases.findOne(supply.id);
      assert.deepEqual([card.totalAmount, card.returnedAmount, card.debtAmount, card.paymentStatus], [200, 80, 120, 'unpaid']);
      assert.equal((await purchases.findAll({})).find(({ id }) => id === supply.id).debtAmount, 120);
      const account = await kit.db.financeAccount.findFirstOrThrow({ where: { type: 'cash' } }).catch(async () =>
        kit.db.financeAccount.create({ data: { cafeId: kit.cafeId, name: 'Наличные', type: 'cash' } }));
      const pay = (amount) => new PurchaseSettlementService(db).pay(owner, supply.id, { requestKey: randomUUID(), payments: [{ accountId: account.id, amount }] });
      await assert.rejects(pay(120.01), /превышает задолженность/);
      await pay(120);
      assert.equal((await purchases.findOne(supply.id)).paymentStatus, 'paid');

      // 2000 g for 300, 400 g went back for 80: 220 paid for 1600 g that are in the stock at 0.15.
      const { value, used } = await kit.report(80);
      assert.equal(used, -20);
      assert.equal(value('Пересчёт стоимости склада'), used);
      assert.equal(value('Себестоимость'), used);
      await documents.reverse(owner, back.id, 'Ошибка', back.revision);
      assert.equal((await purchases.findOne(supply.id)).debtAmount, 80);
      const undone = await kit.report();
      assert.equal(undone.value('Себестоимость'), undone.used);
    }));

    await t.test('an unpaid supply sent back in full is returned, not paid', () => cafe(async (kit) => {
      const beef = await kit.ingredients.create({ name: 'Говядина', unit: 'g' });
      const supply = await kit.buy(beef.id, 1000, 'g', 200);
      await kit.documents.create(kit.owner, { kind: 'supplier_return', warehouseId: kit.main.id, sourcePurchaseId: supply.id, finalize: 'post',
        items: [{ ingredientId: beef.id, quantity: 1000, unit: 'g' }] });
      const card = await kit.purchases.findOne(supply.id);
      assert.deepEqual([card.paidAmount, card.debtAmount, card.paymentStatus, card.returnedInFull], [0, 0, 'paid', true]);
      assert.equal((await kit.purchases.findAll({ paymentStatus: 'returned' })).length, 1);
      assert.equal((await kit.purchases.findAll({ paymentStatus: 'paid' })).length, 0);
    }));

    await t.test('write-offs and counts keep the balance', () => cafe(async (kit) => {
      const { documents, owner, main } = kit;
      const beef = await kit.ingredients.create({ name: 'Говядина', unit: 'g' });
      const rice = await kit.ingredients.create({ name: 'Рис', unit: 'g' });
      await kit.buy(beef.id, 1000, 'g', 1000);
      await kit.buy(rice.id, 1000, 'g', 100);
      const plov = await kit.dish('Плов', 300, [{ ingredientId: beef.id, amount: 100, unit: 'g' }, { ingredientId: rice.id, amount: 200, unit: 'g' }]);
      await documents.create(owner, { kind: 'writeoff', warehouseId: main.id, reason: 'spoilage', finalize: 'post',
        items: [{ ingredientId: beef.id, quantity: 50, unit: 'g' }] });
      const order = await kit.order([{ dishId: plov.id, quantity: 2 }]);
      await kit.pay(order);
      await documents.create(owner, { kind: 'inventory', mode: 'partial', warehouseId: main.id, finalize: 'post',
        items: [{ ingredientId: beef.id, quantity: 700, unit: 'g' }, { ingredientId: rice.id, quantity: 650, unit: 'g' }] });
      const { value, used } = await kit.report();
      assert.equal(value('Складские списания'), 50);
      assert.equal(value('Результат инвентаризаций'), 45); // beef −50 g, rice +50 g
      assert.equal(value('Себестоимость продаж'), 240);
      assert.equal(value('Себестоимость'), used);
      assert.equal(value('Пересчёт стоимости склада'), 0);
    }));
  } finally {
    for (const cafeId of cafeIds) {
      for (const model of ['auditLog', 'financeEntry', 'stockMovement', 'warehouseDocument', 'purchase', 'order', 'recipeRevision', 'menuModifierGroup', 'dish', 'ingredient',
        'waiterShift', 'user', 'table', 'hall', 'category', 'settings']) await db[model].deleteMany({ where: { cafeId } });
      await db.cafe.delete({ where: { id: cafeId } });
    }
    await db.$disconnect();
  }
});
