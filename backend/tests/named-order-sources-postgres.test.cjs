require('ts-node/register/transpile-only');
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { Reflector } = require('@nestjs/core');
const { tenantPrismaMiddleware, runWithTenant } = require('../src/tenant/tenant-context.ts');
const { getDefaultPermissionsByRole } = require('../src/common/permissions.ts');
const { AdminOrdersService } = require('../src/admin/admin-orders.service.ts');
const XLSX = require('xlsx');
const { PermissionsGuard } = require('../src/common/guards/permissions.guard.ts');
const { OrderSourcesController } = require('../src/settings/order-sources.controller.ts');
const { DishesService } = require('../src/dishes/dishes.service.ts');
const { CategoriesService } = require('../src/categories/categories.service.ts');
const { OrdersService } = require('../src/orders/orders.service.ts');
const { OrderRefundsService } = require('../src/orders/order-refunds.service.ts');
const { PaymentsService } = require('../src/payments/payments.service.ts');
const { SettingsService } = require('../src/settings/settings.service.ts');
const { TaxesService } = require('../src/settings/taxes.service.ts');
const { IngredientStockService } = require('../src/warehouse/ingredient-stock.service.ts');
const url = process.env.ORDER_FEATURE_TEST_DATABASE_URL;
if (url && (!['localhost', '127.0.0.1'].includes(new URL(url).hostname) || !new URL(url).pathname.includes('test'))) {
  throw Error('A dedicated local test database is required');
}

test('read-only settings employees can list sources and cannot change them', () => {
  const guard = new PermissionsGuard(new Reflector());
  const permissions = getDefaultPermissionsByRole('ADMIN');
  permissions.sections.settings = true;
  permissions.readOnlySections = ['settings'];
  const context = (handler, method) => ({
    getClass: () => OrderSourcesController, getHandler: () => OrderSourcesController.prototype[handler],
    switchToHttp: () => ({ getRequest: () => ({ method, user: { role: 'ADMIN', permissions } }) }),
  });
  assert.equal(guard.canActivate(context('settings', 'GET')), true);
  for (const [handler, method] of [['create', 'POST'], ['update', 'PATCH'], ['archive', 'DELETE']]) {
    assert.throws(() => guard.canActivate(context(handler, method)), { status: 403 });
  }
});

test('PostgreSQL: order sources keep catalog, terminal prices, payments, refunds and old orders consistent', { skip: !url }, async t => {
  const db = new PrismaClient({ datasourceUrl: url });
  db.$use(tenantPrismaMiddleware);
  const cafe = await db.cafe.create({ data: { name: 'EDU QA · Источники ' + randomUUID() } });
  const secondCafe = await db.cafe.create({ data: { name: 'EDU QA · Другое кафе ' + randomUUID() } });
  const audit = { log: async () => {} };
  const events = new Proxy({}, { get: () => () => {} });
  const sources = new OrderSourcesController(db, audit);
  try {
    await runWithTenant({ cafeId: cafe.id }, async () => {
      const rawOwner = await db.user.create({ data: { phone: randomUUID(), name: 'EDU QA', passwordHash: 'fixture', role: 'OWNER' } });
      const owner = { ...rawOwner, permissions: getDefaultPermissionsByRole('OWNER') };
      const settings = new SettingsService(db, audit, events);
      const stock = new IngredientStockService();
      const orders = new OrdersService(db, events, { shiftForTerminalOrder: async () => null },
        { notifyRole: async () => {}, notifyUser: async () => {}, notifyWaiter: async () => {} }, settings,
        { recalculateDishes: async () => {} }, audit, stock);
      const payments = new PaymentsService(db, orders, settings);
      const refunds = new OrderRefundsService(db, audit, events, stock);
      const dishes = new DishesService(db);
      const categories = new CategoriesService(db);
      await settings.ensure();
      const taxes = new TaxesService(db, audit);
      const vat = await taxes.save({ name: 'EDU QA · НДС', type: 'vat', rate: 12 }, owner);
      await settings.update({ taxesEnabled: true }, owner);
      const hall = await db.hall.create({ data: { name: 'EDU QA' } });
      const category = await db.category.create({ data: { name: 'EDU QA', prepStation: 'none', taxId: vat.id } });
      const base = await db.dish.create({ data: { categoryId: category.id, name: 'EDU QA · Блюдо', price: 200 } });
      const record = await sources.create({ name: 'EDU QA · Курьер', visibleOnPos: true }, owner);
      const sourceId = record.id;
      const key = { dishId_sourceId: { dishId: base.id, sourceId } };
      await db.dishSourceRule.create({ data: { cafeId: cafe.id, dishId: base.id, sourceId, price: 220 } });
      let number = 0;
      const table = () => db.table.create({ data: { hallId: hall.id, number: ++number } });
      const newOrder = async (items, orderSourceId = sourceId) => orders.create(owner, { tableId: (await table()).id, items, orderSourceId });
      const baseItem = { dishId: base.id, quantity: 1 };

      await t.test('catalog and a repeated new order agree, a different source cannot reuse the key', async () => {
        const input = { tableId: (await table()).id, items: [baseItem], orderSourceId: sourceId, idempotencyKey: randomUUID() };
        const order = await orders.create(owner, input);
        assert.equal((await orders.create(owner, input)).id, order.id);
        await assert.rejects(orders.create(owner, { ...input, orderSourceId: undefined }), { status: 409 });
        assert.equal(order.source, 'pos');
        assert.equal(order.orderSourceNameSnapshot, record.name);
        assert.equal(Number(order.finalAmount), 220);
        assert.equal(Number((await dishes.findAll({ orderSourceId: sourceId })).find(row => row.id === base.id).price), 220);
        assert.equal(Number((await dishes.findAll({})).find(row => row.id === base.id).price), 200);
        const old = await orders.create(owner, { tableId: (await table()).id, items: [baseItem] });
        assert.equal(old.orderSourceId, null);
        assert.equal(Number(old.finalAmount), 200);
        const register = new AdminOrdersService(db);
        assert.deepEqual(await register.sourceNames(), [record.name, 'В заведении'].sort((a, b) => a.localeCompare(b, 'ru')));
        assert.deepEqual((await register.list({ sourceName: 'В заведении' })).items.map(row => row.id), [old.id]);
        assert.equal((await register.summary({ sourceName: record.name })).total, 1);
        const book = XLSX.read(await register.exportOrders({ sourceName: record.name }));
        const [receipt] = XLSX.utils.sheet_to_json(book.Sheets['Чеки']);
        assert.equal(receipt['ID чека'], order.id);
        assert.equal(receipt['Название источника'], record.name);
        assert.equal(receipt['Источник'], 'В заведении');
        assert.equal(receipt['Сумма чека'], 220);
        await sources.update(sourceId, { name: 'EDU QA · Служба', visibleOnPos: false }, owner);
        assert.deepEqual((await register.list({ search: record.name })).items.map(row => row.id), [order.id]);
        assert.deepEqual(await runWithTenant({ cafeId: secondCafe.id }, () => register.sourceNames()), []);
        await db.dishSourceRule.update({ where: key, data: { price: 300 } });
        assert.deepEqual(await sources.pos(), []);
        await assert.rejects(newOrder([baseItem]), { status: 404 });
        await assert.rejects(dishes.findAll({ orderSourceId: sourceId }), { status: 404 });
        assert.equal(Number((await dishes.findAll({ orderSourceId: sourceId, orderId: order.id })).find(row => row.id === base.id).price), 300);
        assert.equal((await orders.create(owner, input)).id, order.id);
        await db.order.update({ where: { id: order.id }, data: { status: 'served' } });
        await db.orderItem.updateMany({ where: { orderId: order.id }, data: { status: 'served' } });
        const paid = await payments.pay(owner, order.id, 'cash', undefined, undefined, undefined, undefined, 220);
        assert.equal(Number(paid.payments[0].amount), 220);
        const paidReceipt = await payments.receipt(owner, order.id);
        assert.equal(paidReceipt.orderSourceNameSnapshot, record.name);
        assert.equal(Number(paidReceipt.items[0].priceSnapshot), 220);
        assert.deepEqual(paidReceipt.taxes.map(row => [Number(row.salesAmount), Number(row.amount)]), [[220, 23.57]]);
        const quote = await refunds.quote(owner, order.id, {});
        assert.equal(quote.amount, '220.00');
        await refunds.create(owner, order.id, { requestId: randomUUID(), quoteVersion: quote.version,
          reason: 'EDU QA · Возврат', approval: { fundsReturned: true } }, true);
        const taxRows = (await taxes.report({})).filter(row => row.taxId === vat.id);
        assert.deepEqual(taxRows.map(row => [row.kind, Number(row.salesAmount), Number(row.amount)]), [['nonFiscal', 220, 23.57], ['reversal', -220, -23.57]]);
        await sources.update(sourceId, { name: record.name, visibleOnPos: true }, owner);
      });

      await t.test('modifiers, standard discounts, variants, weights, inheritance and zero', async () => {
        await sources.update(sourceId, { name: record.name, visibleOnPos: true }, owner);
        await db.dishSourceRule.update({ where: key, data: { price: 120 } });
        await db.dish.update({ where: { id: base.id }, data: { discountType: 'percent', discountValue: 10 } });
        const group = await db.menuModifierGroup.create({ data: { dishes: { create: { dishId: base.id } }, name: 'EDU QA' } });
        const option = await db.menuModifierOption.create({ data: { groupId: group.id, name: 'EDU QA · Дополнение', price: 20 } });
        const item = { ...baseItem, modifierSelections: [{ optionId: option.id, quantity: 1 }] };
        const priced = await newOrder([item]);
        assert.equal(Number(priced.items[0].priceSnapshot), 140);
        assert.equal(Number(priced.finalAmount), 126);
        await db.dishSourceRule.update({ where: key, data: { price: 0 } });
        assert.equal(Number((await newOrder([item])).finalAmount), 18);
        await db.dishSourceRule.update({ where: key, data: { price: null } });
        assert.equal(Number((await newOrder([baseItem])).finalAmount), 180);
        const variantDish = await db.dish.create({ data: { categoryId: category.id, name: 'EDU QA · Порция', price: 100 } });
        const variant = await db.dishVariant.create({ data: { dishId: variantDish.id, name: 'Большая', price: 155 } });
        await db.dishVariantSourcePrice.create({ data: { cafeId: cafe.id, variantId: variant.id, sourceId, price: 175.8 } });
        const weighed = await db.dish.create({ data: { categoryId: category.id, name: 'EDU QA · Вес', price: 20, isWeighted: true, weightedPriceBase: 100 } });
        await db.dishSourceRule.create({ data: { cafeId: cafe.id, dishId: weighed.id, sourceId, price: 30 } });
        const mixed = await newOrder([{ dishId: variantDish.id, variantId: variant.id, quantity: 1 }, { dishId: weighed.id, weightGrams: 250, quantity: 1 }]);
        assert.equal(Number(mixed.finalAmount), 250.8);
        await db.orderItem.updateMany({ where: { orderId: mixed.id }, data: { status: 'served' } });
        const served = await db.order.update({ where: { id: mixed.id }, data: { status: 'served' } });
        const split = await orders.splitCheck(mixed.id, owner, { idempotencyKey: randomUUID(), expectedUpdatedAt: served.updatedAt.toISOString(),
          items: [{ itemId: mixed.items.find(row => row.dishId === weighed.id).id, quantity: 1 }] });
        assert.equal(split.newOrder.orderSourceId, sourceId);
        assert.equal(split.newOrder.orderSourceNameSnapshot, record.name);
        assert.equal(Number(split.newOrder.finalAmount), 75);
      });

      await t.test('reopening a variant with a repriced modifier preserves the first serving and prices only the addition', async () => {
        const dish = await db.dish.create({ data: { categoryId: category.id, name: 'EDU QA · Дополнительная порция', price: 100,
          discountType: 'percent', discountValue: 10 } });
        const variant = await db.dishVariant.create({ data: { dishId: dish.id, name: 'Большая', price: 155 } });
        const rule = await db.dishVariantSourcePrice.create({ data: { cafeId: cafe.id, variantId: variant.id, sourceId, price: 180 } });
        const group = await db.menuModifierGroup.create({ data: { dishes: { create: { dishId: dish.id } }, name: 'Добавки' } });
        const option = await db.menuModifierOption.create({ data: { groupId: group.id, name: 'Соус', price: 20 } });
        const item = { dishId: dish.id, variantId: variant.id, quantity: 1, modifierSelections: [{ optionId: option.id, quantity: 1 }] };
        const order = await newOrder([item]);
        assert.deepEqual([Number(order.totalAmount), Number(order.discountAmount), Number(order.finalAmount)], [200, 20, 180]);
        await db.dishVariantSourcePrice.update({ where: { id: rule.id }, data: { price: 200 } });
        await db.menuModifierOption.update({ where: { id: option.id }, data: { price: 40 } });
        const before = await orders.findByIdForActor(order.id, owner);
        assert.equal(Number(before.finalAmount), 180);
        await orders.editOrder(order.id, owner, [{ ...item, id: before.items[0].id, quantity: 2 }]);
        const after = await orders.findByIdForActor(order.id, owner);
        assert.deepEqual(after.items.map((row) => [Number(row.priceSnapshot), Number(row.discountAmount), Number(row.finalPrice),
          Number(row.modifierSelections[0].price)]).sort((a, b) => a[0] - b[0]), [[200, 20, 180, 20], [240, 24, 216, 40]]);
        assert.deepEqual([Number(after.totalAmount), Number(after.discountAmount), Number(after.finalAmount)], [440, 44, 396]);
      });

      await t.test('fractional source discounts reconcile each posted variant with its payable amount', async () => {
        const dish = await db.dish.create({ data: { categoryId: category.id, name: 'EDU QA · Округление порций', price: 100,
          discountType: 'percent', discountValue: 10, variants: { create: ['A', 'B'].map(name => ({ name, price: 150 })) } }, include: { variants: true } });
        const group = await db.menuModifierGroup.create({ data: { dishes: { create: { dishId: dish.id } }, name: 'Добавки' } });
        const option = await db.menuModifierOption.create({ data: { groupId: group.id, name: 'Соус', price: 20 } });
        await db.dishVariantSourcePrice.createMany({ data: dish.variants.map(variant => ({ cafeId: cafe.id, variantId: variant.id, sourceId, price: 175.55 })) });
        const items = dish.variants.map(v => ({ dishId: dish.id, variantId: v.id, quantity: 1, modifierSelections: [{ optionId: option.id, quantity: 1 }] }));
        const created = await newOrder(items);
        const saved = await orders.findByIdForActor(created.id, owner);
        assert.deepEqual([Number(saved.totalAmount), Number(saved.discountAmount), Number(saved.finalAmount)], [391.1, 39.1, 352]);
        assert.deepEqual(saved.items.map(row => [Number(row.priceSnapshot), Number(row.discountAmount), Number(row.finalPrice)]), [[195.55, 19.55, 176], [195.55, 19.55, 176]]);
        const doubled = await newOrder([{ ...items[0], quantity: 2 }]);
        assert.deepEqual([Number(doubled.totalAmount), Number(doubled.discountAmount), Number(doubled.finalAmount)], [391.1, 39.11, 351.99]);
      });

      await t.test('a weighed delivery keeps its line amounts after reopening and saving', async () => {
        await settings.update({ roundOrderTotal: true }, owner);
        try {
          const weighed = await db.dish.create({ data: { categoryId: category.id, name: 'EDU QA · Вес на доставку',
            price: 129.09, isWeighted: true, weightedPriceBase: 1000, discountType: 'percent', discountValue: 10 } });
          const line = { dishId: weighed.id, quantity: 3, weightGrams: 333 };
          const created = await orders.createTerminalDelivery(owner, { items: [line], deliveryFee: 23.45, deliveryAddress: 'EDU QA' });
          const saved = await orders.editOrder(created.id, owner, [{ ...line, id: created.items[0].id }]);
          for (const check of [created, saved]) {
            assert.deepEqual([check.totalAmount, check.discountAmount, check.roundingAmount, check.deliveryFee, check.finalAmount].map(Number),
              [128.96, 12.9, 0.06, 23.45, 139.45]);
            assert.deepEqual([check.items[0].priceSnapshot, check.items[0].finalPrice].map(Number), [42.99, 116.06]);
          }
        } finally {
          await settings.update({ roundOrderTotal: false }, owner);
        }
      });

      await t.test('a changed set reports its effective discount on the source price with its replacement variant', async () => {
        const original = await db.dish.create({ data: { categoryId: category.id, name: 'EDU QA · Исходный компонент', price: 20 } });
        const replacement = await db.dish.create({ data: { categoryId: category.id, name: 'EDU QA · Замена', price: 30 } });
        const variant = await db.dishVariant.create({ data: { dishId: replacement.id, name: 'Большая', price: 50 } });
        const set = await db.dish.create({ data: { categoryId: category.id, isSet: true, name: 'EDU QA · Заказной сет', price: 200,
          discountType: 'percent', discountValue: 10, setComponents: { create: [{ dishId: original.id, quantity: 2 }] } } });
        await db.dishSourceRule.createMany({ data: [{ cafeId: cafe.id, sourceId, dishId: set.id, price: 250 },
          { cafeId: cafe.id, sourceId, dishId: original.id, price: 30 }] });
        await db.dishVariantSourcePrice.create({ data: { cafeId: cafe.id, sourceId, variantId: variant.id, price: 60 } });
        const group = await db.menuModifierGroup.create({ data: { dishes: { create: { dishId: set.id } }, name: 'Добавки' } });
        const option = await db.menuModifierOption.create({ data: { groupId: group.id, name: 'Соус', price: 20 } });
        const input = { dishId: set.id, quantity: 1, modifierSelections: [{ optionId: option.id, quantity: 1 }],
          setComponents: [{ originalDishId: original.id, finalDishId: replacement.id, finalVariantId: variant.id, action: 'replaced' }] };
        const order = await newOrder([input]);
        const reopened = await orders.findByIdForActor(order.id, owner);
        assert.deepEqual([Number(reopened.totalAmount), Number(reopened.discountAmount), Number(reopened.finalAmount)], [330, 27, 303]);
        const component = await db.orderItemSetComponent.findUniqueOrThrow({ where: { id: reopened.items[0].setComponents[0].id } });
        assert.equal(Number(component.priceDelta), 60);
        assert.equal(Number(reopened.items[0].discountAmount), 27);
      });

      await t.test('visibility, archived sources, a delivery order and tenant isolation', async () => {
        await sources.update(sourceId, { name: record.name, visibleOnPos: true }, owner);
        await db.dish.update({ where: { id: base.id }, data: { discountType: 'percent', discountValue: 10 } });
        await db.dishSourceRule.update({ where: key, data: { price: 100 } });
        const open = await newOrder([baseItem]);
        await db.dishSourceRule.update({ where: key, data: { price: 120 } });
        const edited = await orders.editOrder(open.id, owner, [{ ...baseItem, id: open.items[0].id, quantity: 2 }]);
        assert.deepEqual(edited.items.map(row => Number(row.priceSnapshot)).sort((a, b) => a - b), [100, 120]);
        assert.equal(Number(edited.finalAmount), 198);
        await db.dishSourceRule.update({ where: key, data: { price: null } });
        const destination = await orders.createTerminalDelivery(owner, { items: [baseItem], orderSourceId: sourceId, deliveryAddress: 'EDU QA', deliveryFee: 12 });
        assert.equal(destination.source, 'delivery');
        assert.equal(destination.orderSourceId, sourceId);
        assert.equal(Number(destination.finalAmount), 192);
        const child = await db.category.create({ data: { parentId: category.id, name: 'EDU QA · Вложенная' } });
        const hidden = await db.dish.create({ data: { categoryId: child.id, name: 'EDU QA · Скрытая', price: 1 } });
        await db.categorySourceRule.create({ data: { cafeId: cafe.id, categoryId: category.id, sourceId, visible: false } });
        assert.ok(!(await categories.findAll(sourceId)).some(row => row.id === child.id));
        assert.ok(!(await dishes.findAll({ orderSourceId: sourceId })).some(row => row.id === hidden.id));
        await assert.rejects(newOrder([{ dishId: hidden.id, quantity: 1 }]), /недоступно/);
        const foreign = await runWithTenant({ cafeId: secondCafe.id }, async () => {
          assert.deepEqual(await sources.settings(), []);
          await assert.rejects(sources.update(sourceId, { name: 'Чужая правка', visibleOnPos: true }, owner), { status: 404 });
          await assert.rejects(dishes.findAll({ orderSourceId: sourceId, orderId: destination.id }), { status: 404 });
          return sources.create({ name: record.name, visibleOnPos: true }, { ...owner, cafeId: secondCafe.id });
        });
        await assert.rejects(newOrder([baseItem], foreign.id), { status: 404 });
        await sources.archive(sourceId, owner);
        assert.deepEqual(await sources.catalog(), []);
        const saved = await db.order.findUniqueOrThrow({ where: { id: destination.id } });
        assert.equal(saved.orderSourceNameSnapshot, record.name);
      });
    });
  } finally { await db.$disconnect(); }
});
