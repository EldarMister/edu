require('ts-node/register/transpile-only');
const assert = require('node:assert/strict');
const test = require('node:test');
const { randomUUID } = require('node:crypto');
const { Prisma, PrismaClient } = require('@prisma/client');
const { runWithTenant, tenantPrismaMiddleware } = require('../src/tenant/tenant-context.ts');
const { IngredientsService } = require('../src/warehouse/ingredients.service.ts');
const { PreparationProductionService } = require('../src/warehouse/preparation-production.ts');
const { PurchasesService } = require('../src/warehouse/purchases.service.ts');
const { RecipesService } = require('../src/warehouse/recipes.service.ts');
const { postStockMovement } = require('../src/warehouse/stock-posting.ts');

const url = process.env.ORDER_FEATURE_TEST_DATABASE_URL;
if (url && (!['localhost', '127.0.0.1'].includes(new URL(url).hostname) || !new URL(url).pathname.includes('test'))) {
  throw new Error('Dedicated local test database required');
}

test('recipe estimates retain a proven depleted price, including zero, apart from physical and historical costs', { skip: !url }, async () => {
  const db = new PrismaClient({ datasourceUrl: url });
  db.$use(tenantPrismaMiddleware);
  const cafe = await db.cafe.create({ data: { name: 'Depleted recipe inputs ' + randomUUID() } });
  const actor = { id: randomUUID(), cafeId: cafe.id, role: 'OWNER', name: 'QA' };
  try {
    await runWithTenant({ cafeId: cafe.id }, async () => {
      const ingredients = new IngredientsService(db), preparations = new PreparationProductionService(db);
      const recipes = new RecipesService(db), purchases = new PurchasesService(db);
      const category = await db.category.create({ data: { name: 'Техкарты' } });
      const elsewhere = await db.warehouse.create({ data: { name: 'Без сырья' } });
      const neverPriced = await ingredients.create({ name: 'Сырьё без цены', unit: 'g' });
      for (const price of [100, 0]) {
        const flour = await ingredients.create({ name: 'Мука ' + price, unit: 'kg' });
        const prep = await preparations.saveCard({ name: 'Основа ' + price, unit: 'kg', mode: 'virtual', outputUnit: 'g',
          outputQuantity: 250, requestKey: randomUUID(), items: [{ ingredientId: flour.id, quantity: 500, unit: 'g' }] });
        const dish = await db.dish.create({ data: { categoryId: category.id, name: 'Порция ' + price, price: 100,
          variants: { create: [{ name: 'Большая', price: 150 }, { name: 'Без расхода', price: 0 }] } }, include: { variants: true } });
        const large = dish.variants.find((variant) => variant.name === 'Большая');
        const empty = dish.variants.find((variant) => variant.name === 'Без расхода');
        await recipes.saveDraft(dish.id, { expectedVersion: 1, items: [{ ingredientId: prep.id, amount: 125, unit: 'g',
          variantAmounts: { [large.id]: 250, [empty.id]: 0 } }] });
        const receipt = (purchasePrice) => purchases.create({ complete: true,
          items: [{ ingredientId: flour.id, unit: 'kg', quantity: 1, purchasePrice }] }, actor);
        const withdraw = () => db.$transaction(tx => postStockMovement(tx, { ingredientId: flour.id, warehouse: null,
          change: new Prisma.Decimal(-1000), valuation: 'average', movement: { type: 'sale', sourceType: 'order', sourceId: randomUUID() } }));
        const costs = async () => {
          const card = await preparations.getRecipe(prep.id);
          const [row] = await ingredients.findAll({ search: prep.name });
          const dishCard = await recipes.preview({ dishId: dish.id, items: [{ ingredientId: prep.id, amount: 125, unit: 'g' }] });
          return [card.totalCost, card.items[0].lineCost, row.recipeUnitCost, dishCard.foodCost, dishCard.costKnown];
        };
        assert.deepEqual(await costs(), [null, null, null, null, false]);
        await receipt(price);
        const expected = [price / 2, price / 2, price * 2, price / 4, true];
        assert.deepEqual(await costs(), expected);
        const sale = await withdraw();
        assert.deepEqual(await costs(), expected);
        const mixed = await recipes.preview({ dishId: dish.id, items: [
          { ingredientId: prep.id, amount: 125, unit: 'g' }, { ingredientId: neverPriced.id, amount: 1, unit: 'g' },
        ] });
        assert.deepEqual([mixed.foodCost, mixed.partialFoodCost, mixed.missingCosts], [null, price / 4, [neverPriced.name]]);
        const largeCard = await recipes.getByDish(dish.id, large.id);
        const emptyCard = await recipes.getByDish(dish.id, empty.id);
        assert.deepEqual([largeCard.foodCost, largeCard.costKnown, emptyCard.foodCost, emptyCard.costKnown], [price / 2, true, 0, true]);
        assert.equal((await preparations.getRecipe(prep.id, elsewhere.id)).totalCost, null);
        assert.equal((await ingredients.findAll({ search: prep.name, warehouseId: elsewhere.id }))[0].recipeUnitCost, null);
        assert.equal((await db.ingredient.findUniqueOrThrow({ where: { id: flour.id } })).valuationKnown, false);
        await receipt(200);
        assert.deepEqual(await costs(), [100, 100, 400, 50, true]);
        const saved = await db.stockMovement.findUniqueOrThrow({ where: { id: sale.movement.id } });
        assert.equal(saved.costKnown, true);
        assert.equal(saved.costAtMoment.toNumber(), price / 1000);
        await db.ingredient.update({ where: { id: flour.id }, data: { valuationKnown: false } });
        const incomplete = await withdraw();
        assert.equal(incomplete.movement.costKnown, false);
        assert.deepEqual(await costs(), [null, null, null, null, false]);
      }
    });
  } finally {
    const where = { cafeId: cafe.id };
    await db.stockMovement.deleteMany({ where });
    await db.purchaseItem.deleteMany({ where });
    await db.purchase.deleteMany({ where });
    await db.dish.deleteMany({ where });
    await db.category.deleteMany({ where });
    await db.preparationRecipeItem.deleteMany({ where });
    await db.preparationRecipe.deleteMany({ where });
    await db.ingredient.deleteMany({ where });
    await db.warehouse.deleteMany({ where });
    await db.cafe.delete({ where: { id: cafe.id } });
    await db.$disconnect();
  }
});
