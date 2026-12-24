require('ts-node/register/transpile-only');
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { runWithTenant, tenantPrismaMiddleware } = require('../src/tenant/tenant-context.ts');
const { OrdersService } = require('../src/orders/orders.service.ts');
const { OrderRefundsService } = require('../src/orders/order-refunds.service.ts');
const { PaymentsService } = require('../src/payments/payments.service.ts');
const { PaymentsController } = require('../src/payments/payments.controller.ts');
const { SettingsService } = require('../src/settings/settings.service.ts');
const { IngredientStockService } = require('../src/warehouse/ingredient-stock.service.ts');
const { PromotionsController } = require('../src/admin/promotions.controller.ts');
const { getDefaultPermissionsByRole } = require('../src/common/permissions.ts');
const { projectWorkspaceUser } = require('../src/common/workspace-access.ts');
const { LoyaltyAdminService } = require('../src/loyalty/loyalty-admin.service.ts');
const { LoyaltyTillController } = require('../src/loyalty/loyalty-till.controller.ts');
const { clientReport } = require('../src/loyalty/loyalty-report.ts');
const { newCardNumber } = require('../src/loyalty/card-number.ts');
const { useSenders } = require('../src/loyalty/guest-push.ts');

const url = process.env.ORDER_FEATURE_TEST_DATABASE_URL;
if (url && (!['localhost', '127.0.0.1'].includes(new URL(url).hostname) || !new URL(url).pathname.includes('test'))) {
  throw new Error('Only a dedicated local test database is allowed');
}

test('PostgreSQL: ordo + at the till — bonuses, discount groups, levels, exclusions, returns and the report of a client', { skip: !url }, async (t) => {
  const db = new PrismaClient({ datasourceUrl: url });
  db.$use(tenantPrismaMiddleware);
  const cafe = await db.cafe.create({ data: { name: 'Loyalty QA ' + randomUUID() } });
  const otherCafe = await db.cafe.create({ data: { name: 'Loyalty QA other ' + randomUUID() } });
  try {
    await runWithTenant({ cafeId: cafe.id }, async () => {
      const auditLog = [];
      const events = new Proxy({}, { get: () => () => {} });
      const audit = { log: async (entry) => { auditLog.push(entry); } };
      const push = { notifyRole: async () => {}, notifyUser: async () => {}, notifyWaiter: async () => {} };
      const settings = new SettingsService(db, audit, events);
      const orders = new OrdersService(db, events, { shiftForTerminalOrder: async () => null }, push, settings,
        { recalculateDishes: async () => {} }, audit, new IngredientStockService());
      const payments = new PaymentsController(new PaymentsService(db, orders, settings));
      const refunds = new OrderRefundsService(db, audit, events, new IngredientStockService());
      const loyalty = new LoyaltyAdminService(db, audit);
      const till = new LoyaltyTillController(db, settings);
      await settings.ensure();

      const waiterUser = await db.user.create({ data: { role: 'WAITER', phone: randomUUID(), name: 'Официант', passwordHash: 'fixture' } });
      const waiter = projectWorkspaceUser({ id: waiterUser.id, role: 'WAITER', name: 'Официант', phone: waiterUser.phone, cafeId: cafe.id,
        permissions: getDefaultPermissionsByRole('WAITER') }, 'terminal');
      const ownerUser = await db.user.create({ data: { role: 'OWNER', phone: randomUUID(), name: 'Владелец', passwordHash: 'fixture' } });
      const owner = { id: ownerUser.id, role: 'OWNER', name: 'Владелец', cafeId: cafe.id };

      const hall = await db.hall.create({ data: { name: 'Зал' } });
      const drinks = await db.category.create({ data: { name: 'Напитки', prepStation: 'none' } });
      const alcohol = await db.category.create({ data: { name: 'Алкоголь', prepStation: 'none', parentId: drinks.id } });
      const tea = await db.dish.create({ data: { name: 'Чай', categoryId: drinks.id, price: '60' } });
      const cake = await db.dish.create({ data: { name: 'Торт', categoryId: drinks.id, price: '150' } });
      const beer = await db.dish.create({ data: { name: 'Пиво', categoryId: alcohol.id, price: '200' } });
      let nextTable = 1;
      const served = async (items = [{ dishId: tea.id, quantity: 2 }, { dishId: cake.id, quantity: 1 }]) => {
        const table = await db.table.create({ data: { hallId: hall.id, number: nextTable++ } });
        const order = await orders.create(waiter, { tableId: table.id, idempotencyKey: randomUUID(), items });
        return orders.served(order.id, waiter.id);
      };
      const client = (id) => db.loyaltyClient.findUniqueOrThrow({ where: { id } });
      const figures = async (id) => { const row = await client(id); return [Number(row.balance), Number(row.totalPaid), row.checks]; };
      const bookkept = async (id) => Number((await db.loyaltyEntry.aggregate({ where: { clientId: id }, _sum: { amount: true } }))._sum.amount ?? 0);

      await t.test('not connected: no guests at the till; connecting makes a group for newcomers, reconnecting keeps everything', async () => {
        await assert.rejects(till.identify(waiter, { code: newCardNumber() }), { status: 409 });
        await assert.rejects(loyalty.groups(cafe.id).then(() => loyalty.programs(cafe.id)), { status: 409 });
        // The first time the cabinet starts from the menu the guests already have: the QR one, while the online one is off.
        await db.qrMenuSettings.create({ data: { channel: 'qr', telegram: 'cafe_qr', phone: '+996 555 000 111' } });
        await db.qrMenuSettings.create({ data: { channel: 'online', enabled: false, telegram: 'cafe_online' } });
        await db.dish.update({ where: { id: cake.id }, data: { qrVisible: false, qrSortOrder: 3 } });
        await db.dish.update({ where: { id: tea.id }, data: { onlineVisible: false } });
        assert.equal((await loyalty.connect(cafe.id, owner)).connected, true);
        const shown = async (id) => { const row = await db.dish.findUniqueOrThrow({ where: { id } }); return [row.ordoVisible, row.ordoSortOrder]; };
        assert.deepEqual([await shown(cake.id), await shown(tea.id)], [[false, 3], [true, null]]);
        assert.deepEqual((({ telegram, phone, email }) => [telegram, phone, email])((await loyalty.cabinet(cafe.id)).cafe), ['cafe_qr', '+996 555 000 111', null]);
        await db.dish.update({ where: { id: cake.id }, data: { ordoVisible: true } });
        assert.deepEqual((await loyalty.groups(cafe.id)).map(({ name, program, percent, isDefault }) => [name, program, percent, isDefault]), [['Гости', 'bonus', 5, true]]);
        await loyalty.disconnect(cafe.id, owner);
        assert.equal((await loyalty.status(cafe.id)).connected, false);
        await loyalty.connect(cafe.id, owner);
        // Connected again, it has what it had.
        assert.deepEqual(await shown(cake.id), [true, 3]);
        assert.equal((await loyalty.groups(cafe.id)).length, 1);
      });

      const [newcomers] = await loyalty.groups(cafe.id);
      const programs = (patch) => loyalty.updatePrograms(cafe.id, { maxBonusPercent: 50, welcomeBonus: 100, bonusLevels: false, discountLevels: false, levels: [], ...patch }, owner);
      await programs({});
      const guest = await db.loyaltyGuest.create({ data: { cardNumber: newCardNumber(), firstName: 'Айбек', lastName: 'Асанов' } });
      let aibek;

      await t.test('the card shown for the first time makes a client with the welcome bonus, once; the search finds them', async () => {
        const shown = await Promise.all([1, 2, 3].map(() => till.identify(waiter, { code: `${guest.cardNumber.slice(0, 4)} ${guest.cardNumber.slice(4)}` })));
        assert.equal(new Set(shown.map(({ id }) => id)).size, 1);
        aibek = shown[0].id;
        assert.deepEqual([shown[0].name, shown[0].balance, shown[0].program, shown[0].percent], ['Айбек Асанов', 100, 'bonus', 5]);
        assert.deepEqual(await figures(aibek), [100, 0, 0]);
        assert.equal(await bookkept(aibek), 100);
        const wrong = guest.cardNumber.slice(0, 7) + ((Number(guest.cardNumber[7]) + 1) % 10);
        await assert.rejects(till.identify(waiter, { code: wrong }), { status: 404 });
        for (const q of ['айбек', guest.cardNumber.slice(0, 5)]) assert.deepEqual((await till.search(waiter, q)).map(({ id }) => id), [aibek]);
        assert.deepEqual(await till.search(waiter, 'а'), []);
        assert.equal((await runWithTenant({ cafeId: otherCafe.id }, async () => await db.loyaltyClient.count({ where: { id: aibek } }))), 0);
      });

      await t.test('payment with bonuses: the quote, the check, the balance; a repeat and a double tap change nothing more', async () => {
        const order = await served();
        const quote = await payments.quote(waiter, order.id, { clientId: aibek, bonuses: 100 });
        assert.deepEqual([quote.finalAmount, quote.loyalty.spent, quote.loyalty.maxSpend, quote.loyalty.earned], [170, 100, 100, 8.5]);
        // More than there is: the preview takes what it can, the payment refuses.
        assert.equal((await payments.quote(waiter, order.id, { clientId: aibek, bonuses: 5000 })).loyalty.spent, 100);
        await assert.rejects(payments.pay(waiter, { orderId: order.id, method: 'cash', clientId: aibek, bonuses: 101, expectedAmount: 169 }), { status: 409 });
        await assert.rejects(payments.pay(waiter, { orderId: order.id, method: 'cash', clientId: aibek, bonuses: 100, expectedAmount: 270 }), { status: 409 });
        await assert.rejects(payments.pay(waiter, { orderId: order.id, method: 'cash', clientId: aibek, bonuses: 100 }), { status: 400 });
        assert.deepEqual(await figures(aibek), [100, 0, 0]);
        const request = { orderId: order.id, method: 'cash', clientId: aibek, bonuses: 100, expectedAmount: 170 };
        const taps = await Promise.allSettled([payments.pay(waiter, request), payments.pay(waiter, request)]);
        assert.deepEqual(taps.map(({ status }) => status), ['fulfilled', 'fulfilled']);
        await payments.pay(waiter, request);
        await assert.rejects(payments.pay(waiter, { ...request, bonuses: 50 }), { status: 409 });
        const paid = await db.order.findUniqueOrThrow({ where: { id: order.id }, include: { items: true, payments: true } });
        assert.deepEqual([paid.finalAmount, paid.discountAmount, paid.loyaltySpent, paid.loyaltyEarned].map(Number), [170, 100, 100, 8.5]);
        assert.equal(paid.items.reduce((sum, item) => sum + Number(item.finalPrice), 0), 170);
        assert.deepEqual(paid.payments.map(({ method, amount }) => [method, Number(amount)]), [['cash', 170]]);
        assert.deepEqual(await figures(aibek), [8.5, 170, 1]);
        assert.equal(await bookkept(aibek), 8.5);
        const receipt = await payments.receipt(waiter, order.id);
        assert.deepEqual([receipt.loyalty.client, Number(receipt.loyaltySpent), Number(receipt.loyalty.earned)], ['Айбек Асанов', 100, 8.5]);
        // The dishes, less the discount lines under them, add up to what was paid.
        assert.equal(receipt.items.reduce((sum, { finalPrice }) => sum + Number(finalPrice), 0) - 100, Number(receipt.finalAmount));
      });

      await t.test('two checks at once cannot spend the same bonuses', async () => {
        await loyalty.changeBonuses(cafe.id, aibek, 91.5, 'Подарок', owner);
        const [one, two] = [await served(), await served()];
        const results = await Promise.allSettled([one, two].map((order) =>
          payments.pay(waiter, { orderId: order.id, method: 'cash', clientId: aibek, bonuses: 100, expectedAmount: 170 })));
        assert.deepEqual(results.map(({ status }) => status).sort(), ['fulfilled', 'rejected']);
        assert.deepEqual(await figures(aibek), [8.5, 340, 2]);
        assert.equal(await bookkept(aibek), 8.5);
      });

      await t.test('without a number the check takes all the bonuses the cafe allows, in whole soms', async () => {
        const order = await served();
        const spent = async (bonuses) => (await payments.quote(waiter, order.id, { clientId: aibek, bonuses })).loyalty.spent;
        assert.deepEqual([await spent(undefined), await spent(0), await spent(8.5)], [8, 0, 8.5]);
        await loyalty.changeBonuses(cafe.id, aibek, 1000, 'Проверка', owner);
        // Half of the 270 of the check, whatever the balance is.
        assert.equal(await spent(undefined), 135);
        const request = { orderId: order.id, method: 'cash', clientId: aibek, expectedAmount: 135 };
        await assert.rejects(payments.pay(waiter, { ...request, expectedAmount: 270 }), { status: 409 });
        await payments.pay(waiter, request);
        await payments.pay(waiter, request);
        assert.deepEqual(await figures(aibek), [8.5 + 1000 - 135 + 6.75, 475, 3]);
        await loyalty.changeBonuses(cafe.id, aibek, -871.75, 'Проверка', owner);
      });

      await t.test('the guest is told of a payment once, and the payment does not wait for it', async () => {
        const phone = `fcm:${randomUUID()}`, sent = [];
        await db.loyaltyDevice.create({ data: { guestId: guest.id, token: phone, platform: 'android' } });
        const told = new Promise((resolve) => useSenders({ ios: null, android: async (tokens, message) => {
          sent.push(message); resolve(); throw new Error('offline'); } }));
        const order = await served();
        const request = { orderId: order.id, method: 'cash', clientId: aibek, bonuses: 8.5, expectedAmount: 261.5 };
        await Promise.all([payments.pay(waiter, request), payments.pay(waiter, request)]);
        await told;
        await payments.pay(waiter, request);
        assert.deepEqual(sent.map(({ body, data }) => [body.replace(/\u00A0/g, ' '), data.kind, data.purchaseId]),
          [['💸 Покупка на 261,5 сом. Списано 8,5 сом, кешбэк +13,07 сом.', 'purchase', order.id]]);
        useSenders({ android: null, ios: null });
        await db.loyaltyDevice.deleteMany({ where: { guestId: guest.id } });
        await loyalty.changeBonuses(cafe.id, aibek, -4.57, 'Проверка', owner);
      });

      await t.test('split payment shares the check after the bonuses; without a guest nothing changes', async () => {
        const order = await served();
        await payments.pay(waiter, { orderId: order.id, method: 'mixed', cashAmount: 200, cardAmount: 65, clientId: aibek, bonuses: 5, expectedAmount: 265 });
        assert.deepEqual(await figures(aibek), [3.5 + 13.25, 1001.5, 5]);
        const plain = await served();
        await payments.pay(waiter, { orderId: plain.id, method: 'cash', expectedAmount: 270 });
        const row = await db.order.findUniqueOrThrow({ where: { id: plain.id } });
        assert.deepEqual([row.loyaltyClientId, Number(row.loyaltyEarned)], [null, 0]);
        await assert.rejects(payments.pay(waiter, { orderId: (await served()).id, method: 'cash', bonuses: 5, expectedAmount: 265 }), { status: 409 });
      });

      await t.test('a returned dish takes its bonuses back and gives back the ones it was paid with', async () => {
        const other = await db.loyaltyGuest.create({ data: { cardNumber: newCardNumber(), firstName: 'Асель' } });
        const { id } = await till.identify(waiter, { code: other.cardNumber });
        const order = await served([{ dishId: tea.id, quantity: 3 }, { dishId: cake.id, quantity: 1 }]);
        await payments.pay(waiter, { orderId: order.id, method: 'cash', clientId: id, bonuses: 99, expectedAmount: 231 });
        assert.deepEqual(await figures(id), [12.55, 231, 1]);
        const back = async (selection) => {
          const quote = await refunds.quote(owner, order.id, selection);
          await refunds.create(owner, order.id, { requestId: randomUUID(), quoteVersion: quote.version, reason: 'Гость отказался', ...selection, approval: { fundsReturned: true } }, true);
          return Number(quote.amount);
        };
        const line = await db.orderItem.findFirstOrThrow({ where: { orderId: order.id, dishId: tea.id } });
        // 60 at the menu price: 42 in money and 18 in bonuses; 2.10 were earned with it.
        assert.equal(await back({ itemId: line.id, quantity: 1 }), 42);
        assert.deepEqual(await figures(id), [28.45, 189, 1]);
        assert.equal(await back({}), 189);
        assert.deepEqual(await figures(id), [100, 0, 0]);
        assert.equal(await bookkept(id), 100);
      });

      await t.test('exclusions: a category with its subcategories and a dish neither earn nor take bonuses, but promotions apply', async () => {
        await loyalty.updateExclusions(cafe.id, { categoryIds: [alcohol.id], dishIds: [cake.id] }, owner);
        const order = await served([{ dishId: tea.id, quantity: 1 }, { dishId: beer.id, quantity: 1 }, { dishId: cake.id, quantity: 1 }]);
        const quote = await payments.quote(waiter, order.id, { clientId: aibek, bonuses: 0 });
        assert.deepEqual([quote.finalAmount, quote.loyalty.maxSpend, quote.loyalty.earned], [410, 16.75, 3]);
        const promotion = await new PromotionsController(db, audit).create(owner, { name: 'Минус 10', enabled: true, type: 'percent', value: 10, access: 'both',
          birthday: false, automatic: false, startDate: '2026-01-01', endDate: null, weekdays: [1, 2, 3, 4, 5, 6, 7], startTime: '00:00', endTime: '23:59',
          minAmount: 0, minQuantity: 1, categoryIds: [], dishIds: [], excludedCategoryIds: [], excludedDishIds: [] });
        const both = await payments.quote(waiter, order.id, { promotionId: promotion.id, clientId: aibek, bonuses: 10 });
        assert.deepEqual([both.finalAmount, both.promotionAmount, both.loyalty.spent, both.loyalty.earned], [359, 41, 10, 2.2]);
        await payments.pay(waiter, { orderId: order.id, method: 'cash', promotionId: promotion.id, clientId: aibek, bonuses: 10, expectedAmount: 359 });
        const row = await db.order.findUniqueOrThrow({ where: { id: order.id }, include: { items: true } });
        assert.deepEqual([row.discountAmount, row.promotionAmount, row.finalAmount].map(Number), [51, 41, 359]);
        assert.equal(row.items.reduce((sum, item) => sum + Number(item.finalPrice), 0), 359);
        await assert.rejects(loyalty.updateExclusions(cafe.id, { categoryIds: ['nope'], dishIds: [] }, owner), { status: 400 });
        await loyalty.updateExclusions(cafe.id, { categoryIds: [], dishIds: [] }, owner);
        await db.promotion.deleteMany({ where: { cafeId: cafe.id } });
      });

      await t.test('groups: levels move the guest up after the payment; discount group; a wrong ladder is refused', async () => {
        await loyalty.saveGroup(cafe.id, { name: 'Серебро', program: 'bonus', percent: 7 }, owner);
        const groups = await loyalty.saveGroup(cafe.id, { name: 'Друзья', program: 'discount', percent: 10 }, owner);
        const silver = groups.find(({ name }) => name === 'Серебро'), friends = groups.find(({ name }) => name === 'Друзья');
        await assert.rejects(loyalty.saveGroup(cafe.id, { name: 'серебро', program: 'bonus', percent: 9 }, owner), { status: 409 });
        await assert.rejects(programs({ bonusLevels: true, levels: [{ groupId: silver.id, threshold: 100 }, { groupId: newcomers.id, threshold: 500 }] }), { status: 400 });
        const threshold = Math.ceil(Number((await client(aibek)).totalPaid)) + 100;
        await programs({ bonusLevels: true, levels: [{ groupId: silver.id, threshold }] });
        assert.equal((await client(aibek)).groupId, newcomers.id);
        const up = await served();
        await payments.pay(waiter, { orderId: up.id, method: 'cash', clientId: aibek, bonuses: 0, expectedAmount: 270 });
        assert.equal((await client(aibek)).groupId, silver.id);

        const friend = await loyalty.createClient(cafe.id, { name: 'Нурлан', groupId: friends.id }, owner);
        assert.equal(friend.balance, 0);
        assert.deepEqual((await till.search(waiter, 'нурл')).map(({ name }) => name), ['Нурлан']);
        const order = await served();
        const quote = await payments.quote(waiter, order.id, { clientId: friend.id });
        assert.deepEqual([quote.finalAmount, quote.loyalty.discount, quote.loyalty.maxSpend], [243, 27, 0]);
        await payments.pay(waiter, { orderId: order.id, method: 'cash', clientId: friend.id, expectedAmount: 243 });
        assert.deepEqual(await figures(friend.id), [0, 243, 1]);

        await assert.rejects(loyalty.removeGroup(cafe.id, silver.id, owner), { status: 400 });
        await assert.rejects(loyalty.removeGroup(cafe.id, newcomers.id, owner), { status: 400 });
      });

      await t.test('clients: a card is one person\'s, the guest\'s own name stays, the bin and import do not double anyone', async () => {
        await assert.rejects(loyalty.createClient(cafe.id, { name: 'Другой', groupId: newcomers.id, cardNumber: guest.cardNumber }, owner), { status: 409 });
        const renamed = await loyalty.updateClient(cafe.id, aibek, { name: 'Подмена', groupId: newcomers.id, cardNumber: null, birthday: '1995-04-17' }, owner);
        assert.deepEqual([renamed.name, renamed.cardNumber, renamed.birthday], ['Айбек Асанов', guest.cardNumber, '1995-04-17']);
        await loyalty.archiveClient(cafe.id, aibek, true, owner);
        assert.deepEqual(await till.search(waiter, 'айбек'), []);
        await assert.rejects(payments.quote(waiter, (await served()).id, { clientId: aibek }), { status: 409 });
        assert.equal((await till.identify(waiter, { code: guest.cardNumber })).id, aibek);
        const rows = [{ name: 'Из таблицы', cardNumber: '1001', group: 'гости', balance: 40 }, { name: 'Без карты' }, { name: 'Без карты' }];
        assert.deepEqual(await loyalty.importClients(cafe.id, { rows }, owner), { added: 3, skipped: 0 });
        assert.deepEqual(await loyalty.importClients(cafe.id, { rows }, owner), { added: 0, skipped: 3 });
        await assert.rejects(loyalty.importClients(cafe.id, { rows: [{ name: 'Икс', group: 'Нет такой' }] }, owner), { status: 400, message: /Строка 2/ });
        const plastic = await till.identify(waiter, { code: '1001' });
        assert.deepEqual([plastic.name, plastic.balance, plastic.fromApp], ['Из таблицы', 40, false]);
        await assert.rejects(loyalty.changeBonuses(cafe.id, plastic.id, -41, 'Много', owner), { status: 400 });
      });

      await t.test('the report of a client adds up to their checks', async () => {
        const report = await db.$transaction((tx) => clientReport(tx, cafe.id, aibek, {}, true));
        const row = await client(aibek);
        assert.equal(report.total.revenue, Number(row.totalPaid));
        assert.equal(report.total.checks, row.checks);
        assert.equal(report.methods.cash.amount + report.methods.card.amount, report.total.revenue);
        assert.equal(report.methods.bonuses.amount, report.total.spent);
        assert.deepEqual(report.today, report.total);
        assert.equal(report.days.reduce((sum, day) => sum + day.revenue, 0), report.total.revenue);
        assert.equal(report.entries[0].balance, Number(row.balance));
        assert.equal((await db.$transaction((tx) => clientReport(tx, cafe.id, aibek, {}, false))).total.profit, null);
        await assert.rejects(runWithTenant({ cafeId: otherCafe.id }, () => db.$transaction((tx) => clientReport(tx, otherCafe.id, aibek, {}, true))), { status: 404 });
        const cabinet = await loyalty.cabinet(cafe.id);
        assert.ok(cabinet.totals.clients >= 5 && cabinet.totals.fromApp === 2, JSON.stringify(cabinet.totals));
        // The logo: the general one until the app is given its own.
        const [general, own] = ['general', 'own'].map((text) => 'data:image/png;base64,' + Buffer.from(text).toString('base64'));
        const logos = ({ cafe: own, defaults }) => [own.logo, defaults.logo];
        assert.deepEqual(logos(cabinet), [null, null]);
        await db.settings.upsert({ where: { cafeId: cafe.id }, create: { cafeId: cafe.id, logoData: general }, update: { logoData: general } });
        assert.deepEqual(logos(await loyalty.cabinet(cafe.id)), [null, general]);
        await db.loyaltySettings.update({ where: { cafeId: cafe.id }, data: { logoData: own } });
        assert.deepEqual(logos(await loyalty.cabinet(cafe.id)), [own, general]);
        // The tabs save apart: what is not sent stays, null or an empty line takes it away.
        const save = async (patch) => (await loyalty.updateCafe(cafe.id, patch, owner)).cafe;
        await save({ displayName: 'Кафе у моста', coverData: general });
        const { displayName, cover, logo, lat, lng, telegram } = await save({ lat: 42.87, lng: 74.6, telegram: '' });
        assert.deepEqual([displayName, cover, logo, lat, lng, telegram], ['Кафе у моста', general, own, 42.87, 74.6, null]);
        const cleared = await save({ displayName: '', coverData: null, lat: null, lng: null });
        assert.deepEqual([cleared.displayName, cleared.cover, cleared.lat, cleared.lng], [null, null, null, null]);
        await assert.rejects(save({ lat: 42.87 }), { status: 400 });
        await assert.rejects(save({ lat: 42.87, lng: null }), { status: 400 });
      });
    });
  } finally {
    await db.$disconnect();
  }
});
