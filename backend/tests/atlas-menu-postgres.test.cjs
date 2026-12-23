require('ts-node/register/transpile-only');
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { runWithTenant, tenantPrismaMiddleware } = require('../src/tenant/tenant-context.ts');
const { buildAtlasMenu } = require('../src/atlas/atlas-menu.ts');
const { atlasApiUrls, openSecret, publicApiUrl, sealSecret } = require('../src/atlas/atlas-client.ts');

const { atlasProfile, profileChanges } = require('../src/atlas/atlas-profile.ts');
const { AtlasService } = require('../src/atlas/atlas.service.ts');

const url = process.env.ORDER_FEATURE_TEST_DATABASE_URL;
if (url && (!['localhost', '127.0.0.1'].includes(new URL(url).hostname) || !new URL(url).pathname.includes('test'))) {
  throw new Error('Use an isolated local test database');
}

function withEnv(values, run) {
  const before = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]));
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
  try {
    return run();
  } finally {
    for (const [key, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
}

test('the Atlas server is the configured one, otherwise production and then the test server', () => {
  withEnv({ ATLAS_API_URL: ' http://127.0.0.1:3100/api/ ' }, () => assert.deepEqual(atlasApiUrls(), ['http://127.0.0.1:3100/api']));
  withEnv({ ATLAS_API_URL: undefined }, () => {
    const urls = atlasApiUrls();
    assert.equal(urls.length, 2);
    assert.ok(urls.every((item) => item.startsWith('https://') && item.endsWith('/api')));
    assert.match(urls[0], /production/);
  });
});

test('dish photos are linked only when the server knows its public address', () => {
  withEnv({ PUBLIC_API_URL: undefined, RAILWAY_PUBLIC_DOMAIN: undefined }, () => assert.equal(publicApiUrl(), null));
  withEnv({ PUBLIC_API_URL: undefined, RAILWAY_PUBLIC_DOMAIN: 'pos.example.test' }, () => assert.equal(publicApiUrl(), 'https://pos.example.test/api'));
  withEnv({ PUBLIC_API_URL: 'https://api.example.test/api/', RAILWAY_PUBLIC_DOMAIN: 'pos.example.test' }, () => assert.equal(publicApiUrl(), 'https://api.example.test/api'));
});

test('Atlas follows the general settings of the cafe until it is given its own', () => {
  const general = atlasProfile({ name: 'Маанай Mood', address: 'ул. Токтогула 5', phone: '0700 12-34-56', logoUrl: '/settings/logo?ref=1&v=a' }, 'https://pos.example/api');
  assert.deepEqual(general, { name: 'Маанай Mood', address: 'ул. Токтогула 5', phone: '+996700123456', logoUrl: 'https://pos.example/api/settings/logo?ref=1&v=a' });
  assert.equal(atlasProfile(general, 'http://localhost:3000/api').logoUrl, null, 'Atlas takes pictures only by HTTPS');
  const own = { name: 'Mood на Токтогула', address: 'ул. Токтогула 5', phone: '+996 700 123 456', logoUrl: null };
  assert.deepEqual(profileChanges(general, own, null), { logoUrl: general.logoUrl }, 'empty is filled, own stays, the same phone written differently is the same');
  const renamed = { ...general, address: 'ул. Киевская 1', name: 'Mood' };
  assert.deepEqual(profileChanges(renamed, { ...own, logoUrl: general.logoUrl }, general), { address: 'ул. Киевская 1' }, 'what was taken from the settings follows them');
  assert.deepEqual(profileChanges(renamed, own, general, true), { name: 'Mood', address: 'ул. Киевская 1', logoUrl: general.logoUrl }, 'the button replaces its own as well');
  assert.deepEqual(profileChanges({ name: null, address: null, phone: null, logoUrl: null }, own, general, true), {}, 'nothing is emptied');
});

test('the cafe data reach Atlas once, and an older Atlas is left alone', async () => {
  const link = { cafeId: 'cafe', profile: null };
  const prisma = {
    atlasLink: { findUnique: async () => ({ ...link }), update: async ({ data }) => Object.assign(link, data) },
    settings: { findUnique: async () => ({ id: 's', cafeName: 'Mood', address: 'ул. Токтогула 5', phone: '0700123456' }) }, $queryRaw: async () => [],
  };
  const service = new AtlasService(prisma, {}, { emitBroadcast: () => {}, observe: () => {} }, { log: async () => {} });
  let restaurant = { name: 'Кафе', address: 'ул. Токтогула 5', phone: null };
  const sent = [];
  let asked = 0;
  service.client = () => ({
    restaurant: async () => { asked += 1; return { restaurant }; },
    setProfile: async (changes) => { sent.push(changes); restaurant = { ...restaurant, ...changes }; return { restaurant }; },
  });
  await service.syncProfile('cafe');
  await assert.rejects(service.syncProfile('cafe', true), { status: 409 });
  assert.deepEqual([sent, link.profile], [[], null]);
  restaurant.logoUrl = null;
  await service.syncProfile('cafe');
  assert.deepEqual(sent, [{ phone: '+996700123456' }]);
  const before = asked;
  await service.syncProfile('cafe');
  assert.equal(asked, before, 'nothing has changed, so Atlas is not asked');
  await service.syncProfile('cafe', true);
  assert.deepEqual([sent.at(-1), link.restaurantName], [{ name: 'Mood' }, 'Mood']);
});

test('the cafe key is stored sealed and opens only with the same secret', () => {
  const key = `atlaspos_${randomUUID()}`;
  withEnv({ ATLAS_LINK_SECRET: 'first-test-secret' }, () => {
    const sealed = sealSecret(key);
    assert.equal(sealed.includes(key), false);
    assert.notEqual(sealSecret(key), sealed, 'every sealing uses a fresh nonce');
    assert.equal(openSecret(sealed), key);
    withEnv({ ATLAS_LINK_SECRET: 'another-test-secret' }, () => assert.throws(() => openSecret(sealed)));
    assert.throws(() => openSecret('v0.a.b.c'), /формат/);
  });
});

test('Atlas menu: stop list and warehouse stock decide availability, the Atlas source decides prices and visibility', { skip: !url }, async () => {
  const db = new PrismaClient({ datasourceUrl: url });
  db.$use(tenantPrismaMiddleware);
  const cafe = await db.cafe.create({ data: { name: `Atlas menu ${randomUUID()}` } });
  const foreign = await db.cafe.create({ data: { name: `Atlas other ${randomUUID()}` } });
  try {
    await runWithTenant({ cafeId: foreign.id }, async () => {
      const category = await db.category.create({ data: { name: 'Чужое', sortOrder: 1 } });
      await db.dish.create({ data: { name: 'Чужое блюдо', price: 10, categoryId: category.id } });
    });
    await runWithTenant({ cafeId: cafe.id }, async () => {
      const soups = await db.category.create({ data: { name: 'Супы', sortOrder: 1 } });
      const drinks = await db.category.create({ data: { name: 'Напитки', sortOrder: 2 } });
      const hall = await db.category.create({ data: { name: 'Только зал', sortOrder: 3 } });
      const cola = await db.ingredient.create({ data: { name: 'Кола', kind: 'beverage', unitType: 'count', displayUnit: 'pcs', stock: 0, avgCost: 5 } });
      const juice = await db.ingredient.create({ data: { name: 'Сок', kind: 'beverage', unitType: 'count', displayUnit: 'pcs', stock: 3, avgCost: 5 } });

      const borsch = await db.dish.create({ data: { name: 'Борщ', price: 280, categoryId: soups.id, sortOrder: 1, cookingTime: 12 } });
      await db.dish.create({ data: { name: 'Лагман', price: 300, categoryId: soups.id, sortOrder: 2, isAvailable: false } });
      const hiddenDish = await db.dish.create({ data: { name: 'Суп дня', price: 150, categoryId: soups.id, sortOrder: 3 } });
      const soldOut = await db.dish.create({ data: { name: 'Кола', price: 100, categoryId: drinks.id, sortOrder: 1, stockIngredientId: cola.id, stockAmount: 1, trackInventory: true } });
      const sizes = await db.dish.create({
        data: {
          name: 'Сок', price: 120, categoryId: drinks.id, sortOrder: 2,
          variants: { create: [
            { name: '0,3', price: 120, sortOrder: 1, stockIngredientId: cola.id, stockAmount: 1 },
            { name: '0,5', price: 180, sortOrder: 2, stockIngredientId: juice.id, stockAmount: 1 },
          ] },
        },
        include: { variants: true },
      });
      await db.dish.create({ data: { name: 'Комплимент', price: 10, categoryId: hall.id, sortOrder: 1 } });

      const source = await db.orderSource.create({ data: { cafeId: cafe.id, name: 'Atlas' } });
      await db.dishSourceRule.create({ data: { sourceId: source.id, dishId: borsch.id, price: 320 } });
      await db.dishSourceRule.create({ data: { sourceId: source.id, dishId: hiddenDish.id, visible: false } });
      await db.categorySourceRule.create({ data: { sourceId: source.id, categoryId: hall.id, visible: false } });
      const big = sizes.variants.find((variant) => variant.name === '0,5');
      await db.dishVariantSourcePrice.create({ data: { sourceId: source.id, variantId: big.id, price: 200 } });

      const build = () => buildAtlasMenu(db, cafe.id, { orderSourceId: source.id, imageBase: null, modifiers: new Map() });
      const first = await build();
      const dish = (name) => first.menu.dishes.find((row) => row.name === name);

      assert.equal(first.menu.source, 'edu-pos');
      assert.deepEqual(first.menu.dishes.map((row) => row.name), ['Борщ', 'Лагман', 'Кола', 'Сок'], 'hidden dishes and categories and another cafe stay out; order follows the menu');
      assert.equal(dish('Борщ').price, 320, 'the Atlas source price replaces the menu price');
      assert.equal(dish('Борщ').isAvailable, true);
      assert.equal(dish('Борщ').cookingTime, 12);
      assert.equal(dish('Борщ').imageUrl, null);
      assert.equal(dish('Лагман').isAvailable, false, 'a dish on the stop list is unavailable');
      assert.equal(dish('Лагман').price, 300);
      assert.equal(dish('Кола').isAvailable, false, 'a dish with no stock is unavailable');
      assert.equal(dish('Сок').isAvailable, true, 'one variant in stock keeps the dish on sale');
      assert.deepEqual(dish('Сок').variants.map((row) => [row.name, row.price, row.isAvailable]), [['0,3', 120, false], ['0,5', 200, true]]);

      assert.equal((await build()).hash, first.hash, 'an unchanged menu is not sent again');

      // Stock arrives: the dish is back on sale and the menu has to be sent.
      await db.ingredient.update({ where: { id: cola.id }, data: { stock: 5 } });
      const restocked = await build();
      assert.notEqual(restocked.hash, first.hash);
      assert.equal(restocked.menu.dishes.find((row) => row.id === soldOut.id).isAvailable, true);
      assert.equal(restocked.menu.dishes.find((row) => row.name === 'Сок').variants[0].isAvailable, true);

      // Without the Atlas source every visible dish goes out at its menu price.
      const plain = await buildAtlasMenu(db, cafe.id, { orderSourceId: null, imageBase: null, modifiers: new Map() });
      assert.equal(plain.menu.dishes.find((row) => row.name === 'Борщ').price, 280);
      assert.ok(plain.menu.dishes.some((row) => row.name === 'Суп дня'));
      assert.ok(plain.menu.dishes.some((row) => row.name === 'Комплимент'));
    });
  } finally {
    const cafes = { in: [cafe.id, foreign.id] };
    await db.dishSourceRule.deleteMany({ where: { cafeId: cafes } });
    await db.dishVariantSourcePrice.deleteMany({ where: { cafeId: cafes } });
    await db.categorySourceRule.deleteMany({ where: { cafeId: cafes } });
    await db.orderSource.deleteMany({ where: { cafeId: cafes } });
    await db.dish.deleteMany({ where: { cafeId: cafes } });
    await db.ingredient.deleteMany({ where: { cafeId: cafes } });
    await db.category.deleteMany({ where: { cafeId: cafes } });
    await db.cafe.deleteMany({ where: { id: cafes } });
    await db.$disconnect();
  }
});
