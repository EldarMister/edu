require('ts-node/register/transpile-only');
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { CatalogController } = require('../src/admin/catalog.controller.ts');
const { CatalogService } = require('../src/admin/catalog.service.ts');
const { RecipesService } = require('../src/warehouse/recipes.service.ts');
const { runWithTenant, tenantPrismaMiddleware } = require('../src/tenant/tenant-context.ts');

const url = process.env.ORDER_FEATURE_TEST_DATABASE_URL;
if (url && (!['localhost', '127.0.0.1'].includes(new URL(url).hostname) || !new URL(url).pathname.includes('test'))) {
  throw new Error('Dedicated local PostgreSQL test database required');
}

test('Set preview permits read-only staff who can view menu and warehouse costs', () => {
  const preview = { foodCost: 25 };
  const catalog = new CatalogController({ previewSet: () => preview });
  const dto = { components: [] };
  const permissions = {
    sections: { menu: true, warehouse: true },
    actions: { warehouseCosts: true },
    readOnlySections: ['menu', 'warehouse'],
  };
  const admin = { role: 'ADMIN', permissions };
  assert.equal(catalog.previewSet(dto, admin), preview);
  assert.equal(catalog.previewSet(dto, { role: 'OWNER' }), preview);
  for (const section of ['menu', 'warehouse']) {
    const user = { ...admin, permissions: { ...permissions, sections: { ...permissions.sections, [section]: false } } };
    assert.throws(() => catalog.previewSet(dto, user), { status: 403 });
  }
  assert.throws(() => catalog.previewSet(dto, { ...admin, permissions: { ...permissions, actions: { warehouseCosts: false } } }),
    { status: 403 });
});

test('Set draft and saved tech card share the stock cost, rounding, tax and missing costs', { skip: !url }, async () => {
  const db = new PrismaClient({ datasourceUrl: url });
  db.$use(tenantPrismaMiddleware);
  const cafe = await db.cafe.create({ data: { name: randomUUID() } });
  const foreign = await db.cafe.create({ data: { name: randomUUID() } });
  const catalog = new CatalogService(db, { emitBroadcast() {} }, { async log() {} });
  const recipes = new RecipesService(db);
  const actor = { id: randomUUID(), name: 'QA', cafeId: cafe.id, role: 'OWNER' };
  const displayed = ({ price, foodCost, taxAmount, markupPercent, marginPercent, marginAmount }) =>
    [price, foodCost, taxAmount, markupPercent, marginPercent, marginAmount];
  try {
    const foreignDish = await runWithTenant({ cafeId: foreign.id }, async () => {
      const category = await db.category.create({ data: { name: 'Чужие блюда' } });
      return db.dish.create({ data: { categoryId: category.id, name: 'Чужой товар', price: 100 } });
    });
    await runWithTenant({ cafeId: cafe.id }, async () => {
      const category = await db.category.create({ data: { name: 'Кухня' } });
      const egg = await db.ingredient.create({ data: {
        name: 'Яйцо', unitType: 'count', displayUnit: 'pcs', roundPieceWriteoff: true, stock: 100, avgCost: 12, valuationKnown: true,
      } });
      const bottle = await db.ingredient.create({ data: {
        name: 'Бутылка', kind: 'goods', unitType: 'count', displayUnit: 'pcs', stock: 100, avgCost: 3, valuationKnown: true,
      } });
      const knownDish = await db.dish.create({ data: { categoryId: category.id, name: 'Омлет', price: 50 } });
      const variant = await db.dishVariant.create({ data: {
        dishId: knownDish.id, name: 'Мини', price: 25, recipeMetadata: { instructions: 'Собственный состав' },
      } });
      await db.recipeItem.create({ data: {
        dishId: knownDish.id, variantId: variant.id, ingredientId: egg.id, amount: 0.4, amountUnit: 'pcs',
      } });
      const goods = await db.dish.create({ data: {
        categoryId: category.id, name: 'Две бутылки', price: 40, catalogKind: 'goods', stockIngredientId: bottle.id, stockAmount: 2,
      } });
      const unknown = await db.ingredient.create({ data: { name: 'Соль без цены', stock: 100 } });
      const missingDish = await db.dish.create({ data: { categoryId: category.id, name: 'Позже', price: 50 } });
      await db.recipeItem.create({ data: { dishId: missingDish.id, ingredientId: unknown.id, amount: 10, amountUnit: 'g' } });
      const components = [
        { dishId: knownDish.id, dishVariantId: variant.id, quantity: 3 },
        { dishId: goods.id, quantity: 2 },
      ];

      assert.deepEqual(displayed(await catalog.previewSet({ price: 120, components: [] })), [120, null, 0, null, null, null]);
      assert.equal(await db.category.count({ where: { name: 'Сеты' } }), 0);
      const tax = await db.menuTax.create({ data: { name: 'НДС', rate: 20, type: 'vat' } });
      await db.settings.create({ data: { taxesEnabled: true } });
      await db.category.create({ data: { name: 'Сеты', taxId: tax.id } });

      const draft = await catalog.previewSet({ price: 120, components });
      // Cost uses the recipe norm, including when stock debits round up to whole pieces.
      assert.deepEqual(displayed(draft), [120, 26.4, 20, 278.79, 73.6, 73.6]);
      assert.equal(draft.costBasis, 'components');
      assert.equal(draft.costKnown, true);
      assert.deepEqual(draft.components.map(({ quantity, variantName, foodCost }) => [quantity, variantName, foodCost]),
        [[3, 'Мини', 14.4], [2, null, 12]]);
      assert.equal(await db.dish.count({ where: { isSet: true } }), 0);
      const saved = await catalog.createSet({ name: 'Завтрак', price: 120, components }, actor);
      assert.deepEqual(displayed(await recipes.getByDish(saved.id)), displayed(draft));

      const edited = await catalog.previewSet({
        dishId: saved.id, price: 180, components: components.map((component) => ({ ...component, quantity: 1 })),
      });
      assert.deepEqual(displayed(edited), [180, 10.8, 30, 1288.89, 92.8, 139.2]);
      assert.deepEqual(displayed(await catalog.previewSet({ dishId: saved.id, price: null, components })),
        [null, 26.4, null, null, null, null]);
      assert.deepEqual(displayed(await catalog.previewSet({ dishId: saved.id, components, taxId: null, taxExempt: true })),
        [120, 26.4, 0, 354.55, 78, 93.6]);
      const incomplete = await catalog.previewSet({ dishId: saved.id, components: [...components, { dishId: missingDish.id }] });
      assert.deepEqual(displayed(incomplete), [120, null, 20, null, null, null]);
      assert.equal(incomplete.accountingConfigured, true);
      assert.equal(incomplete.partialFoodCost, 26.4);
      assert.deepEqual(incomplete.missingCosts, ['Соль без цены']);
      assert.deepEqual(displayed(await recipes.getByDish(saved.id)), displayed(draft));
      assert.equal(await db.recipeRevision.count({ where: { dishId: saved.id } }), 0);
      assert.equal(await db.stockMovement.count({}), 0);

      await assert.rejects(catalog.previewSet({ price: 120, components: [{ dishId: foreignDish.id }] }), /Блюдо состава не найдено/);
      await assert.rejects(catalog.previewSet({ price: 120, components: [{ dishId: knownDish.id }] }), /Выберите вариант/);
      await assert.rejects(catalog.previewSet({ price: 120, components: [{ dishId: goods.id, dishVariantId: variant.id }] }), /Вариант блюда/);

      await db.recipeItem.create({
        data: { dishId: saved.id, ingredientId: egg.id, amount: 0.5, amountUnit: 'pcs' },
      });
      const rootRecipe = await catalog.previewSet({ dishId: saved.id, components });
      assert.deepEqual([rootRecipe.costBasis, rootRecipe.foodCost, rootRecipe.stockItem, rootRecipe.components], ['recipe', 6, null, []]);
      assert.deepEqual(displayed(rootRecipe), displayed(await recipes.getByDish(saved.id)));

      await recipes.updateSettings(saved.id, { stockIngredientId: bottle.id, stockAmount: 3, stockUnit: 'pcs' }, actor);
      const directStock = await catalog.previewSet({ dishId: saved.id, components });
      assert.deepEqual([directStock.costBasis, directStock.foodCost, directStock.stockItem?.id, directStock.components], ['stock', 9, bottle.id, []]);
      assert.deepEqual(displayed(directStock), displayed(await recipes.getByDish(saved.id)));

      const bar = await db.warehouse.create({ data: { name: 'Бар', number: 1 } });
      await db.stationWarehouse.create({ data: { warehouseId: bar.id, stationId: 'bar' } });
      await db.warehouseStock.create({ data: { warehouseId: bar.id, ingredientId: bottle.id, stock: 50, avgCost: 7, valuationKnown: true } });
      const moved = await catalog.previewSet({ dishId: saved.id, components, prepStation: 'bar' });
      assert.deepEqual([moved.foodCost, moved.stockItem?.warehouseName, moved.components], [21, bar.name, []]);
      assert.equal((await recipes.getByDish(saved.id)).foodCost, 9);
      await catalog.updateSet(saved.id, { prepStation: 'bar' }, actor);
      const inherited = await catalog.previewSet({ dishId: saved.id, components, prepStation: null });
      assert.equal(inherited.foodCost, 9);
      assert.equal((await catalog.previewSet({ dishId: saved.id, components })).foodCost, 21);
      await assert.rejects(catalog.previewSet({ dishId: saved.id, components, prepStation: randomUUID() }), /действующую станцию/);
    });
  } finally {
    const where = { cafeId: { in: [cafe.id, foreign.id] } };
    await db.setComponent.deleteMany({ where });
    await db.recipeRevision.deleteMany({ where });
    await db.dish.deleteMany({ where });
    await db.ingredient.deleteMany({ where });
    await db.category.deleteMany({ where });
    await db.menuTax.deleteMany({ where });
    await db.settings.deleteMany({ where });
    await db.warehouse.deleteMany({ where });
    await db.cafe.deleteMany({ where: { id: { in: [cafe.id, foreign.id] } } });
    await db.$disconnect();
  }
});
