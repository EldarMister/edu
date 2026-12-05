require('ts-node/register/transpile-only');
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { ValidationPipe } = require('@nestjs/common');
const { runWithTenant, tenantPrismaMiddleware } = require('../src/tenant/tenant-context.ts');
const { MenuEntryService } = require('../src/admin/menu-entry.service.ts');
const { CatalogService } = require('../src/admin/catalog.service.ts');
const { MenuEntryDto } = require('../src/admin/menu-entry.dto.ts');
const { RecipesService } = require('../src/warehouse/recipes.service.ts');
const { MenuModifiersService } = require('../src/warehouse/menu-modifiers.ts');

const url = process.env.ORDER_FEATURE_TEST_DATABASE_URL;
if (url && (!['localhost', '127.0.0.1'].includes(new URL(url).hostname) || !new URL(url).pathname.includes('test'))) {
  throw Error('A dedicated local test database is required');
}

test('order sources in catalog: atomic prices, visibility and tenant isolation', { skip: !url }, async () => {
  const db = new PrismaClient({ datasourceUrl: url });
  db.$use(tenantPrismaMiddleware);
  const scope = await db.cafe.create({ data: { name: 'Catalog F9 ' + randomUUID() } });
  const foreign = await db.cafe.create({ data: { name: 'Catalog F9 ' + randomUUID() } });
  const foreignSource = await db.orderSource.create({ data: { cafeId: foreign.id, name: 'Чужой' } });
  try {
    await runWithTenant({ cafeId: scope.id }, async () => {
      const actor = { id: randomUUID(), cafeId: scope.id, role: 'OWNER', name: 'QA' };
      const events = { emitBroadcast() {} }, audit = { async log() {} };
      const catalog = new CatalogService(db, events, audit);
      const entries = new MenuEntryService(db, new RecipesService(db), new MenuModifiersService(db), events, audit);
      const source = await db.orderSource.create({ data: { cafeId: scope.id, name: 'Доставка' } });
      const second = await db.orderSource.create({ data: { cafeId: scope.id, name: 'Самовывоз' } });
      const rule = { sourceId: source.id, visible: false };
      const category = await catalog.createCategory({ name: 'Горячее', sourceRules: [rule] }, actor);
      assert.deepEqual(category.sourceRules, [rule]);
      assert.deepEqual((await catalog.categoriesAll()).find((row) => row.id === category.id).sourceRules, [rule]);
      await assert.rejects(catalog.updateCategory(category.id, { name: 'Изменённое', sourceRules: [{ ...rule, sourceId: foreignSource.id }] }, actor), /Источник заказа недоступен/);
      assert.equal((await catalog.categoriesAll()).find((row) => row.id === category.id).name, 'Горячее');
      assert.deepEqual((await catalog.updateCategory(category.id, { sourceRules: [{ ...rule, visible: true }] }, actor)).sourceRules, []);

      const variants = [{ name: 'Маленькая', price: 110, sourcePrices: [{ sourceId: source.id, price: 125.5 }] }, { name: 'Большая', price: 140 }];
      const make = { catalogKind: 'goods', requestKey: randomUUID(), dish: {
        name: 'Бутылка', categoryId: category.id, variants,
        sourceRules: [{ ...rule, visible: true, price: null }, { sourceId: second.id, visible: false, price: null }],
      } };
      const body = { type: 'body', metatype: MenuEntryDto };
      const pipe = new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true });
      await pipe.transform(make, body);
      const malformed = (price) => ({ ...make, dish: { ...make.dish, sourceRules: [{ ...rule, price }] } });
      for (const price of [-1, 1.001, 100000000, undefined]) await assert.rejects(pipe.transform(malformed(price), body));
      const initial = await entries.save(null, make, actor);
      assert.deepEqual(initial.dish.sourceRules, [{ sourceId: second.id, visible: false, price: null }]);
      assert.deepEqual(initial.dish.variants.map((v) => [Number(v.price), v.sourcePrices.map((p) => Number(p.price))]), [[110, [125.5]], [140, []]]);
      const edit = { catalogKind: 'goods', expectedVersion: initial.recipe.version, dish: {
        name: 'Бутылка новая', categoryId: category.id, sourceRules: [{ ...rule, visible: true, price: 135 }],
        variants: initial.dish.variants.map(({ id, name, price }) => ({ id, name, price: Number(price) })),
      } };
      const invalid = { ...edit, dish: { ...edit.dish, variants: [
        { ...edit.dish.variants[0], sourcePrices: [{ sourceId: foreignSource.id, price: 1 }] }, edit.dish.variants[1],
      ] } };
      await assert.rejects(entries.save(initial.dish.id, invalid, actor), /Источник заказа недоступен/);
      const unchanged = await entries.get(initial.dish.id);
      assert.equal(unchanged.dish.name, 'Бутылка');
      assert.equal(unchanged.recipe.version, initial.recipe.version);
      const saved = await entries.save(initial.dish.id, edit, actor);
      assert.equal(saved.dish.sourceRules.length, 2);
      assert.equal(Number(saved.dish.variants[0].sourcePrices[0].price), 125.5);
      await db.orderSource.update({ where: { id: second.id }, data: { archivedAt: new Date() } });
      const reset = await entries.save(initial.dish.id, { ...edit, expectedVersion: saved.recipe.version,
        dish: { ...edit.dish, sourceRules: [{ ...rule, visible: true, price: null }],
          variants: [{ ...edit.dish.variants[0], sourcePrices: [{ sourceId: source.id, price: null }] }, edit.dish.variants[1]] } }, actor);
      assert.deepEqual(reset.dish.sourceRules, []);
      assert.deepEqual(reset.dish.variants.map((v) => v.sourcePrices), [[], []]);
      assert.equal(await db.dishSourceRule.count({ where: { dishId: initial.dish.id, sourceId: second.id } }), 1);
      await assert.rejects(entries.save(initial.dish.id, { ...edit, expectedVersion: reset.recipe.version,
        dish: { ...edit.dish, sourceRules: [{ sourceId: second.id, visible: true, price: 140 }] } }, actor), /Источник заказа недоступен/);
      const weighted = await entries.save(null, { catalogKind: 'recipe', requestKey: randomUUID(), dish: {
        name: 'Чай', categoryId: category.id, price: 200, isWeighted: true, weightedMeasure: 'weight', weightedPriceBase: 100,
        sourceRules: [{ sourceId: source.id, visible: true, price: 225.75 }],
      } }, actor);
      assert.deepEqual([weighted.dish.weightedPriceBase, Number(weighted.dish.price), Number(weighted.dish.sourceRules[0].price)], [100, 200, 225.75]);
    });
  } finally {
    const where = { cafeId: { in: [scope.id, foreign.id] } };
    try {
      await db.$transaction([
        db.dish.deleteMany({ where }), db.category.deleteMany({ where }), db.ingredient.deleteMany({ where }),
        db.cafe.deleteMany({ where: { id: where.cafeId } }),
      ]);
    } finally { await db.$disconnect(); }
  }
});
