require('ts-node/register/transpile-only');
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { runWithTenant, tenantPrismaMiddleware } = require('../src/tenant/tenant-context.ts');
const { CatalogService } = require('../src/admin/catalog.service.ts');
const { MenuEntryService } = require('../src/admin/menu-entry.service.ts');
const { RecipesService } = require('../src/warehouse/recipes.service.ts');
const { MenuModifiersService } = require('../src/warehouse/menu-modifiers.ts');
const { DeliveryIntegrationService } = require('../src/delivery-integration/delivery-integration.service.ts');

const url = process.env.ORDER_FEATURE_TEST_DATABASE_URL;
if (url && (!['localhost', '127.0.0.1'].includes(new URL(url).hostname) || !new URL(url).pathname.includes('test'))) {
  throw new Error('Only a dedicated local test database is allowed');
}
const duplicate = /Тех\. карта с названием .+ уже существует/;

test('recipe names are unique per café across public writers and restore operations', { skip: !url }, async (t) => {
  const db = new PrismaClient({ datasourceUrl: url });
  db.$use(tenantPrismaMiddleware);
  const cafes = await Promise.all(['A', 'B'].map((letter) => db.cafe.create({ data: { name: 'EDU QA · ' + letter } })));
  const events = { emitBroadcast() {} }, audit = { async log() {} };
  const menu = new MenuEntryService(db, new RecipesService(db), new MenuModifiersService(db), events, audit);
  const catalog = new CatalogService(db, events, audit);
  const delivery = new DeliveryIntegrationService(db, undefined, events);
  const actor = { id: randomUUID(), role: 'OWNER', name: 'EDU QA', cafeId: cafes[0].id };
  const name = 'EDU QA · Рис 50%_А';
  const dto = (categoryId, title, catalogKind = 'recipe') => ({
    catalogKind, requestKey: randomUUID(), dish: { categoryId, name: title, price: 100, prepStation: 'none' },
  });
  const csv = (...rows) => ({ originalname: 'QA.csv', buffer: Buffer.from(['Название;Категория;Цена', ...rows].join('\n')) });
  try {
    await runWithTenant({ cafeId: cafes[0].id }, async () => {
      const [first, second] = await Promise.all(['Рецепты', 'Другие'].map((title) =>
        db.category.create({ data: { name: title, prepStation: 'none' } })));
      const input = dto(first.id, name);
      const saved = await menu.save(null, input, actor);
      await t.test('create retry replays the same ID, name is case insensitive across categories, goods can share it', async () => {
        assert.equal((await menu.save(null, input, actor)).dish.id, saved.dish.id);
        await assert.rejects(menu.save(null, dto(second.id, name.toLowerCase()), actor), duplicate);
        await assert.rejects(menu.save(null, { ...dto(second.id, 'Другое'), requestKey: input.requestKey }, actor), /Ключ создания уже использован/);
        assert.equal((await menu.save(null, dto(second.id, name, 'goods'), actor)).dish.catalogKind, 'goods');
        await menu.save(null, dto(second.id, name.replace('%_', 'XY')), actor);
      });
      await t.test('copy and rename check the destination, including the older catalogue endpoint', async () => {
        const copy = dto(second.id, name + ' (копия)');
        const current = await menu.save(null, copy, actor);
        await assert.rejects(menu.save(null, { ...copy, requestKey: randomUUID() }, actor), duplicate);
        await assert.rejects(menu.save(current.dish.id, { ...copy, expectedVersion: current.dish.recipeVersion, dish: { ...copy.dish, name } }, actor), duplicate);
        await assert.rejects(catalog.updateDish(current.dish.id, { name }, actor), duplicate);
        await assert.rejects(catalog.createDish({ ...input.dish, categoryId: second.id }, actor), duplicate);
      });
      await t.test('concurrent creates through two endpoints produce exactly one ordinary recipe', async () => {
        const incoming = dto(second.id, 'EDU QA · Рис наперегонки');
        const attempts = await Promise.allSettled([
          menu.save(null, incoming, actor), catalog.createDish(incoming.dish, actor),
        ]);
        assert.equal(attempts.filter((outcome) => outcome.status === 'fulfilled').length, 1);
        const failed = attempts.find((outcome) => outcome.status === 'rejected');
        assert.match(failed.reason.message, duplicate);
        assert.equal(await db.dish.count({ where: { name: incoming.dish.name, catalogKind: 'recipe' } }), 1);
      });
      await t.test('existing duplicate recipes can still be edited without renaming', async () => {
        const old = await db.dish.create({ data: { categoryId: second.id, name, price: 80, catalogKind: 'recipe' } });
        const unchanged = { ...dto(second.id, name), expectedVersion: old.recipeVersion };
        assert.equal((await menu.save(old.id, unchanged, actor)).dish.id, old.id);
        assert.equal((await catalog.updateDish(old.id, { price: 81 }, actor)).id, old.id);
        assert.equal((await catalog.updateDish(old.id, { name: 'EDU QA · Новое имя' }, actor)).name, 'EDU QA · Новое имя');
      });
      await t.test('spreadsheet preview and application agree, including two new conflicting rows in the same file', async () => {
        const existing = csv(name + ';Рецепты;100');
        assert.equal((await menu.importCatalogue('recipe', existing, false, true, actor)).rows[0].exists, true);
        assert.equal((await menu.importCatalogue('recipe', existing, true, true, actor)).count, 0);
        for (const file of [csv(name.toLowerCase() + ';Другие;100'), csv('EDU QA · Новая;Рецепты;11', 'EDU QA · новая;Другие;22')]) {
          const preview = await menu.importCatalogue('recipe', file, false, true, actor);
          assert.match(preview.errors[0].message, duplicate);
          await assert.rejects(menu.importCatalogue('recipe', file, true, true, actor), duplicate);
        }
        assert.equal(await db.dish.count({ where: { name: 'EDU QA · Новая' } }), 0);
      });
      await t.test('archiving frees the name and conflicting single and category restores roll back', async () => {
        const group = await db.category.create({ data: { name: 'Корзина', prepStation: 'none' } });
        const title = 'EDU QA · Возврат';
        const one = await menu.save(null, dto(group.id, title), actor);
        await catalog.deleteDish(one.dish.id, actor);
        const two = await menu.save(null, dto(first.id, title), actor);
        await assert.rejects(catalog.restoreRecipe(one.dish.id, actor), duplicate);
        await catalog.deleteDish(two.dish.id, actor);
        await catalog.restoreRecipe(one.dish.id, actor);
        await catalog.deleteCategory(group.id, { strategy: 'delete' }, actor);
        await catalog.restoreRecipe(two.dish.id, actor);
        await assert.rejects(catalog.restoreCategory(group.id, actor), duplicate);
        assert.ok((await db.category.findUniqueOrThrow({ where: { id: group.id } })).archivedAt);
        await catalog.deleteDish(two.dish.id, actor);
        await catalog.restoreCategory(group.id, actor);
      });
      await t.test('delivery catalogue cannot rename a different recipe onto an occupied name', async () => {
        const target = await menu.save(null, dto(second.id, 'EDU QA · Для доставки'), actor);
        const product = { id: target.dish.id, name, description: '', composition: '', imageUrl: '', price: 3, available: true, sortOrder: 1, soldByWeight: false };
        await assert.rejects(delivery.importMenu({ categories: [{ id: second.id, name: second.name, sortOrder: 0, products: [product] }] }), duplicate);
        assert.equal((await db.dish.findUniqueOrThrow({ where: { id: target.dish.id } })).name, 'EDU QA · Для доставки');
      });
    });
    await runWithTenant({ cafeId: cafes[1].id }, async () => {
      const category = await db.category.create({ data: { name: 'Рецепты', prepStation: 'none' } });
      assert.equal((await menu.save(null, dto(category.id, name), { ...actor, cafeId: cafes[1].id })).dish.name, name);
    });
  } finally {
    const cafeIds = { in: cafes.map((cafe) => cafe.id) };
    await db.dish.deleteMany({ where: { cafeId: cafeIds } });
    await db.ingredient.deleteMany({ where: { cafeId: cafeIds } });
    await db.category.deleteMany({ where: { cafeId: cafeIds } });
    await db.cafe.deleteMany({ where: { id: cafeIds } });
    await db.$disconnect();
  }
});
