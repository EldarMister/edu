require('ts-node/register/transpile-only');
require('reflect-metadata');
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { plainToInstance } = require('class-transformer');
const { validate } = require('class-validator');
const { PrismaClient } = require('@prisma/client');
const { MenuEntryDto } = require('../src/admin/menu-entry.dto.ts');
const { UpdateDishDto } = require('../src/admin/dto.ts');
const { CatalogService } = require('../src/admin/catalog.service.ts');
const { MenuEntryService } = require('../src/admin/menu-entry.service.ts');
const { RecipesService } = require('../src/warehouse/recipes.service.ts');
const { MenuModifiersService } = require('../src/warehouse/menu-modifiers.ts');
const { runWithTenant, tenantPrismaMiddleware } = require('../src/tenant/tenant-context.ts');

const url = process.env.ORDER_FEATURE_TEST_DATABASE_URL;
if (url && (!['localhost', '127.0.0.1'].includes(new URL(url).hostname) || !new URL(url).pathname.includes('test'))) {
  throw new Error('Only a dedicated local test database is allowed');
}
const entry = (categoryId, fields = {}) => ({
  requestKey: randomUUID(), catalogKind: 'recipe', dish: { name: 'EDU QA · Время', categoryId, price: 200, ...fields },
});

test('menu entry and legacy catalogue validate minutes and the seconds remainder', async () => {
  for (const [fields, valid] of [
    [{}, true], [{ cookingTime: 2, cookingTimeSeconds: 30 }, true], [{ cookingTime: 0, cookingTimeSeconds: 59 }, true],
    [{ cookingTime: null, cookingTimeSeconds: 0 }, true], [{ cookingTimeSeconds: 60 }, false],
    [{ cookingTimeSeconds: -1 }, false], [{ cookingTimeSeconds: 0.5 }, false], [{ cookingTime: 2 ** 31 }, false],
  ]) {
    assert.equal((await validate(plainToInstance(MenuEntryDto, entry('main', fields)))).length === 0, valid);
    assert.equal((await validate(plainToInstance(UpdateDishDto, fields))).length === 0, valid);
  }
});

test('PostgreSQL: duration round-trips across legacy and new catalogue writers', { skip: !url }, async () => {
  const db = new PrismaClient({ datasourceUrl: url });
  db.$use(tenantPrismaMiddleware);
  const cafe = await db.cafe.create({ data: { name: 'EDU QA · Время' } });
  const actor = { id: randomUUID(), cafeId: cafe.id, name: 'EDU QA', role: 'OWNER' };
  const events = { emitBroadcast() {} }, audit = { async log() {} };
  const menu = new MenuEntryService(db, new RecipesService(db), new MenuModifiersService(db), events, audit);
  const catalog = new CatalogService(db, events, audit);
  const duration = dish => [dish.cookingTime, dish.cookingTimeSeconds];
  try {
    await runWithTenant({ cafeId: cafe.id }, async () => {
      const category = await db.category.create({ data: { name: 'Главный экран', prepStation: 'none' } });
      const old = await catalog.createDish(entry(category.id, { name: 'EDU QA · Время старого API', cookingTime: 7 }).dish, actor);
      assert.deepEqual(duration((await menu.get(old.id)).dish), [7, 0]);
      const tested = entry(category.id, { cookingTime: 2, cookingTimeSeconds: 30 });
      const saved = await menu.save(null, tested, actor);
      assert.deepEqual(duration(saved.dish), [2, 30]);
      assert.equal((await menu.save(null, tested, actor)).dish.id, saved.dish.id);
      assert.deepEqual(duration((await menu.get(saved.dish.id)).dish), [2, 30]);
      const oldEntry = entry(category.id);
      const edited = await menu.save(saved.dish.id, { ...oldEntry, expectedVersion: saved.recipe.version }, actor);
      assert.deepEqual(duration(edited.dish), [2, 30]);
      assert.deepEqual(duration(await catalog.updateDish(saved.dish.id, { price: 250 }, actor)), [2, 30]);
      assert.deepEqual(duration(await catalog.updateDish(saved.dish.id, { cookingTime: 8 }, actor)), [8, 0]);
      assert.deepEqual(duration(await catalog.updateDish(saved.dish.id, { cookingTime: 0, cookingTimeSeconds: 15 }, actor)), [0, 15]);
      assert.deepEqual(duration(await catalog.updateDish(saved.dish.id, { cookingTime: null }, actor)), [null, 0]);
    });
  } finally {
    await db.dish.deleteMany({ where: { cafeId: cafe.id } });
    await db.category.deleteMany({ where: { cafeId: cafe.id } });
    await db.cafe.delete({ where: { id: cafe.id } });
    await db.$disconnect();
  }
});
