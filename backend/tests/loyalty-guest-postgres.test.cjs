require('ts-node/register/transpile-only');
const test = require('node:test');
const assert = require('node:assert/strict');
const { generateKeyPairSync, randomUUID } = require('node:crypto');
const { sign } = require('jsonwebtoken');
const { Module, ValidationPipe } = require('@nestjs/common');
const { APP_GUARD, NestFactory } = require('@nestjs/core');
const { PrismaClient } = require('@prisma/client');
const { JwtAuthGuard } = require('../src/common/guards/jwt-auth.guard.ts');
const { GuestModule } = require('../src/loyalty/guest/guest.module.ts');
const { PrismaModule } = require('../src/prisma/prisma.module.ts');
const { isOrdoCard } = require('../src/loyalty/card-number.ts');
const { tellGuest, useSenders } = require('../src/loyalty/guest-push.ts');
const { greetBirthdays } = require('../src/loyalty/guest/birthday.ts');
const { assertDatabaseReady } = require('../src/loyalty/guest/guest-ready.ts');

const url = process.env.ORDER_FEATURE_TEST_DATABASE_URL;
if (url && (!['localhost', '127.0.0.1'].includes(new URL(url).hostname) || !new URL(url).pathname.includes('test'))) {
  throw new Error('Only a dedicated local test database is allowed');
}

const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

test('HTTP: ordo + for the guest\'s phone — sign-in, card, restaurants, purchases, deletion', { skip: !url }, async (t) => {
  process.env.DATABASE_URL = url;
  process.env.ORDO_GOOGLE_CLIENT_ID = 'web-client';
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const realFetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', (target, init) => (/googleapis|appleid/.test(String(target))
    ? Promise.resolve(Response.json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k' }] })) : realFetch(target, init)));
  const db = new PrismaClient({ datasourceUrl: url });
  class TestModule {}
  Module({ imports: [PrismaModule, GuestModule], providers: [{ provide: APP_GUARD, useClass: JwtAuthGuard }] })(TestModule);
  const app = await NestFactory.create(TestModule, { logger: false });
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, transformOptions: { enableImplicitConversion: true } }));
  await app.listen(0, '127.0.0.1');
  const root = `http://127.0.0.1:${app.getHttpServer().address().port}/api/loyalty`;
  const call = async (token, path, method = 'GET', body) => {
    const response = await fetch(root + path, { method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
      body: body && JSON.stringify(body) });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  };
  const cafes = [];
  const cafe = async (name, patch = {}, common = {}) => {
    const { id } = await db.cafe.create({ data: { name } });
    cafes.push(id);
    await db.settings.create({ data: { cafeId: id, cafeName: name, ...common } });
    await db.loyaltySettings.create({ data: { cafeId: id, welcomeBonus: 50, ...patch } });
    const group = await db.loyaltyGroup.create({ data: { cafeId: id, name: 'Гости', program: 'bonus', percent: 5, isDefault: true } });
    return { id, group };
  };
  try {
    const sub = randomUUID(), appleSub = randomUUID();
    const google = (subject) => sign({ email: 'g@example.com', email_verified: true }, privateKey, { algorithm: 'RS256', keyid: 'k', issuer: 'https://accounts.google.com', audience: 'web-client', subject, expiresIn: '1h' });
    const mood = await cafe('Маанай Mood', { address: 'Бишкек, Киевская 1', lat: 42.87, lng: 74.6, logoData: PIXEL });
    const plain = await cafe('Чайхана', {}, { address: 'Ош', qrGeoLat: 40.5, qrGeoLng: 72.8 });
    const nowhere = await cafe('Без адреса');
    await cafe('Отключённое', { connected: false });
    const suspended = await cafe('Приостановленное');
    await db.cafe.update({ where: { id: suspended.id }, data: { status: 'suspended' } });
    let token, mine;

    await t.test('the way in of the store reviewers: closed until it is set up, opens no card', async () => {
      const enter = (login, password) => call(null, '/auth/review', 'POST', { login, password });
      const password = randomUUID();
      delete process.env.ORDO_REVIEW_LOGIN;
      delete process.env.ORDO_REVIEW_PASSWORD;
      assert.equal((await enter('review', password)).status, 401);
      process.env.ORDO_REVIEW_LOGIN = 'review';
      assert.equal((await enter('review', password)).status, 401);
      process.env.ORDO_REVIEW_PASSWORD = 'short';
      assert.equal((await enter('review', 'short')).status, 401);
      process.env.ORDO_REVIEW_PASSWORD = password;
      assert.equal((await enter('review', password + '1')).status, 401);
      assert.equal((await enter('other', password)).status, 401);
      assert.equal((await enter('review', '')).status, 400);
      const guests = await db.loyaltyGuest.count();
      assert.deepEqual(await enter('review', password), { status: 204, body: null });
      assert.equal(await db.loyaltyGuest.count(), guests);
    });

    await t.test('sign-in: one account — one card, also when the phone asks twice', async () => {
      assert.equal((await call(null, '/card')).status, 401);
      assert.equal((await call('garbage', '/card')).status, 401);
      assert.equal((await call(null, '/auth/google', 'POST', { idToken: 'x'.repeat(40) })).status, 401);
      const answers = await Promise.all([1, 2, 3].map(() => call(null, '/auth/google', 'POST', { idToken: google(sub) })));
      assert.deepEqual(answers.map(({ status }) => status), [200, 200, 200]);
      token = answers[0].body.token;
      const cards = await Promise.all(answers.map(({ body }) => call(body.token, '/card')));
      assert.equal(new Set(cards.map(({ body }) => body.qr)).size, 1);
      const [{ body: card }] = cards;
      assert.ok(isOrdoCard(card.qr));
      assert.deepEqual(card, { firstName: '', lastName: '', birthday: null, balance: 0, qr: card.qr, number: `${card.qr.slice(0, 4)} ${card.qr.slice(4)}` });
      // A token of the staff opens nothing here.
      const staff = sign({ sub: 'x', role: 'OWNER' }, process.env.JWT_ACCESS_SECRET ?? 'change-me-access-secret');
      assert.equal((await call(staff, '/card')).status, 401);
      const apple = sign({}, privateKey, { algorithm: 'RS256', keyid: 'k', issuer: 'https://appleid.apple.com', audience: 'ordo.plus', subject: appleSub, expiresIn: '1h' });
      const byApple = await call(null, '/auth/apple', 'POST', { identityToken: apple, firstName: 'Бермет', lastName: 'К.' });
      assert.equal((await call(byApple.body.token, '/card')).body.firstName, 'Бермет');
    });

    await t.test('restaurants: only the open ones, with the gaps filled; joining gives the welcome bonus once', async () => {
      const list = async () => (await call(token, '/restaurants')).body.filter(({ id }) => cafes.includes(id));
      assert.deepEqual((await list()).map(({ name, address, lat, lng, cashbackPercent, joined, balance }) => [name, address, lat, lng, cashbackPercent, joined, balance]), [
        ['Без адреса', '', null, null, 5, false, 0], ['Маанай Mood', 'Бишкек, Киевская 1', 42.87, 74.6, 5, false, 0], ['Чайхана', 'Ош', 40.5, 72.8, 5, false, 0],
      ]);
      const { logo } = (await list()).find(({ id }) => id === mood.id);
      const picture = await fetch(logo);
      assert.deepEqual([picture.status, picture.headers.get('content-type')], [200, 'image/png']);
      assert.match(picture.headers.get('cache-control'), /immutable/);
      assert.equal((await list()).find(({ id }) => id === plain.id).logo, null);
      const join = (id, joined) => call(token, `/restaurants/${id}/membership`, 'PUT', { joined });
      assert.deepEqual((await Promise.all([join(mood.id, true), join(mood.id, true)])).map(({ status }) => status), [204, 204]);
      assert.equal((await call(token, '/card')).body.balance, 50);
      await join(mood.id, false);
      assert.equal((await call(token, '/card')).body.balance, 0);
      await join(mood.id, true);
      assert.equal((await call(token, '/card')).body.balance, 50);
      await join(plain.id, true);
      assert.equal((await call(token, '/card')).body.balance, 100);
      assert.equal((await join(suspended.id, true)).status, 404);
      assert.equal((await join(mood.id, 'yes')).status, 400);
    });

    await t.test('what the app has not been told comes from the general settings', async () => {
      const { id } = await cafe('EDU CAFE', { displayName: 'Лагман' }, { address: 'г. Бишкек, ул. Киевская 120', phone: '+996 555 010 203', logoData: PIXEL });
      const one = async () => (await call(token, '/restaurants')).body.find((row) => row.id === id);
      const { name, address, logo } = await one();
      // The address is the sample a new cafe is made with: nobody has written it.
      assert.deepEqual([name, address], ['Лагман', '']);
      assert.equal((await fetch(logo)).status, 200);
      assert.equal((await call(token, `/restaurants/${id}/menu`)).body.phone, '+996 555 010 203');
      const own = PIXEL.replace('image/png', 'image/webp');
      await db.loyaltySettings.update({ where: { cafeId: id }, data: { logoData: own } });
      assert.equal((await fetch((await one()).logo)).headers.get('content-type'), 'image/webp');
    });

    await t.test('menu: what the cafe shows, at its prices; photos, stock and the promotions for guests', async () => {
      const { id: cafeId } = await cafe('Плов-центр');
      const [hot, drinks, hidden] = await Promise.all([['Горячее', 2], ['Напитки', 1], ['Служебное', 0]].map(([name, sortOrder]) =>
        db.category.create({ data: { cafeId, name, sortOrder, ordoVisible: name !== 'Служебное' } })));
      const flour = await db.ingredient.create({ data: { cafeId, name: 'Мука', unitType: 'count', displayUnit: 'pcs', stock: 0 } });
      const dish = (name, categoryId, price, patch = {}) => db.dish.create({ data: { cafeId, name, categoryId, price, ...patch } });
      const plov = await dish('Плов', hot.id, 300, { description: ' С бараниной ', imageUrl: PIXEL, discountType: 'percent', discountValue: 10, ordoSortOrder: 0,
        variants: { create: [{ cafeId, name: 'Большая', price: 400, sortOrder: 0 }, { cafeId, name: 'Малая', price: 250, sortOrder: 1 }] } });
      const steak = await dish('Стейк', hot.id, 180, { isWeighted: true, weightedPriceBase: 100, imageUrl: 'https://example.com/steak.jpg' });
      await dish('Манты', hot.id, 200, { stockIngredientId: flour.id, stockAmount: 1 });
      await dish('Чай', drinks.id, 50, { isAvailable: false });
      await dish('Лимонад', drinks.id, 90);
      await dish('Комбо', drinks.id, 500, { isSet: true });
      await dish('Скрытое', drinks.id, 50, { ordoVisible: false });
      await dish('В архиве', drinks.id, 50, { archivedAt: new Date() });
      await dish('Для своих', hidden.id, 10);
      const menu = async () => (await call(token, `/restaurants/${cafeId}/menu`)).body;
      const { categories, ...rest } = await menu();
      assert.deepEqual(rest, { phone: null, email: null, socials: [], slides: [], promotions: [] });
      assert.deepEqual(categories.map(({ name, dishes }) => [name, dishes.map((one) => one.name)]), [['Напитки', ['Лимонад']], ['Горячее', ['Плов', 'Стейк']]]);
      const [first, weighed] = categories[1].dishes;
      assert.deepEqual([first.description, first.price, first.oldPrice, first.per, first.variants], ['С бараниной', 225, 250, null,
        [{ name: 'Большая', price: 360, oldPrice: 400 }, { name: 'Малая', price: 225, oldPrice: 250 }]]);
      assert.equal(categories[0].dishes[0].photo, null);
      assert.deepEqual([weighed.price, weighed.per, weighed.photo], [180, { amount: 100, unit: 'g' }, 'https://example.com/steak.jpg']);
      const picture = await fetch(first.photo);
      assert.deepEqual([picture.status, picture.headers.get('content-type')], [200, 'image/png']);
      assert.equal((await fetch(first.photo.replace(plov.id, steak.id))).status, 404);
      assert.equal((await fetch(first.photo.replace(cafeId, mood.id))).status, 404);

      const rule = (name, patch) => db.promotion.create({ data: { cafeId, name, type: 'percent', value: 10, startDate: '2026-01-01', weekdays: [1, 2, 3, 4, 5, 6, 7],
        startTime: '00:00', endTime: '23:59', minAmount: 0, minQuantity: 1, categoryIds: [], dishIds: [], excludedCategoryIds: [], excludedDishIds: [], ...patch } });
      await rule('Счастливые часы', { automatic: true, categoryIds: [drinks.id], excludedDishIds: [steak.id], startTime: '15:00', endTime: '18:00', weekdays: [5, 1], minAmount: 500, endDate: '2099-12-31' });
      await rule('Именинникам', { birthday: true, type: 'fixed', value: 300 });
      await rule('Сотрудникам', {});
      await rule('Студентам', { guestVisible: true });
      await rule('Тайная', { automatic: true, guestVisible: false });
      await rule('Выключена', { automatic: true, enabled: false });
      await rule('Прошла', { automatic: true, endDate: '2026-02-01' });
      await rule('Впереди', { automatic: true, startDate: '2099-01-01' });
      await rule('На то, чего нет', { automatic: true, dishIds: [randomUUID()] });
      const shown = (await menu()).promotions;
      assert.deepEqual(shown.map(({ name }) => name), ['Студентам', 'Счастливые часы', 'Именинникам']);
      const { id: _, ...hours } = shown[1];
      assert.deepEqual(hours, { name: 'Счастливые часы', birthday: false, percent: 10, amount: null, until: '2099-12-31', weekdays: [1, 5],
        hours: { from: '15:00', to: '18:00' }, minAmount: 500, minQuantity: 1, only: ['Напитки'], except: ['Стейк'] });
      assert.deepEqual([shown[2].percent, shown[2].amount, shown[2].weekdays, shown[2].hours], [null, 300, [], null]);

      // The online menu and the QR menu have a choice of their own: the app does not follow it.
      await db.qrMenuSettings.create({ data: { cafeId, channel: 'online', enabled: true, slug: `plov-${Date.now()}`, phone: '+996 555 999 999' } });
      await db.category.update({ where: { id: drinks.id }, data: { onlineVisible: false, qrVisible: false } });
      assert.deepEqual((await menu()).categories.map(({ name }) => name), ['Напитки', 'Горячее']);

      // Whoever opens the page is counted once in half a minute, by the guest and not by the phone.
      const visits = await db.qrMenuVisit.findMany({ where: { cafeId } });
      assert.deepEqual(visits.map(({ channel, tableId, visitorKey }) => [channel, tableId, visitorKey]),
        [['ordo', null, (await db.loyaltyGuest.findFirstOrThrow({ where: { googleId: sub } })).id]]);

      // Around the menu: the contacts from the cabinet of ordo +, and the general ones where it is silent.
      await db.loyaltySettings.update({ where: { cafeId }, data: { email: 'plov@example.com', telegram: 'plov_kg' } });
      await db.settings.update({ where: { cafeId }, data: { phone: '+996 555 000 111', instagram: '@plov' } });
      // The slides of the QR menu are not for the app.
      await db.qrMenuSlide.create({ data: { cafeId, channel: 'online', imageData: PIXEL } });
      const { phone, email, socials, slides } = await menu();
      assert.deepEqual([phone, email, socials], ['+996 555 000 111', 'plov@example.com', [{ kind: 'instagram', account: '@plov' }, { kind: 'telegram', account: 'plov_kg' }]]);
      assert.deepEqual(slides, []);
      const coverOf = async () => (await call(token, '/restaurants')).body.find((row) => row.id === cafeId).cover;
      assert.equal(await coverOf(), null);
      await db.loyaltySettings.update({ where: { cafeId }, data: { coverData: PIXEL } });
      const cover = await coverOf(), shownCover = await fetch(cover);
      assert.deepEqual([shownCover.status, shownCover.headers.get('content-type')], [200, 'image/png']);
      assert.equal((await fetch(cover.replace(cafeId, mood.id))).status, 404);
      assert.equal((await call(token, `/restaurants/${suspended.id}/menu`)).status, 404);
      assert.equal((await call(null, `/restaurants/${cafeId}/menu`)).status, 401);
    });

    await t.test('the name goes to the cafes too', async () => {
      assert.equal((await call(token, '/profile', 'PUT', { firstName: 'Айбек', lastName: 'Асанов' })).status, 204);
      assert.equal((await call(token, '/profile', 'PUT', { firstName: ' ', lastName: '' })).status, 400);
      mine = await db.loyaltyClient.findFirstOrThrow({ where: { cafeId: mood.id, guest: { googleId: sub } } });
      assert.equal(mine.name, 'Айбек Асанов');
    });

    await t.test('purchases: own ones only, the sums add up, returned dishes are gone', async () => {
      const cashier = await db.user.create({ data: { cafeId: mood.id, role: 'WAITER', phone: randomUUID(), name: 'Кассир', passwordHash: 'fixture' } });
      const category = await db.category.create({ data: { cafeId: mood.id, name: 'Кухня' } });
      const dish = await db.dish.create({ data: { cafeId: mood.id, categoryId: category.id, name: 'Плов', price: 250 } });
      const hall = await db.hall.create({ data: { cafeId: mood.id, name: 'Зал' } });
      const table = await db.table.create({ data: { cafeId: mood.id, hallId: hall.id, number: 1 } });
      let number = 0;
      const order = async (closedAt, patch = {}, quantity = 2) => {
        const [final, spent] = [patch.finalAmount ?? 400, patch.loyaltySpent ?? 100];
        const created = await db.order.create({ data: { cafeId: mood.id, tableId: table.id, orderNumber: `№${++number}`, businessDate: new Date('2026-12-20'), status: 'paid', paymentStatus: 'paid',
          totalAmount: 500, finalAmount: final, discountAmount: 100, loyaltyClientId: mine.id, loyaltySpent: spent, loyaltyEarned: 20, closedAt, idempotencyKey: randomUUID(), ...patch,
          items: { create: [{ cafeId: mood.id, dishId: dish.id, dishNameSnapshot: 'Плов', quantity, priceSnapshot: 250, finalPrice: 400, status: 'served' }] },
          payments: { create: [{ cafeId: mood.id, cashierId: cashier.id, method: 'cash', amount: final, status: 'paid', paidAt: closedAt }] } }, include: { items: true } });
        return db.order.update({ where: { id: created.id }, data: { loyaltyLines: { [created.items[0].id]: [2000, spent * 100] } }, include: { items: true } });
      };
      assert.deepEqual((await call(token, '/last-purchase')).body, { purchase: null });
      // 23:30 on the 19th and 00:30 on the 20th, Bishkek time.
      const early = await order(new Date('2026-12-19T17:30:00Z'));
      const late = await order(new Date('2026-12-19T18:30:00Z'), { packagingFee: 10, finalAmount: 410, fiscalReceiptNumber: '77', fiscalSign: '123', fiscalQrCode: 'https://ofd', fiscalizedAt: new Date('2026-12-19T18:30:05Z') });
      const stranger = await db.loyaltyClient.create({ data: { cafeId: mood.id, groupId: mood.group.id, name: 'Чужой' } });
      const foreign = await order(new Date('2026-12-21T10:00:00Z'), { loyaltyClientId: stranger.id });
      const day = (await call(token, '/history?from=2026-12-20&to=2026-12-20')).body;
      assert.deepEqual(day.items.map(({ id }) => id), [late.id]);
      assert.equal(day.hasEarlier, true);
      assert.deepEqual([day.items[0].total, day.items[0].earned, day.items[0].spent, day.items[0].restaurantName], [510, 20, 100, 'Маанай Mood']);
      const all = (await call(token, '/history')).body;
      assert.deepEqual([all.items.map(({ id }) => id), all.hasEarlier], [[late.id, early.id], false]);
      assert.equal((await call(token, '/history?from=2026-12-21&to=2026-12-20')).status, 400);
      const { body } = await call(token, `/history/${late.id}`);
      assert.deepEqual(body.items, [{ name: 'Плов', quantity: 2, price: 250 }]);
      assert.deepEqual(body.extras, [{ kind: 'packaging', amount: 10 }]);
      assert.deepEqual([body.paidBy, body.restaurantAddress, body.receipt.number], ['cash', 'Бишкек, Киевская 1', '77']);
      assert.equal((await call(token, `/history/${foreign.id}`)).status, 404);
      assert.equal((await call(token, '/last-purchase')).body.purchase.id, late.id);
      // One of the two dishes came back: 200 in money and 50 in bonuses with it.
      await db.order.update({ where: { id: early.id }, data: { refundedAmount: 200, items: { update: { where: { id: early.items[0].id }, data: { refundedQuantity: 1 } } } } });
      const part = (await call(token, `/history/${early.id}`)).body;
      assert.deepEqual([part.total, part.spent, part.earned, part.items, part.extras], [250, 50, 10, [{ name: 'Плов', quantity: 1, price: 250 }], []]);
      await db.order.update({ where: { id: early.id }, data: { paymentStatus: 'refunded' } });
      assert.equal((await call(token, `/history/${early.id}`)).status, 404);
    });

    await t.test('notifications: a phone belongs to who signed in last, and gets news of the bonuses in its language', async () => {
      const sent = [];
      useSenders({ android: async (tokens, message) => { sent.push([tokens, message]); return tokens.filter((one) => one.startsWith('dead')); }, ios: null });
      const phone = `fcm:${randomUUID()}`, dead = `dead:${randomUUID()}`;
      const device = (who, one, language = 'ru', platform = 'android') => call(who, '/device', 'PUT', { token: one, platform, language });
      assert.equal((await device(null, phone)).status, 401);
      assert.equal((await device(token, phone, 'en')).status, 400);
      const other = (await call(null, '/auth/google', 'POST', { idToken: google(randomUUID()) })).body.token;
      assert.equal((await device(other, phone)).status, 204);
      for (const [one, language] of [[phone, 'ru'], [dead, 'ky']]) assert.equal((await device(token, one, language)).status, 204);
      assert.equal((await device(token, `ios-${randomUUID()}`, 'ru', 'ios')).status, 204);
      assert.equal((await call(other, '/device/forget', 'POST', { token: phone })).status, 204);
      await tellGuest(db, { kind: 'bonuses', clientId: mine.id, amount: 1250.5 });
      assert.deepEqual(sent.map(([tokens, { title }]) => [tokens, title]), [[[phone], 'Маанай Mood'], [[dead], 'Маанай Mood']]);
      assert.match(sent[0][1].body, /^🎁 Вам начислено 1\u00A0250,5\u00A0сом\. На карте /);
      assert.deepEqual(sent[0][1].data, { kind: 'bonuses', restaurantId: mood.id });
      assert.equal(await db.loyaltyDevice.count({ where: { token: dead } }), 0);
      // A cafe's own client has no phone, and a broken sender troubles nobody.
      useSenders({ android: async () => { throw new Error('offline'); }, ios: null });
      await tellGuest(db, { kind: 'bonuses', clientId: mine.id, amount: -5 });
      assert.equal((await call(token, '/device/forget', 'POST', { token: phone })).status, 204);
      assert.equal(await db.loyaltyDevice.count({ where: { token: phone } }), 0);
      useSenders({ android: null, ios: null });
    });

    await t.test('birthday: given once, seen by the cafes; greeted once a year where there is a discount', async () => {
      const sent = [];
      useSenders({ android: async (tokens, message) => { sent.push([tokens, message]); return []; }, ios: null });
      const put = (birthday) => call(token, '/profile', 'PUT', { firstName: 'Айбек', lastName: 'Асанов', birthday });
      assert.equal((await put('1995-02-30')).status, 400);
      assert.equal((await put('2090-01-01')).status, 400);
      assert.equal((await put('1996-02-29')).status, 204);
      assert.equal((await put('1996-02-29')).status, 204);
      assert.equal((await put('1990-05-05')).status, 409);
      assert.equal((await call(token, '/card')).body.birthday, '1996-02-29');
      assert.equal((await db.loyaltyClient.findUniqueOrThrow({ where: { id: mine.id } })).birthday, '1996-02-29');
      const phone = `fcm:${randomUUID()}`;
      assert.equal((await call(token, '/device', 'PUT', { token: phone, platform: 'android', language: 'ru' })).status, 204);
      // 28 February of a common year, 11:00 in Bishkek.
      const noon = new Date('2027-02-28T05:00:00Z');
      assert.equal(await greetBirthdays(db, noon), 0);
      await db.promotion.create({ data: { cafeId: mood.id, name: 'Именинникам', type: 'percent', value: 15, birthday: true,
        startDate: '2026-01-01', weekdays: [1, 2, 3, 4, 5, 6, 7], startTime: '00:00', endTime: '23:59', minAmount: 0, minQuantity: 0,
        categoryIds: [], dishIds: [], excludedCategoryIds: [], excludedDishIds: [] } });
      assert.equal(await greetBirthdays(db, new Date('2027-02-27T05:00:00Z')), 0);
      assert.equal(await greetBirthdays(db, new Date('2027-02-28T01:00:00Z')), 0);
      assert.equal(await greetBirthdays(db, noon), 1);
      assert.equal(await greetBirthdays(db, noon), 0);
      assert.deepEqual(sent.map(([tokens, { title, body }]) => [tokens, title, body]), [[[phone], 'Маанай Mood',
        '🎂 Маанай Mood поздравляет вас с днём рождения! 🎁 Сегодня для вас скидка 15%. Приходите, ждём вас.']]);
      assert.equal((await call(token, '/device/forget', 'POST', { token: phone })).status, 204);
      useSenders({ android: null, ios: null });
    });

    await t.test('deletion: nothing left says whose the checks were, and the token is dead', async () => {
      const cards = (await call(token, '/card')).body.qr;
      assert.equal((await call(token, '/profile', 'DELETE')).status, 204);
      assert.equal((await call(token, '/card')).status, 401);
      const left = await db.loyaltyClient.findUniqueOrThrow({ where: { id: mine.id } });
      assert.deepEqual([left.guestId, left.cardNumber, left.name, left.phone, Number(left.balance), !!left.archivedAt], [null, null, 'Удалённый гость', null, 0, true]);
      assert.equal(await db.order.count({ where: { loyaltyClientId: mine.id } }), 2);
      const again = await call(null, '/auth/google', 'POST', { idToken: google(sub) });
      assert.notEqual((await call(again.body.token, '/card')).body.qr, cards);
      assert.equal(await db.loyaltyDevice.count({ where: { token: { startsWith: 'ios-' } } }), 0);
    });
  } finally {
    await db.loyaltySettings.updateMany({ where: { cafeId: { in: cafes } }, data: { connected: false } });
    await app.close();
    await db.$disconnect();
  }
});

test('PostgreSQL: the server of ordo + does not start while the database is behind the code', { skip: !url }, async () => {
  const db = new PrismaClient({ datasourceUrl: url });
  try {
    await assertDatabaseReady(db);
    for (const [table, column] of [['dishes', 'ordo_visible'], ['loyalty_settings', 'phone'], ['orders', 'loyalty_lines']]) {
      // The transaction fails with the check, so the column comes back.
      await assert.rejects(db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`ALTER TABLE ${table} RENAME COLUMN ${column} TO not_yet`);
        await assertDatabaseReady(tx);
      }), new RegExp(column));
    }
    await assertDatabaseReady(db);
  } finally {
    await db.$disconnect();
  }
});
