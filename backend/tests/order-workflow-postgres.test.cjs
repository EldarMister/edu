require('ts-node/register/transpile-only');
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomInt, randomUUID } = require('node:crypto');
const { JwtService } = require('@nestjs/jwt');
const { AuthService } = require('../src/auth/auth.service.ts');
const { PrismaClient } = require('@prisma/client');
const { OrdersService } = require('../src/orders/orders.service.ts');
const { OrderRefundsService } = require('../src/orders/order-refunds.service.ts');
const { SettingsService } = require('../src/settings/settings.service.ts');
const { TaxesService } = require('../src/settings/taxes.service.ts');
const { PaymentsService } = require('../src/payments/payments.service.ts');
const { IngredientStockService } = require('../src/warehouse/ingredient-stock.service.ts');
const { tenantPrismaMiddleware, runWithTenant } = require('../src/tenant/tenant-context.ts');
const { normalizeWaiterOrderPermissions } = require('../src/orders/order-policy.ts');
const { lockOrder } = require('../src/orders/order-lock.ts');
const { HISTORY_ITEM_CHANGE } = require('../src/orders/order-history-events.ts');
const { KitchenService } = require('../src/kitchen/kitchen.service.ts');
const { PreparationStationsController } = require('../src/kitchen/preparation-stations.controller.ts');
const { CatalogService } = require('../src/admin/catalog.service.ts');
const { WarehouseLocationsService } = require('../src/warehouse/locations.service.ts');
const { PreparationProductionService } = require('../src/warehouse/preparation-production.ts');
const { RecipesService } = require('../src/warehouse/recipes.service.ts');
const { StaffService } = require('../src/admin/staff.service.ts');
const { resolveStation } = require('../src/kitchen/preparation-stations.ts');

const url = process.env.ORDER_FEATURE_TEST_DATABASE_URL;
if (url && (!['localhost', '127.0.0.1'].includes(new URL(url).hostname) || !new URL(url).pathname.includes('test'))) throw new Error('Only a dedicated local test database is allowed');

test('PostgreSQL: waiter policies, cooking races and retained history', { skip: !url }, async t => {
  const db = new PrismaClient({ datasourceUrl: url });
  db.$use(tenantPrismaMiddleware);
  const cafe = await db.cafe.create({ data: { name: `Order integration ${randomUUID()}` } });
  const eventLog = [];
  const events = new Proxy({}, { get: (_, event) => (...args) => eventLog.push({ event, args }) });
  const auditLog = [];
  const audit = { log: async (entry) => { auditLog.push(entry); } };
  const pushCalls = [];
  const push = { notifyRole: async (...args) => pushCalls.push(args), notifyUser: async () => {}, notifyWaiter: async () => {} };
  try {
    await runWithTenant({ cafeId: cafe.id }, async () => {
      const makeUser = (name, role) => db.user.create({ data: { name, role, phone: randomUUID(), passwordHash: 'unused-test-hash' } });
      const owner = await makeUser('Owner', 'OWNER');
      const waiter = await makeUser('Waiter', 'WAITER');
      const cooks = await Promise.all(['Сушист', 'Пиццерист', 'Гриль'].map((direction, i) => makeUser(`Cook ${i}`, 'KITCHEN', direction)));
      const shift = await db.waiterShift.create({ data: { waiterId: waiter.id } });
      const hall = await db.hall.create({ data: { name: 'Test hall' } });
      const category = await db.category.create({ data: { name: 'Test menu' } });
      const dishes = await Promise.all(['Роллы', 'Пицца', 'Шашлык', 'Салат'].map((name, i) => db.dish.create({ data: { name, categoryId: category.id, price: 100, trackInventory: true, stock: 1000 } })));
      const ingredient = await db.ingredient.create({ data: { name: 'Test rice', unitType: 'mass', displayUnit: 'g', stock: 100000, avgCost: 1, valuationKnown: true } });
      await db.recipeItem.create({ data: { dishId: dishes[0].id, ingredientId: ingredient.id, amount: 10 } });
      const settings = new SettingsService(db, audit, events);
      const orders = new OrdersService(db, events, { shiftForTerminalOrder: async () => shift }, push, settings, { recalculateDishes: async () => {} }, audit, new IngredientStockService());
      const initialSettings = await settings.ensure();
      let tableNumber = 100;
      const newOrder = async (items = [{ dishId: dishes[0].id, quantity: 2 }]) => {
        const table = await db.table.create({ data: { hallId: hall.id, number: tableNumber++ } });
        const order = await orders.create(waiter, { tableId: table.id, items, idempotencyKey: randomUUID() });
        order.items.sort((a, b) => items.findIndex(i => i.dishId === a.dishId) - items.findIndex(i => i.dishId === b.dishId));
        return order;
      };

      await t.test('single-record order and table access is constrained by cafe', async () => {
        const foreign = await db.cafe.create({ data: { name: 'Foreign order access cafe' } });
        const foreignRecords = await runWithTenant({ cafeId: foreign.id }, async () => {
          const foreignHall = await db.hall.create({ data: { name: 'Foreign hall' } });
          const foreignTable = await db.table.create({ data: { hallId: foreignHall.id, number: 1 } });
          const foreignOrder = await db.order.create({
            data: { tableId: foreignTable.id, source: 'qr', orderNumber: '№1', status: 'ready' },
          });
          return { table: foreignTable, order: foreignOrder };
        });
        await assert.rejects(orders.findByIdForActor(foreignRecords.order.id, owner));
        await assert.rejects(orders.findByIdForActor(foreignRecords.order.id, waiter));
        await assert.rejects(orders.findByIdForActor(foreignRecords.order.id, cooks[0]));
        await assert.rejects(orders.create(waiter, {
          tableId: foreignRecords.table.id,
          items: [{ dishId: dishes[0].id, quantity: 1 }],
        }), /Стол не найден/);
        await assert.rejects(orders.closeTable(foreignRecords.table.id, waiter), /Стол не найден/);
        assert.equal(await db.order.findUnique({ where: { id: foreignRecords.order.id } }), null);
        await assert.rejects(db.table.update({ where: { id: foreignRecords.table.id }, data: { seats: 11 } }), { code: 'P2025' });
        await assert.rejects(db.table.delete({ where: { id: foreignRecords.table.id } }), { code: 'P2025' });
        await runWithTenant({ cafeId: foreign.id }, async () => {
          assert.equal((await db.table.findUnique({ where: { id: foreignRecords.table.id } })).seats, foreignRecords.table.seats);
        });
      });
      const editLine = i => ({ id: i.id, dishId: i.dishId, quantity: i.quantity, comment: i.comment ?? undefined, takeaway: i.takeaway });
      const setPolicy = async overrides => {
        const policy = normalizeWaiterOrderPermissions(null);
        for (const [stage, value] of Object.entries(overrides)) Object.assign(policy[stage], value);
        await settings.update({ waiterOrderPermissions: policy }, owner);
        return policy;
      };

      await t.test('item history persists initial additions, idempotent additions and quantity edits', async () => {
        const initial = await newOrder([{ dishId: dishes[0].id, quantity: 2 }, { dishId: dishes[1].id, quantity: 1 }]);
        const addKey = randomUUID();
        const added = await orders.addItems(initial.id, waiter, [{ dishId: dishes[2].id, quantity: 1 }], addKey);
        await orders.addItems(initial.id, waiter, [{ dishId: dishes[2].id, quantity: 1 }], addKey);
        const original = added.items.find(i => i.dishId === dishes[0].id);
        const addedItem = added.items.find(i => i.dishId === dishes[2].id);
        const smaller = await orders.editOrder(initial.id, owner, [{ ...editLine(original), quantity: 1 }, editLine(addedItem)], undefined, 'Проверка количества');
        const smallerItem = smaller.items.find(i => i.id === original.id);
        await orders.editOrder(initial.id, owner, [{ ...editLine(smallerItem), quantity: 4 }, editLine(addedItem)]);

        const rows = await db.orderAction.findMany({ where: { orderId: initial.id, type: HISTORY_ITEM_CHANGE } });
        const changes = rows.map(({ userId, details: { action, name, quantity, previousQuantity, actorName } }) =>
          [action, name, quantity, previousQuantity ?? null, userId, actorName]);
        assert.deepEqual(changes.sort(), [
          ['added', dishes[0].name, 2, null, waiter.id, waiter.name],
          ['added', dishes[1].name, 1, null, waiter.id, waiter.name],
          ['added', dishes[2].name, 1, null, waiter.id, waiter.name],
          ['removed', dishes[1].name, 1, null, owner.id, owner.name],
          ['quantity_changed', dishes[0].name, 1, 2, owner.id, owner.name],
          ['quantity_changed', dishes[0].name, 4, 1, owner.id, owner.name],
        ].sort());
        assert.equal(new Set(rows.map(({ idempotencyKey }) => idempotencyKey)).size, rows.length);
        const shrink = rows.find(({ details }) => details.action === 'quantity_changed' && details.quantity === 1);
        const cancellation = await db.kitchenEvent.findFirstOrThrow({ where: { orderId: initial.id, orderItemId: shrink.details.itemId, type: 'cancel' } });
        assert.deepEqual(shrink.createdAt, cancellation.createdAt);
      });

      await t.test('automatic table numbers fill gaps in the chosen hall without reviving archived tables', async () => {
        const catalog = new CatalogService(db, events, audit);
        const terrace = await db.hall.create({ data: { name: 'Терраса' } });
        await db.table.createMany({
          data: [1, 2, 3, 4, 5, 6, 7, 10].map((number) => ({ hallId: terrace.id, number })),
        });
        await db.table.create({ data: { hallId: hall.id, number: 8 } });
        const archived = await db.table.create({ data: { hallId: terrace.id, number: 8 } });
        const historicalOrder = await db.order.create({
          data: { tableId: archived.id, orderNumber: 'Past terrace order', status: 'paid' },
        });
        const unused = await db.table.create({ data: { hallId: terrace.id, number: 9 } });
        await catalog.deleteTable(archived.id);
        await catalog.deleteTable(unused.id);
        assert.equal(await db.table.findUnique({ where: { id: unused.id } }), null);

        const added = await Promise.all([
          catalog.createTable({ hallId: terrace.id, seats: 2 }),
          catalog.createTable({ hallId: terrace.id, seats: 4 }),
        ]);
        assert.deepEqual(added.map(({ number }) => number).sort(), [8, 9]);
        const newEight = added.find(({ number }) => number === 8);
        assert.notEqual(newEight.id, archived.id);
        assert.notEqual(newEight.qrToken, archived.qrToken);
        assert.equal((await db.table.findUniqueOrThrow({ where: { id: archived.id } })).isActive, false);
        assert.equal((await db.order.findUniqueOrThrow({ where: { id: historicalOrder.id } })).tableId, archived.id);
        await assert.rejects(catalog.createTable({ hallId: terrace.id, seats: 2, number: 8 }), /уже есть/);
        const formerTwelve = await db.table.create({ data: { hallId: terrace.id, number: 12, isActive: false } });
        const manual = await catalog.createTable({ hallId: terrace.id, seats: 2, number: 12, name: 'У окна' });
        assert.equal(manual.number, 12);
        assert.equal(manual.name, 'У окна');
        assert.notEqual(manual.id, formerTwelve.id);
        assert.notEqual(manual.qrToken, formerTwelve.qrToken);

        await catalog.updateTable(newEight.id, { isActive: false });
        const ten = await db.table.findFirstOrThrow({ where: { hallId: terrace.id, number: 10 } });
        const corrected = await catalog.updateTable(ten.id, { number: 8 });
        assert.equal(corrected.number, 8);
        assert.equal(corrected.qrToken, ten.qrToken);
      });

      await t.test('custom station routes a mixed ticket and keeps its own completion and cancellation history', async () => {
        const stationApi = new PreparationStationsController(db, events, audit);
        const catalog = new CatalogService(db, events, audit);
        const board = new KitchenService(db, events, audit);
        const station = await stationApi.create(owner, { name: '  Холодный цех  ' });
        assert.equal(station.name, 'Холодный цех');
        assert.equal(station.isBuiltIn, false);
        assert.ok((await stationApi.list(waiter)).some(({ id }) => id === station.id));
        await assert.rejects(stationApi.create(owner, { name: 'Кухня' }), /уже существует/);
        const staff = new StaffService(db, audit);
        const phone = `+996700${String(randomInt(1_000_000)).padStart(6, '0')}`;
        const password = 'test-password';
        const cook = await staff.create({ name: 'Station cook', phone, role: 'KITCHEN', password, prepStation: station.id }, owner);
        const auth = new AuthService(db, new JwtService());
        const { user: assignedCook } = await auth.login({ phone, password });
        assert.equal(assignedCook.id, cook.id);
        assert.equal((await auth.me(cook.id)).prepStation, station.id);
        assert.equal((await resolveStation(db, assignedCook)).id, station.id);
        await assert.rejects(resolveStation(db, assignedCook, 'kitchen'), /Нет доступа/);
        await assert.rejects(resolveStation(db, cooks[0], station.id), /Нет доступа/);
        await assert.rejects(resolveStation(db, cooks[0], 'bar'), /Нет доступа/);
        const otherCafe = await db.cafe.create({ data: { name: 'Foreign preparation stations' } });
        await runWithTenant({ cafeId: otherCafe.id }, async () => {
          const foreign = await makeUser('Foreign owner', 'OWNER');
          assert.deepEqual((await stationApi.list(foreign)).map(({ id }) => id), ['kitchen', 'bar']);
          await assert.rejects(stationApi.remove(foreign, station.id, { confirmation: station.name }), /не найдена/);
          await assert.rejects(resolveStation(db, foreign, station.id), /не найдена/);
          await assert.rejects(catalog.createCategory({ name: 'Invalid route', prepStation: station.id }, foreign), /действующую станцию/);
          await assert.rejects(staff.create({ name: 'Foreign cook', phone: '+996700000000', role: 'KITCHEN', password, prepStation: station.id }, foreign), /действующую станцию/);
        });
        const customCategory = await catalog.createCategory({ name: 'Закуски', prepStation: station.id }, owner);
        const customDish = await catalog.createDish({ name: 'Салат холодного цеха', categoryId: customCategory.id, price: 90 }, owner);
        const barDish = await catalog.createDish({ name: 'Чай', categoryId: customCategory.id, price: 50, prepStation: 'bar' }, owner);
        await assert.rejects(stationApi.update(owner, station.id, { isActive: false }), /переназначьте/);
        await assert.rejects(stationApi.remove(owner, station.id, { confirmation: station.name }), /блюда и категории/);
        const order = await newOrder([{ dishId: dishes[0].id, quantity: 1 }, { dishId: customDish.id, quantity: 1 }, { dishId: barDish.id, quantity: 1 }]);
        const [kitchenLine, customLine, barLine] = order.items;
        assert.deepEqual(order.items.map(({ prepStation }) => prepStation), ['kitchen', station.id, 'bar']);
        // The cooks are told in the background: the server first asks which stations work by paper tickets.
        for (let wait = 0; wait < 50 && !pushCalls.some(([, payload]) => payload.orderId === order.id); wait++) await new Promise((next) => setTimeout(next, 20));
        const stationPushes = pushCalls
          .filter(([, payload]) => payload.orderId === order.id)
          .map(([role, , targetCafe, prepStation]) => [role, targetCafe, prepStation]);
        assert.deepEqual(stationPushes, [
          ['KITCHEN', cafe.id, null],
          ['KITCHEN', cafe.id, station.id],
          ['BAR', cafe.id, station.id],
          ['BAR', cafe.id, null],
        ]);
        assert.deepEqual((await board.findByTab('new', station.id)).find(({ id }) => id === order.id).items.map(({ id }) => id), [customLine.id]);
        assert.ok(eventLog.some(({ event, args }) => event === 'emitToKitchen' && args[0] === 'kitchen:new_order' && args[1].voice.byStation[station.id]));
        await assert.rejects(orders.kitchenReadyItems(order.id, [kitchenLine.id], assignedCook.id, station.id), /Нет блюд/);
        await orders.stationAccept(order.id, assignedCook.id, station.id, station.name);
        await orders.kitchenReadyItems(order.id, [customLine.id], assignedCook.id, station.id);
        const finished = (await board.findByTab('ready', station.id)).find(({ id }) => id === order.id);
        assert.deepEqual(finished.items.map(({ id }) => id), [customLine.id]);
        assert.ok(finished.stationHistoryAt instanceof Date);
        assert.ok((await board.findByTab('new', 'kitchen')).some(({ id }) => id === order.id));
        await orders.cancelReadyItem(order.id, barLine.id, owner, 'Гость отменил чай');
        const cancelled = (await board.findByTab('cancelled', 'bar')).find(({ id }) => id === order.id);
        assert.deepEqual(cancelled.items.map(({ id }) => id), [barLine.id]);
        assert.equal(cancelled.items[0].rejectReason, 'Гость отменил чай');
        assert.equal((await board.findByTab('ready', station.id)).find(({ id }) => id === order.id).stationHistoryAt.getTime(), finished.stationHistoryAt.getTime());
        await assert.rejects(board.findByTab('ready', station.id, '2026-02-31'), /действительную дату/);
        await catalog.updateCategory(customCategory.id, { prepStation: 'kitchen' }, owner);
        await assert.rejects(stationApi.update(owner, station.id, { isActive: false }), /переназначьте сотрудников/);
        assert.equal((await staff.update(cook.id, { prepStation: null }, owner)).prepStation, null);
        assert.equal((await resolveStation(db, (await auth.login({ phone, password })).user)).id, 'kitchen');
        const archived = await stationApi.update(owner, station.id, { isActive: false });
        assert.equal(archived.isActive, false);
        assert.equal((await resolveStation(db, owner, station.id)).isActive, false);
        assert.ok((await board.findByTab('ready', station.id)).some(({ id }) => id === order.id));
        await assert.rejects(stationApi.remove(owner, station.id, { confirmation: station.name }), /история заказов/);
        await assert.rejects(catalog.updateCategory(customCategory.id, { prepStation: station.id }, owner), /действующую станцию/);
      });

      await t.test('an unused custom station requires the current name and removes its warehouse route', async () => {
        const stationApi = new PreparationStationsController(db, events, audit);
        const station = await stationApi.create(owner, { name: 'Станция для удаления' });
        const warehouse = await db.warehouse.create({ data: { cafeId: cafe.id, name: 'Склад станции на удаление' } });
        await db.stationWarehouse.create({ data: { cafeId: cafe.id, stationId: station.id, warehouseId: warehouse.id } });
        await assert.rejects(stationApi.remove(owner, station.id, { confirmation: 'Неверное название' }), /точное название/);
        await assert.rejects(stationApi.remove(owner, 'kitchen', { confirmation: 'Кухня' }), /в архив/);
        const renamed = await stationApi.update(owner, station.id, { name: 'Новое название станции' });
        await assert.rejects(stationApi.remove(owner, station.id, { confirmation: station.name }), /точное название/);
        assert.deepEqual(await stationApi.remove(owner, station.id, { confirmation: renamed.name }), { ok: true });
        assert.equal((await stationApi.list(owner)).some(({ id }) => id === station.id), false);
        assert.equal(await db.stationWarehouse.count({ where: { stationId: station.id } }), 0);
      });

      await t.test('built-in station settings are per cafe and archive preserves order history', async () => {
        const separate = await db.cafe.create({ data: { name: 'Built-in station lifecycle' } });
        const stationApi = new PreparationStationsController(db, events, audit);
        await runWithTenant({ cafeId: separate.id }, async () => {
          const stationOwner = await makeUser('Station owner', 'OWNER');
          const legacyCook = await makeUser('Legacy cook', 'KITCHEN');
          const staff = new StaffService(db, audit);
          const catalog = new CatalogService(db, events, audit);
          const localHall = await db.hall.create({ data: { name: 'Station hall' } });
          const table = await db.table.create({ data: { hallId: localHall.id, number: 1 } });
          const category = await catalog.createCategory({ name: 'Main' }, stationOwner);
          assert.equal(category.prepStation, 'kitchen');
          const renamed = await stationApi.update(stationOwner, 'kitchen', { name: 'Горячий цех' });
          assert.deepEqual(renamed, { id: 'kitchen', name: 'Горячий цех', isActive: true, isBuiltIn: true, orderMode: 'screen', ticketsAskedAt: null });
          assert.equal((await resolveStation(db, legacyCook)).name, 'Горячий цех');
          await assert.rejects(stationApi.update(stationOwner, 'bar', { name: 'горячий цех' }), /уже существует/);
          await assert.rejects(stationApi.update(stationOwner, 'kitchen', { isActive: false }), /блюда и категории/);
          const dish = await catalog.createDish({ name: 'Рис', categoryId: category.id, price: 50 }, stationOwner);
          const order = await orders.createFromQr({ tableId: table.id, items: [{ dishId: dish.id, quantity: 1 }] });
          await catalog.updateCategory(category.id, { prepStation: 'bar' }, stationOwner);
          await assert.rejects(stationApi.update(stationOwner, 'kitchen', { isActive: false }), /переназначьте сотрудников/);
          await staff.update(legacyCook.id, { role: 'BAR' }, stationOwner);
          await assert.rejects(stationApi.update(stationOwner, 'kitchen', { isActive: false }), /текущие заказы/);
          await orders.kitchenReadyItems(order.id, order.items.map(({ id }) => id), legacyCook.id, 'kitchen');
          const archived = await stationApi.update(stationOwner, 'kitchen', { isActive: false });
          assert.equal(archived.isActive, false);
          assert.equal((await catalog.createCategory({ name: 'New' }, stationOwner)).prepStation, 'bar');
          await assert.rejects(catalog.updateCategory(category.id, { prepStation: 'kitchen' }, stationOwner), /действующую станцию/);
          await assert.rejects(staff.update(legacyCook.id, { role: 'KITCHEN' }, stationOwner), /действующую станцию/);
          const board = new KitchenService(db, events, audit);
          assert.ok((await board.findByTab('ready', 'kitchen')).some(({ id }) => id === order.id));
          assert.equal((await stationApi.update(stationOwner, 'kitchen', { isActive: true })).name, 'Горячий цех');
          assert.equal((await stationApi.update(stationOwner, 'bar', { name: 'Напитки' })).name, 'Напитки');
        });
        assert.equal((await resolveStation(db, owner, 'kitchen')).name, 'Кухня');
        assert.equal((await resolveStation(db, owner, 'bar')).name, 'Бар');
        const empty = await db.cafe.create({ data: { name: 'Cafe without stations' } });
        await runWithTenant({ cafeId: empty.id }, async () => {
          const stationOwner = await makeUser('Owner without stations', 'OWNER');
          const catalog = new CatalogService(db, events, audit);
          await stationApi.update(stationOwner, 'kitchen', { isActive: false });
          await stationApi.update(stationOwner, 'bar', { isActive: false });
          assert.equal((await catalog.createCategory({ name: 'No preparation' }, stationOwner)).prepStation, 'none');
        });
      });

      await t.test('station sale, shared ingredients, historical returns and preparation batches', async () => {
        const warehouseApi = new WarehouseLocationsService(db, events);
        const recipes = new RecipesService(db);
        const preparation = new PreparationProductionService(db);
        const barWarehouse = await warehouseApi.save(cafe.id, 'Склад бара');
        const { locations } = await warehouseApi.list(cafe.id);
        const common = locations.find(({ isDefault }) => isDefault);
        const createIngredient = (name, stock, avgCost) => db.ingredient.create({ data: {
          name, unitType: 'count', displayUnit: 'pcs', stock, avgCost, valuationKnown: true,
        } });
        const soda = await createIngredient('Кола', 20, 5);
        const commonCup = await createIngredient('Стакан', 20, 2);
        const routeCategory = await db.category.create({ data: { name: 'Drinks', prepStation: 'bar' } });
        const drink = await db.dish.create({ data: { name: 'Напиток', categoryId: routeCategory.id, price: 50 } });
        await warehouseApi.transfer({ ingredientId: soda.id, fromWarehouseId: common.id, toWarehouseId: barWarehouse.id, quantity: 10, unit: 'pcs' });
        await warehouseApi.route(owner, 'bar', barWarehouse.id);
        await recipes.addItem(drink.id, { ingredientId: soda.id, amount: 1 });
        await recipes.addItem(drink.id, { ingredientId: commonCup.id, amount: 1, fromCommonWarehouse: true });
        assert.equal((await recipes.getByDish(drink.id)).foodCost, 7);
        await settings.update({ allowNegativeIngredientStock: false }, owner);
        await assert.rejects(newOrder([{ dishId: drink.id, quantity: 11 }]), /Недостаточно сырья/);
        await settings.update({ allowNegativeIngredientStock: true }, owner);
        const commonStock = async (id) => Number((await db.ingredient.findUniqueOrThrow({ where: { id } })).stock);
        const routedStock = async (id) => Number((await db.warehouseStock.findUniqueOrThrow({
          where: { warehouseId_ingredientId: { warehouseId: barWarehouse.id, ingredientId: id } },
        })).stock);
        const order = await newOrder([{ dishId: drink.id, quantity: 3 }]);
        assert.deepEqual([await routedStock(soda.id), await commonStock(soda.id), await commonStock(commonCup.id)], [7, 10, 17]);
        await warehouseApi.route(owner, 'bar', null);
        const sodaRow = (await recipes.getByDish(drink.id)).items.find(({ ingredientId }) => ingredientId === soda.id);
        await recipes.updateItem(sodaRow.id, { amount: 2, unit: 'pcs' });
        const reduced = await orders.editOrder(order.id, owner, [{ id: order.items[0].id, dishId: drink.id, quantity: 2 }], undefined, 'Одна порция отменена');
        assert.deepEqual([await routedStock(soda.id), await commonStock(commonCup.id)], [8, 18]);
        const remaining = reduced.items.find(({ status }) => status !== 'cancelled');
        await orders.cancelReadyItem(order.id, remaining.id, owner, 'Заказ отменён');
        assert.deepEqual([await routedStock(soda.id), await commonStock(soda.id), await commonStock(commonCup.id)], [10, 10, 20]);
        await recipes.removeItem(sodaRow.id);
        await orders.adminUpdateStatus(order.id, owner, 'sent_to_kitchen');
        assert.equal(await commonStock(commonCup.id), 17);
        await orders.adminUpdateStatus(order.id, owner, 'cancelled', 'Повторная отмена');
        assert.equal(await commonStock(commonCup.id), 20);
        const prepared = await preparation.create({ name: 'Сироп', unit: 'l' });
        await preparation.saveRecipe(prepared.id, {
          outputQuantity: 1, outputUnit: 'l', items: [{ ingredientId: soda.id, quantity: 2, unit: 'pcs' }],
        });
        const batch = await preparation.produce(prepared.id, { quantity: 0.5, unit: 'l', warehouseId: barWarehouse.id });
        assert.equal(batch.totalCost, 5);
        assert.equal(await routedStock(soda.id), 9);
        assert.equal(await routedStock(prepared.id), 500);
        assert.equal(await commonStock(prepared.id), 0);
        assert.equal((await preparation.list(barWarehouse.id)).find(({ id }) => id === prepared.id).avgCost, 10);
        await assert.rejects(preparation.produce(prepared.id, { quantity: 100, unit: 'l', warehouseId: barWarehouse.id }), /Недостаточно сырья/);
        assert.equal(await routedStock(soda.id), 9);
        assert.equal(await routedStock(prepared.id), 500);
        const outside = await db.cafe.create({ data: { name: 'Outside preparation' } });
        await runWithTenant({ cafeId: outside.id }, async () => {
          assert.deepEqual(await preparation.list(), []);
          await assert.rejects(preparation.getRecipe(prepared.id), /не найден/);
        });
      });

      await t.test('live policy update is scoped to cafe and emits settings sync', async () => {
        await setPolicy({ cooking: { cancel: false, edit: true } });
        assert.deepEqual((await settings.getPublic()).waiterOrderPermissions.cooking, { cancel: false, edit: true });
        assert.ok(eventLog.some(e => e.event === 'emitBroadcast' && e.args[0] === 'settings:updated'));
        const other = await db.cafe.create({ data: { name: 'Other cafe' } });
        await runWithTenant({ cafeId: other.id }, async () => {
          assert.deepEqual((await settings.getPublic()).waiterOrderPermissions.cooking, { cancel: true, edit: true });
        });
      });

      await t.test('direct cancellation and edit removal/reduction/replacement cannot bypass cooking policy', async () => {
        const order = await newOrder([{ dishId: dishes[0].id, quantity: 2 }, { dishId: dishes[1].id, quantity: 1 }]);
        await orders.stationAccept(order.id, cooks[0].id, 'kitchen');
        await assert.rejects(orders.cancelOrder(order.id, waiter, 'Отказ гостя'), /Отмена запрещена/);
        await assert.rejects(orders.cancelReadyItem(order.id, order.items[0].id, waiter, 'Отказ гостя'), /Отмена запрещена/);
        await assert.rejects(orders.editOrder(order.id, waiter, [{ ...editLine(order.items[0]), quantity: 1 }, editLine(order.items[1])], undefined, 'Уменьшение'), /Отмена запрещена/);
        await assert.rejects(orders.editOrder(order.id, waiter, [editLine(order.items[1])], undefined, 'Удаление'), /Отмена запрещена/);
        await assert.rejects(orders.editOrder(order.id, waiter, [{ ...editLine(order.items[0]), dishId: dishes[2].id }, editLine(order.items[1])], undefined, 'Замена'), /Отмена запрещена/);
        const edited = await orders.editOrder(order.id, waiter, [{ ...editLine(order.items[0]), comment: 'Без соли' }, editLine(order.items[1])]);
        const kept = edited.items.find(i => i.id === order.items[0].id);
        assert.equal(kept.status, 'cooking');
        assert.equal(kept.comment, 'Без соли');
      });

      await t.test('editing retains unaffected progress and creates only genuinely new portions', async () => {
        const order = await newOrder();
        await orders.stationAccept(order.id, cooks[0].id, 'kitchen');
        const edited = await orders.editOrder(order.id, waiter, [{ ...editLine(order.items[0]), quantity: 3 }, { dishId: dishes[1].id, quantity: 1 }]);
        const old = edited.items.find(i => i.id === order.items[0].id);
        assert.equal(old.status, 'cooking'); assert.equal(old.quantity, 2);
        const fresh = edited.items.filter(i => i.id !== old.id);
        assert.equal(fresh.length, 2); assert.ok(fresh.every(i => i.status === 'new'));
        assert.ok(await db.kitchenEvent.findFirst({ where: { orderId: edited.id, type: 'change' } }));
      });

      await t.test('a cook starts single dishes: the rest stay new and the order moves to work', async () => {
        const order = await newOrder([{ dishId: dishes[0].id, quantity: 1 }, { dishId: dishes[1].id, quantity: 1 }]);
        const [first, second] = order.items;
        const board = new KitchenService(db, events, audit);
        const started = await orders.stationAccept(order.id, cooks[0].id, 'kitchen', undefined, [first.id]);
        assert.equal(started.items.find(i => i.id === first.id).status, 'cooking');
        assert.equal(started.items.find(i => i.id === second.id).status, 'new');
        assert.ok((await board.findByTab('in_work', 'kitchen')).some(o => o.id === order.id));
        assert.ok(!(await board.findByTab('new', 'kitchen')).some(o => o.id === order.id));
        const before = eventLog.length;
        const all = await orders.stationAccept(order.id, cooks[0].id, 'kitchen', undefined, [second.id]);
        assert.ok(all.items.every(i => i.status === 'cooking'));
        // The waiter was told once, with the first dish: the second start carries no message for them.
        assert.ok(eventLog.slice(before).every(e => !e.args.some(a => a && typeof a === 'object' && (a.message || a.voice?.waiterText))));
      });

      await t.test('a cook accepts the order first and starts dishes later, each with its own start time', async () => {
        const order = await newOrder([{ dishId: dishes[0].id, quantity: 1 }, { dishId: dishes[1].id, quantity: 1 }]);
        const [first, second] = order.items;
        const board = new KitchenService(db, events, audit);
        const accepted = await orders.stationAccept(order.id, cooks[0].id, 'kitchen', undefined, [], true);
        assert.ok(accepted.items.every(i => i.status === 'accepted'));
        const started = await orders.stationAccept(order.id, cooks[0].id, 'kitchen', undefined, [first.id]);
        assert.equal(started.items.find(i => i.id === first.id).status, 'cooking');
        assert.equal(started.items.find(i => i.id === second.id).status, 'accepted');
        const shown = (await board.findByTab('in_work', 'kitchen')).find(o => o.id === order.id);
        assert.ok(shown.items.find(i => i.id === first.id).cookingStartedAt);
        assert.equal(shown.items.find(i => i.id === second.id).cookingStartedAt, null);
      });

      await t.test('partial cancellation stays explicit; full cancellation checks every affected item', async () => {
        await setPolicy({});
        const order = await newOrder([{ dishId: dishes[0].id, quantity: 1 }, { dishId: dishes[1].id, quantity: 1 }]);
        await orders.kitchenReadyItem(order.id, order.items[0].id, cooks[0].id);
        await assert.rejects(orders.cancelOrder(order.id, waiter, 'Отказ'), /Отмена запрещена/);
        const partial = await orders.cancelReadyItem(order.id, order.items[1].id, waiter, 'Гость передумал');
        assert.equal(partial.status, 'ready'); assert.equal(Number(partial.finalAmount), 100);
        assert.equal(partial.items.find(i => i.id === order.items[1].id).status, 'cancelled');
        const history = await db.kitchenEvent.findFirst({ where: { orderId: partial.id, type: 'cancel' } });
        assert.equal(history.createdById, waiter.id); assert.equal(history.reason, 'Гость передумал'); assert.ok(history.createdAt);
        await setPolicy({ ready: { cancel: true, edit: false } });
        const cancelled = await orders.cancelReadyItem(order.id, order.items[0].id, waiter, 'Отмена остатка');
        assert.equal(cancelled.status, 'cancelled');
      });

      await t.test('HTTP-shaped edit keeps an unchanged ready line when absent takeaway and null comment normalize to defaults', async () => {
        await setPolicy({});
        const order = await newOrder([{ dishId: dishes[0].id, quantity: 1 }, { dishId: dishes[1].id, quantity: 1 }]);
        await orders.kitchenReadyItem(order.id, order.items[0].id, cooks[0].id);
        const edited = await orders.editOrder(order.id, waiter, order.items.map(i => ({ id: i.id, dishId: i.dishId, quantity: i.dishId === dishes[1].id ? 2 : 1 })), '', 'Гость добавил пиццу');
        assert.equal(edited.items.find(i => i.id === order.items[0].id).status, 'ready');
        assert.equal(edited.items.filter(i => i.dishId === dishes[1].id).reduce((n, i) => n + i.quantity, 0), 2);
        assert.equal(edited.status, 'sent_to_kitchen');
      });

      await t.test('quantity decrease preserves live item and records cancelled quantity without duplicate stock returns', async () => {
        await setPolicy({});
        const before = (await db.dish.findUnique({ where: { id: dishes[0].id } })).stock;
        const ingredientsBefore = Number((await db.ingredient.findUnique({ where: { id: ingredient.id } })).stock);
        const order = await newOrder();
        const reduced = await orders.editOrder(order.id, waiter, [{ ...editLine(order.items[0]), quantity: 1 }], undefined, 'Одна порция лишняя');
        assert.equal(reduced.items.find(i => i.id === order.items[0].id).quantity, 1);
        assert.equal(reduced.items.filter(i => i.status === 'cancelled').reduce((n, i) => n + i.quantity, 0), 1);
        await orders.cancelOrder(order.id, waiter, 'Отмена остатка');
        assert.equal((await db.dish.findUnique({ where: { id: dishes[0].id } })).stock, before);
        assert.equal(Number((await db.ingredient.findUnique({ where: { id: ingredient.id } })).stock), ingredientsBefore);
      });

      await t.test('partial kitchen rejection and cancellation of the remainder return each portion exactly once', async () => {
        const before = Number((await db.ingredient.findUnique({ where: { id: ingredient.id } })).stock);
        const order = await newOrder();
        await orders.kitchenRejectItems(order.id, [order.items[0].id], cooks[0].id, 'Нет продукта', undefined, 'kitchen', [], [{ itemId: order.items[0].id, quantity: 1 }]);
        await orders.cancelOrder(order.id, waiter, 'Отмена остатка');
        assert.equal(Number((await db.ingredient.findUnique({ where: { id: ingredient.id } })).stock), before);
      });

      await t.test('real simultaneous cook and waiter requests serialize to one valid outcome', async () => {
        await setPolicy({ cooking: { cancel: false } });
        for (let attempt = 0; attempt < 6; attempt++) {
          const order = await newOrder();
          let release; let acquired;
          const held = new Promise(resolve => { acquired = resolve; });
          const gate = new Promise(resolve => { release = resolve; });
          const blocker = db.$transaction(async tx => { await lockOrder(tx, order.id); acquired(); await gate; });
          await held;
          const pending = Promise.allSettled([
            orders.stationAccept(order.id, cooks[0].id, 'kitchen'),
            orders.cancelReadyItem(order.id, order.items[0].id, waiter, 'Одновременно'),
          ]);
          release(); await blocker;
          const results = await pending;
          assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
          const final = await orders.findById(order.id);
          assert.ok(['cooking', 'cancelled'].includes(final.status));
          assert.equal(final.items[0].status, final.status);
        }
      });

      await t.test('moving a served order while sending it to payment updates its current table', async (subtest) => {
        const order = await newOrder();
        const target = await db.table.create({ data: { hallId: hall.id, number: tableNumber++ } });
        await db.orderItem.updateMany({ where: { orderId: order.id }, data: { status: 'served' } });
        await db.order.update({ where: { id: order.id }, data: { status: 'served' } });
        const findById = orders.findById.bind(orders);
        subtest.mock.method(orders, 'findById', async (id) => {
          const beforeMove = await findById(id);
          await orders.moveTable(order.tableId, target.id, waiter);
          return beforeMove;
        }, { times: 1 });

        const pending = await orders.toPayment(order.id, waiter.id);
        assert.equal(pending.tableId, target.id);
        assert.equal(pending.table.status, 'waiting_payment');
        assert.equal((await db.table.findUniqueOrThrow({ where: { id: order.tableId } })).status, 'free');
      });

      await t.test('concurrent tenders and split payment retries create one recorded checkout', async () => {
        const order = await newOrder();
        await db.orderItem.updateMany({ where: { orderId: order.id }, data: { status: 'served' } });
        await db.order.update({ where: { id: order.id }, data: { status: 'served' } });
        const methods = ['cash', 'card'];
        const attempts = await Promise.allSettled(methods.map((method) => orders.markPaid(order.id, waiter, method)));
        const accepted = attempts.findIndex((attempt) => attempt.status === 'fulfilled');
        assert.notEqual(accepted, -1);
        assert.equal(attempts[1 - accepted].reason?.status, 409);
        const method = methods[accepted];
        assert.equal((await orders.markPaid(order.id, waiter, method)).paymentMethod, method);
        const payments = await db.payment.findMany({ where: { orderId: order.id } });
        assert.equal(payments.length, 1);
        assert.equal(payments[0].method, method);
        const receipt = await db.financeEntry.findFirstOrThrow({
          where: { sourceKey: 'sale:' + payments[0].id }, include: { account: true },
        });
        assert.equal(receipt.account.type, method === 'cash' ? 'cash' : 'noncash');
        assert.ok(receipt.amount.eq(payments[0].amount));
        assert.deepEqual(
          auditLog.filter(({ actionType, orderId }) => actionType === 'ORDER_PAID' && orderId === order.id)
            .map(({ metadata }) => metadata.method),
          [method],
        );

        const split = await newOrder();
        await db.orderItem.updateMany({ where: { orderId: split.id }, data: { status: 'served' } });
        await db.order.update({ where: { id: split.id }, data: { status: 'served' } });
        const parts = [{ method: 'cash', amount: 50 }, { method: 'card', amount: +split.finalAmount - 50 }];
        await Promise.all([
          orders.markPaid(split.id, waiter, 'mixed', parts, 'split'),
          orders.markPaid(split.id, waiter, 'mixed', [...parts].reverse(), 'split'),
        ]);
        await assert.rejects(orders.markPaid(split.id, waiter, 'mixed', [
          { method: 'cash', amount: 60 }, { method: 'card', amount: +split.finalAmount - 60 },
        ], 'split'), { status: 409 });
        assert.equal(await db.payment.count({ where: { orderId: split.id } }), 2);
        assert.equal(auditLog.filter(({ actionType, orderId }) => actionType === 'ORDER_PAID' && orderId === split.id).length, 1);
      });

      await t.test('payment and tenant barriers still apply even when all waiter stages are enabled', async () => {
        const order = await newOrder();
        await db.orderItem.updateMany({ where: { orderId: order.id }, data: { status: 'served' } });
        await db.order.update({ where: { id: order.id }, data: { status: 'served' } });
        await orders.markPaid(order.id, waiter, 'cash');
        const payment = await db.payment.findFirstOrThrow({ where: { orderId: order.id, status: 'paid' } });
        await orders.markPaid(order.id, waiter, 'cash');
        const sourceKey = 'sale:' + payment.id;
        const sale = await db.financeEntry.findFirstOrThrow({ where: { sourceKey }, include: { account: true } });
        assert.equal(sale.account.type, 'cash');
        assert.equal(sale.account.cafeId, cafe.id);
        assert.ok(sale.amount.eq(payment.amount));
        await assert.rejects(orders.cancelOrder(order.id, owner, 'Нельзя без возврата'), /оплачен/);
        await assert.rejects(orders.editOrder(order.id, waiter, [editLine(order.items[0])]), /оплачен/);
        await runWithTenant({ cafeId: 'another-cafe' }, async () => {
          await assert.rejects(orders.cancelReadyItem(order.id, order.items[0].id, owner, 'Cross tenant'), /не найден/);
        });
        assert.equal((await orders.findById(order.id)).status, 'paid');
        await assert.rejects(orders.adminUpdateStatus(order.id, owner, 'served'), /оформите возврат в карточке заказа/);
        const refunds = new OrderRefundsService(db, audit, events, new IngredientStockService());
        const quote = await refunds.quote(owner, order.id, {});
        const requestId = randomUUID();
        const refund = {
          requestId, quoteVersion: quote.version, reason: 'Возврат оплаченного заказа', approval: { fundsReturned: true },
        };
        await refunds.create(owner, order.id, refund, true);
        await refunds.create(owner, order.id, refund, true);
        const entries = await db.financeEntry.findMany({ where: { sourceKey: { in: [sourceKey, 'refund:' + requestId + ':0'] } } });
        assert.equal(entries.length, 2);
        assert.ok(entries.every(({ accountId }) => accountId === sale.accountId));
        assert.ok(entries.reduce((total, { amount }) => total.add(amount), sale.amount.mul(0)).isZero());
        const returned = await orders.findById(order.id);
        assert.equal(returned.payments.length, 1);
        const retainedPayment = await db.payment.findUniqueOrThrow({ where: { id: payment.id } });
        assert.equal(retainedPayment.status, 'paid');
        assert.ok(retainedPayment.refundedAmount.eq(payment.amount));
        assert.equal(returned.status, 'paid');
        assert.equal(returned.paymentStatus, 'refunded');
        await assert.rejects(orders.cancelOrder(order.id, owner, 'Отмена после возврата'), /оплачен/);
      });

      await t.test('rounded checkout records the same line amounts for payment, tax and refunds', async () => {
        await settings.update({ taxesEnabled: true, roundOrderTotal: true }, owner);
        const lines = [];
        for (const idx of [1, 2, 3]) {
          const tax = await db.menuTax.create({ data: { name: 'Tax ' + idx, type: 'turnover', rate: 10 } });
          const dish = await db.dish.create({ data: { name: 'Taxable ' + idx, categoryId: category.id, price: '0.67', taxId: tax.id } });
          lines.push({ dishId: dish.id, quantity: 1 });
        }
        const order = await newOrder(lines);
        await db.orderItem.updateMany({ where: { orderId: order.id }, data: { status: 'served' } });
        await db.order.update({ where: { id: order.id }, data: { status: 'served' } });
        const paid = await orders.markPaid(order.id, waiter, 'cash');
        const taxes = await db.orderTax.findMany({ where: { orderId: order.id } });
        assert.equal(taxes.length, 3);
        assert.ok(taxes.reduce((sum, row) => sum.add(row.salesAmount), paid.finalAmount.mul(0)).eq(paid.finalAmount));
        assert.equal(paid.finalAmount.toString(), '2');

        const refunds = new OrderRefundsService(db, audit, events, new IngredientStockService());
        for (const row of taxes) {
          const [itemId] = Object.keys(row.itemAmounts);
          const quote = await refunds.quote(owner, order.id, { itemId });
          assert.equal(quote.amount, row.salesAmount.toFixed(2));
        }
        await settings.update({ taxesEnabled: false, roundOrderTotal: false }, owner);
      });

      await t.test('discounted VAT matches the receipt and refund report after the directory rate changes', async () => {
        await settings.update({ taxesEnabled: true }, owner);
        const taxes = new TaxesService(db, audit);
        const tax = await taxes.save({ name: 'VAT snapshot', type: 'vat', rate: 12 }, owner);
        const taxable = await db.category.create({ data: { name: 'VAT category', taxId: tax.id } });
        const dish = await db.dish.create({ data: { categoryId: taxable.id, name: 'Discounted dish', price: 140,
          discountType: 'percent', discountValue: 20 } });
        const order = await newOrder([{ dishId: dish.id, quantity: 1 }]);
        assert.equal(order.discountAmount.toString(), '28');
        assert.equal(order.finalAmount.toString(), '112');
        await db.orderItem.updateMany({ where: { orderId: order.id }, data: { status: 'served' } });
        await db.order.update({ where: { id: order.id }, data: { status: 'served' } });
        const paid = await orders.markPaid(order.id, waiter, 'cash');
        assert.equal(paid.payments[0].amount.toString(), '112');

        await taxes.save({ name: 'VAT snapshot', type: 'vat', rate: 15 }, owner, tax.id);
        const payments = new PaymentsService(db, orders, settings);
        await db.order.update({ where: { id: order.id }, data: { comment: 'EDU QA · Спасибо' } });
        const before = await payments.receipt(owner, order.id);
        assert.equal(before.comment, null);
        assert.equal(before.receiptPrintTaxTotals, false);
        // «Напечатать товарный чек» is ticked by default; the owner can still switch it off.
        assert.equal((await settings.getPublic()).receiptAutoPrint, true);
        await settings.update({ receiptAutoPrint: false }, owner);
        assert.equal((await settings.getPublic()).receiptAutoPrint, false);
        await settings.update({ receiptAutoPrint: true, receiptPrintComment: true, receiptPrintTaxTotals: true }, owner);
        assert.equal((await settings.getPublic()).receiptAutoPrint, true);
        const receipt = await payments.receipt(owner, order.id);
        assert.equal(receipt.comment, 'EDU QA · Спасибо');
        assert.equal(receipt.receiptPrintTaxTotals, true);
        assert.deepEqual(receipt.taxes.map(({ rate, salesAmount, amount }) => [String(rate), String(salesAmount), String(amount)]),
          [['12', '112', '12']]);
        await settings.update({ receiptAutoPrint: false, receiptPrintComment: false, receiptPrintTaxTotals: false }, owner);
        const refunds = new OrderRefundsService(db, audit, events, new IngredientStockService());
        const quote = await refunds.quote(owner, order.id, {});
        assert.equal(quote.amount, '112.00');
        await refunds.create(owner, order.id, { requestId: randomUUID(), quoteVersion: quote.version,
          reason: 'Full VAT receipt refund', approval: { fundsReturned: true } }, true);
        const report = (await taxes.report({})).filter(({ taxId }) => taxId === tax.id);
        assert.deepEqual(report.map(({ kind, rate, salesAmount, amount }) => [kind, rate, String(salesAmount), String(amount)]),
          [['nonFiscal', 12, '112', '12'], ['reversal', 12, '-112', '-12']]);
        await settings.update({ taxesEnabled: false }, owner);
      });

      await t.test('waiter history pages through tied timestamps and stays scoped to the waiter and cafe', async () => {
        const historyWaiter = await makeUser('History waiter', 'WAITER');
        const table = await db.table.create({ data: { hallId: hall.id, number: tableNumber++ } });
        const createdAt = new Date('2025-01-02T10:00:00.000Z');
        const orderData = {
          tableId: table.id,
          waiterId: historyWaiter.id,
          businessDate: createdAt,
          createdAt,
          finalAmount: '50.25',
        };
        const ownOrders = Array.from({ length: 32 }, (_, index) => ({
          ...orderData,
          id: randomUUID(),
          orderNumber: String(index + 1),
          status: ['paid', 'cancelled'][index % 2],
          createdAt: index === 31 ? new Date('2025-01-01T10:00:00.000Z') : createdAt,
        }));
        await db.order.createMany({ data: [
          ...ownOrders,
          { ...orderData, waiterId: waiter.id, orderNumber: '33' },
        ] });
        const foreignCafe = await db.cafe.create({ data: { name: 'Foreign history cafe' } });
        await runWithTenant({ cafeId: foreignCafe.id }, async () => {
          const foreignHall = await db.hall.create({ data: { name: 'Foreign hall' } });
          const foreignTable = await db.table.create({ data: { hallId: foreignHall.id, number: 1 } });
          await db.order.create({ data: { ...orderData, tableId: foreignTable.id, orderNumber: '1' } });
        });

        const expected = ownOrders
          .sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id))
          .map((order) => order.id);
        const first = await orders.waiterOrderHistory(historyWaiter.id);
        assert.deepEqual(first.items.map((order) => order.id), expected.slice(0, 30));
        assert.ok(first.nextCursor);
        assert.equal(first.items[0].tableNumber, table.number);
        assert.equal(first.items[0].finalAmount, '50.25');
        assert.ok(first.items.some((order) => order.status === 'paid'));
        assert.ok(first.items.some((order) => order.status === 'cancelled'));

        // A transfer between pages should not invalidate the previously issued cursor.
        await db.order.update({ where: { id: expected[29] }, data: { waiterId: waiter.id } });
        const second = await orders.waiterOrderHistory(historyWaiter.id, first.nextCursor);
        assert.deepEqual(second.items.map((order) => order.id), expected.slice(30));
        assert.equal(second.nextCursor, null);
        assert.deepEqual(await orders.waiterOrderHistory(owner.id), { items: [], nextCursor: null });
        await assert.rejects(orders.waiterOrderHistory(historyWaiter.id, 'invalid'), { status: 400 });
      });
      await t.test('split tender and partial refunds keep each rate taxable base in step with the refunded item cents', async () => {
        await settings.update({ taxesEnabled: true, roundOrderTotal: true, payCash: true, payCard: true, payQr: true }, owner);
        const taxes = new TaxesService(db, audit);
        const vat = await taxes.save({ name: 'Partial VAT', type: 'vat', rate: 12 }, owner);
        const turnover = await taxes.save({ name: 'Partial turnover', type: 'turnover', rate: 4 }, owner);
        const dishes = await Promise.all([vat, vat, turnover].map((tax, i) => db.dish.create({ data: {
          name: 'Partial refund item ' + i, categoryId: category.id, price: '33.34', taxId: tax.id,
        } })));
        const order = await newOrder(dishes.map(({ id }) => ({ dishId: id, quantity: 3 })));
        await db.orderItem.updateMany({ where: { orderId: order.id }, data: { status: 'served' } });
        await db.order.update({ where: { id: order.id }, data: { status: 'served' } });
        const paid = await orders.markPaid(order.id, waiter, 'mixed', [
          { method: 'cash', amount: 150 }, { method: 'card', amount: 100 }, { method: 'qr', amount: 50 },
        ], 'split');
        assert.equal(String(paid.finalAmount), '300');

        const refunds = new OrderRefundsService(db, audit, events, new IngredientStockService());
        for (const item of order.items) {
          const selection = { itemId: item.id, quantity: 1 };
          const quote = await refunds.quote(owner, order.id, selection);
          const input = { ...selection, requestId: randomUUID(), reason: 'One unit of each item', quoteVersion: quote.version,
            approval: { fundsReturned: true } };
          const refund = await refunds.create(owner, order.id, input, true);
          assert.equal((await refunds.create(owner, order.id, input, true)).id, refund.id);
          const posted = await db.orderRefund.findUniqueOrThrow({ where: { id: refund.id } });
          assert.equal(quote.amount, '33.33');
          assert.equal(posted.taxReversals[0].salesAmount, quote.amount);
        }
        const remaining = await refunds.quote(owner, order.id, {});
        assert.equal(remaining.amount, '200.01');
        const relevant = (await taxes.report({ kind: 'reversal' })).filter((row) => [vat.id, turnover.id].includes(row.taxId));
        assert.deepEqual(relevant.map((row) => [row.type, String(row.salesAmount), String(row.amount)]).sort(), [
          ['turnover', '-33.33', '-1.33'], ['vat', '-66.66', '-7.14'],
        ]);
      });
      assert.ok(initialSettings.cafeId === cafe.id);
    });
  } finally {
    await db.$disconnect();
  }
});
