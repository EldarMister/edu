require('ts-node/register/transpile-only');
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { runWithTenant, tenantPrismaMiddleware } = require('../src/tenant/tenant-context.ts');
const { MenuEntryService } = require('../src/admin/menu-entry.service.ts');
const { CatalogController } = require('../src/admin/catalog.controller.ts');
const { CatalogService } = require('../src/admin/catalog.service.ts');
const { MenuPriceBatchDto } = require('../src/admin/menu-prices.dto.ts');
const { getDefaultPermissionsByRole } = require('../src/common/permissions.ts');
const { RecipesService } = require('../src/warehouse/recipes.service.ts');
const { MenuModifiersService } = require('../src/warehouse/menu-modifiers.ts');
const { IngredientsService } = require('../src/warehouse/ingredients.service.ts');
const { redactWarehouseCosts } = require('../src/warehouse/warehouse-cost.interceptor.ts');
const { PermissionsGuard } = require('../src/common/guards/permissions.guard.ts');
const { Reflector } = require('@nestjs/core');
const { ValidationPipe } = require('@nestjs/common');
const { MenuEntryDto } = require('../src/admin/menu-entry.dto.ts');
const url = process.env.ORDER_FEATURE_TEST_DATABASE_URL;
if (
  url &&
  (!['localhost', '127.0.0.1'].includes(new URL(url).hostname) ||
    !new URL(url).pathname.includes('test'))
)
  throw new Error('Only a dedicated local test database is allowed');

test(
  'Menu pages: one atomic save, stable goods identity and recipe rollback',
  { skip: !url },
  async (t) => {
    const db = new PrismaClient({ datasourceUrl: url });
    db.$use(tenantPrismaMiddleware);
    let afterDishRead;
    db.$use(async (params, next) => {
      const result = await next(params);
      if (
        afterDishRead &&
        params.model === 'Dish' &&
        ['findFirst', 'findUnique'].includes(params.action)
      ) {
        const update = afterDishRead;
        afterDishRead = null;
        await update();
      }
      return result;
    });
    const cafe = await db.cafe.create({
      data: { name: 'Menu entry QA ' + randomUUID() },
    });
    try {
      await runWithTenant({ cafeId: cafe.id }, async () => {
        const events = { emitBroadcast() {} },
          audit = { async log() {} };
        const service = new MenuEntryService(
          db,
          new RecipesService(db),
          new MenuModifiersService(db),
          events,
          audit,
        );
        const actor = {
          id: randomUUID(),
          role: 'OWNER',
          name: 'QA',
          cafeId: cafe.id,
        };
        const category = await db.category.create({
          data: { name: 'Напитки', prepStation: 'none' },
        });
        const product = {
          catalogKind: 'goods',
          requestKey: randomUUID(),
          dish: {
            name: 'Бутылка воды',
            categoryId: category.id,
            price: 50,
            unit: 'шт',
            prepStation: 'none',
            variants: [],
          },
        };
        let goods;
        await t.test(
          'concurrent retry creates exactly one product and one linked stock item',
          async () => {
            const [first, second] = await Promise.all([
              service.save(null, product, actor),
              service.save(null, product, actor),
            ]);
            goods = first;
            assert.equal(first.dish.id, second.dish.id);
            assert.equal(first.dish.catalogKind, 'goods');
            assert.ok(first.dish.stockIngredientId);
            assert.equal(await db.dish.count(), 1);
            assert.equal(await db.ingredient.count(), 1);
            assert.equal(
              Number(
                (
                  await db.ingredient.findUniqueOrThrow({
                    where: { id: first.dish.stockIngredientId },
                  })
                ).stock,
              ),
              0,
            );
            await assert.rejects(
              service.save(null, { ...product, dish: { ...product.dish, price: 75 } }, actor),
              /другим содержимым/,
            );
          },
        );
        await t.test(
          'editing an existing product preserves dish and stock identities',
          async () => {
            const result = await service.save(
              goods.dish.id,
              {
                ...product,
                expectedVersion: goods.recipe.version,
                dish: { ...product.dish, name: 'Вода 0,5 л', price: 60 },
              },
              actor,
            );
            assert.equal(result.dish.id, goods.dish.id);
            assert.equal(result.dish.stockIngredientId, goods.dish.stockIngredientId);
            assert.equal(result.recipe.version, goods.recipe.version + 1);
            assert.equal(await db.ingredient.count(), 1);
            await assert.rejects(
              service.save(
                goods.dish.id,
                { ...product, expectedVersion: goods.recipe.version },
                actor,
              ),
              /уже изменена/,
            );
          },
        );
        const milk = await db.ingredient.create({
          data: {
            name: 'Молоко',
            unitType: 'volume',
            displayUnit: 'l',
            stock: 10000,
            avgCost: 0.1,
            valuationKnown: true,
          },
        });
        const recipeDto = {
          catalogKind: 'recipe',
          requestKey: randomUUID(),
          dish: {
            name: 'Капучино',
            categoryId: category.id,
            price: 150,
            prepStation: 'none',
            variants: [],
          },
          recipe: {
            metadata: { outputQuantity: 250, outputUnit: 'мл' },
            items: [
              {
                ingredientId: milk.id,
                amount: 0.2,
                unit: 'l',
                netAmount: 0.19,
              },
            ],
          },
          modifiers: {
            allowIngredientExclusions: true,
            groups: [
              {
                name: 'Молоко',
                minSelections: 0,
                maxSelections: 1,
                options: [
                  {
                    name: 'Добавить молоко',
                    price: 10,
                    ingredientId: milk.id,
                    amount: 0.05,
                    unit: 'l',
                  },
                ],
              },
            ],
          },
        };
        let recipe;
        await t.test(
          'recipe metadata, composition and modifiers are created by one save',
          async () => {
            recipe = await service.save(null, recipeDto, actor);
            assert.equal(recipe.dish.catalogKind, 'recipe');
            assert.equal(recipe.dish.stockIngredientId, null);
            assert.equal(recipe.recipe.items.length, 1);
            assert.equal(recipe.recipe.items[0].amount, 0.2);
            assert.equal(recipe.recipe.metadata.outputQuantity, 250);
            assert.equal(recipe.modifiers.groups[0].options[0].name, 'Добавить молоко');
          },
        );
        await t.test('menu editor accepts batch input and reopens canonical recipe rows', async () => {
          const pipe = new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true });
          const batch = await pipe.transform({
            ...recipeDto,
            requestKey: randomUUID(),
            dish: { ...recipeDto.dish, name: 'Капучино из партии' },
            recipe: {
              inputPortions: 10,
              metadata: { recipePortions: 10 },
              items: [{ ingredientId: milk.id, amount: 2, unit: 'l', netAmount: 1.9, measuredNetWeightGrams: 2100 }],
            },
          }, { type: 'body', metatype: MenuEntryDto });
          const created = await service.save(null, batch, actor);
          assert.deepEqual([created.recipe.metadata.recipePortions, created.recipe.foodCost, created.recipe.output],
            [10, 20, { amount: 210, unit: 'g' }]);
          const reopened = await service.get(created.dish.id);
          const [milkRow] = reopened.recipe.items;
          assert.deepEqual([milkRow.amount, milkRow.netAmount, milkRow.netWeightGrams, milkRow.measuredNetWeightGrams],
            [0.2, 0.19, 210, 210]);
        });
        await t.test(
          'invalid modifier rolls back changed name, composition and revision',
          async () => {
            const previousRow = await db.recipeItem.findFirst({
              where: { dishId: recipe.dish.id },
            });
            await assert.rejects(
              service.save(
                recipe.dish.id,
                {
                  ...recipeDto,
                  expectedVersion: recipe.recipe.version,
                  dish: { ...recipeDto.dish, name: 'Не должно сохраниться' },
                  recipe: {
                    items: [{ ingredientId: milk.id, amount: 1, unit: 'l' }],
                  },
                  modifiers: {
                    allowIngredientExclusions: false,
                    groups: [{ name: 'Ошибка', minSelections: 1, options: [] }],
                  },
                },
                actor,
              ),
              /Недостаточно/,
            );
            const after = await service.get(recipe.dish.id);
            assert.equal(after.dish.name, 'Капучино');
            assert.equal(after.recipe.version, recipe.recipe.version);
            assert.equal(after.recipe.items[0].amount, 0.2);
            assert.equal(after.recipe.items[0].id, previousRow.id);
            assert.equal(
              await db.recipeRevision.count({
                where: { dishId: recipe.dish.id },
              }),
              0,
            );
          },
        );
        await t.test(
          'editing recipe preserves row and modifier IDs, rejects stale save',
          async () => {
            const modifiers = recipe.modifiers;
            const result = await service.save(
              recipe.dish.id,
              {
                ...recipeDto,
                expectedVersion: recipe.recipe.version,
                modifiers,
                recipe: {
                  ...recipeDto.recipe,
                  items: [{ ingredientId: milk.id, amount: 0.25, unit: 'l' }],
                },
              },
              actor,
            );
            assert.equal(result.recipe.items[0].id, recipe.recipe.items[0].id);
            assert.equal(result.modifiers.groups[0].id, modifiers.groups[0].id);
            assert.equal(
              result.modifiers.groups[0].options[0].id,
              modifiers.groups[0].options[0].id,
            );
            assert.equal(result.recipe.items[0].amount, 0.25);
            const [previous] = await new RecipesService(db).compositionRevisions(recipe.dish.id);
            assert.equal(previous.replacedBy, actor.name);
            assert.equal(
              await db.recipeRevision.count({
                where: { dishId: recipe.dish.id },
              }),
              1,
            );
            await assert.rejects(
              service.save(
                recipe.dish.id,
                { ...recipeDto, expectedVersion: recipe.recipe.version },
                actor,
              ),
              /уже изменена/,
            );
          },
        );
        await t.test(
          'menu-only employee can create goods but cannot alter recipe composition',
          async () => {
            const controller = new CatalogController({}, service);
            const employee = {
              ...actor,
              role: 'ADMIN',
              permissions: {
                sections: { menu: true },
                actions: { editMenu: true, warehouseRecipes: false },
              },
            };
            assert.throws(() => controller.createMenuEntry(recipeDto, employee), /Нет права/);
            const allowed = await controller.createMenuEntry(
              {
                ...product,
                requestKey: randomUUID(),
                dish: { ...product.dish, name: 'Сок' },
              },
              employee,
            );
            assert.equal(allowed.dish.catalogKind, 'goods');
            const redacted = redactWarehouseCosts(allowed);
            assert.equal(Number(redacted.dish.price), 50);
            assert.equal(redacted.recipe.foodCost, null);
            const guard = new PermissionsGuard(new Reflector());
            const context = {
              getHandler: () => controller.createMenuEntry,
              getClass: () => CatalogController,
              switchToHttp: () => ({ getRequest: () => ({ user: employee }) }),
            };
            assert.equal(guard.canActivate(context), true);
            employee.permissions.actions.editMenu = false;
            assert.throws(() => guard.canActivate(context), /нет доступа/);
          },
        );
        await t.test(
          'weighted goods preserve physical quantity when price base changes',
          async () => {
            const dto = {
              ...product,
              requestKey: randomUUID(),
              dish: {
                ...product.dish,
                name: 'Орехи',
                isWeighted: true,
                weightedMeasure: 'weight',
                weightedPriceBase: 100,
              },
            };
            const initial = await service.save(null, dto, actor);
            assert.equal(Number(initial.dish.stockAmount), 100);
            assert.equal(
              Number(initial.dish.stockAmount) * (500 / initial.dish.weightedPriceBase),
              500,
            );
            const updated = await service.save(
              initial.dish.id,
              {
                ...dto,
                expectedVersion: initial.recipe.version,
                dish: { ...dto.dish, weightedPriceBase: 1000 },
              },
              actor,
            );
            assert.equal(updated.dish.stockIngredientId, initial.dish.stockIngredientId);
            assert.equal(Number(updated.dish.stockAmount), 1000);
            assert.equal(
              Number(updated.dish.stockAmount) * (500 / updated.dish.weightedPriceBase),
              500,
            );
            await assert.rejects(
              service.save(
                updated.dish.id,
                {
                  ...dto,
                  expectedVersion: updated.recipe.version,
                  dish: { ...dto.dish, weightedMeasure: 'volume' },
                },
                actor,
              ),
              /массу на объём/,
            );
            await assert.rejects(
              service.save(
                updated.dish.id,
                {
                  ...dto,
                  expectedVersion: updated.recipe.version,
                  dish: { ...dto.dish, isWeighted: false },
                },
                actor,
              ),
              /весовой режим/,
            );
          },
        );
        await t.test(
          'new recipe variants accept their individual ingredient quantities in the first save',
          async () => {
            const result = await service.save(
              null,
              {
                ...recipeDto,
                requestKey: randomUUID(),
                dish: {
                  ...recipeDto.dish,
                  name: 'Капучино с разными нормами',
                  variants: [
                    { clientKey: 'small', name: '250 мл', price: 150 },
                    { clientKey: 'large', name: '400 мл', price: 200 },
                  ],
                },
                recipe: {
                  items: [
                    {
                      ingredientId: milk.id,
                      amount: 0.2,
                      unit: 'l',
                      variantAmounts: { small: 0.2, large: 0.35 },
                    },
                  ],
                },
              },
              actor,
            );
            const large = result.dish.variants.find((variant) => variant.name === '400 мл');
            assert.equal(result.recipe.items[0].variantAmounts[large.id], 0.35);
            assert.equal(result.recipe.items[0].variantAmounts.large, undefined);
          },
        );
        await t.test(
          'removing a sole goods variant preserves its stock; ambiguous stocked merges are rejected',
          async () => {
            const singleDto = {
              ...product,
              requestKey: randomUUID(),
              dish: {
                ...product.dish,
                name: 'Сок с вариантом',
                variants: [{ name: '0,5 л', price: 80, unit: 'l' }],
              },
            };
            const single = await service.save(null, singleDto, actor);
            const original = single.dish.variants[0];
            const binding = original.stockIngredientId;
            await db.ingredient.update({ where: { id: binding }, data: { stock: 12 } });
            const edit = { id: original.id, name: '0,5 л', price: 85 };
            await assert.rejects(
              service.save(single.dish.id, {
                ...singleDto,
                expectedVersion: single.recipe.version,
                dish: { ...singleDto.dish, variants: [{ ...edit, unit: 'kg' }] },
              }, actor),
              /Единица товара с настроенным складским учётом не меняется/,
            );
            const unchangedUnit = await service.save(single.dish.id, {
              ...singleDto,
              expectedVersion: single.recipe.version,
              dish: { ...singleDto.dish, variants: [edit] },
            }, actor);
            assert.equal(unchangedUnit.dish.variants[0].unit, 'л');
            assert.equal(Number(unchangedUnit.dish.variants[0].stockAmount), 1000);
            const result = await service.save(
              single.dish.id,
              {
                ...singleDto,
                expectedVersion: unchangedUnit.recipe.version,
                dish: { ...singleDto.dish, variants: [] },
              },
              actor,
            );
            assert.equal(result.dish.stockIngredientId, binding);
            assert.equal(result.dish.unit, 'л');
            assert.equal(Number(result.dish.stockAmount), 1000);
            assert.equal(
              Number((await db.ingredient.findUniqueOrThrow({ where: { id: binding } })).stock),
              12,
            );
            await assert.rejects(
              service.save(result.dish.id, {
                ...singleDto,
                expectedVersion: result.recipe.version,
                dish: { ...singleDto.dish, unit: 'л', variants: [{ name: 'Первый', price: 85, unit: 'kg' }] },
              }, actor),
              /Единица товара с настроенным складским учётом не меняется/,
            );
            const multiDto = {
              ...singleDto,
              requestKey: randomUUID(),
              dish: {
                ...singleDto.dish,
                name: 'Лимонад',
                variants: [
                  { name: '0,5 л', price: 80 },
                  { name: '1 л', price: 120 },
                ],
              },
            };
            const multi = await service.save(null, multiDto, actor);
            await db.ingredient.update({
              where: { id: multi.dish.variants[0].stockIngredientId },
              data: { stock: 5 },
            });
            await assert.rejects(
              service.save(
                multi.dish.id,
                {
                  ...multiDto,
                  expectedVersion: multi.recipe.version,
                  dish: { ...multiDto.dish, variants: [] },
                },
                actor,
              ),
              /есть остаток/,
            );
            assert.equal((await service.get(multi.dish.id)).dish.variants.length, 2);
          },
        );
        await t.test(
          'aggregate editor detail stays in one snapshot across a concurrent save',
          async () => {
            const baseline = await service.get(recipe.dish.id);
            afterDishRead = () =>
              service.save(
                recipe.dish.id,
                {
                  ...recipeDto,
                  expectedVersion: baseline.recipe.version,
                  dish: { ...recipeDto.dish, name: 'После параллельной правки', price: 999 },
                  recipe: {
                    ...recipeDto.recipe,
                    metadata: { outputQuantity: 999, outputUnit: 'мл' },
                  },
                  modifiers: baseline.modifiers,
                },
                actor,
              );
            const snapshot = await service.get(recipe.dish.id);
            assert.equal(afterDishRead, null, 'concurrent write occurred between detail reads');
            assert.equal(snapshot.dish.name, baseline.dish.name);
            assert.equal(snapshot.recipe.version, baseline.recipe.version);
            assert.equal(
              snapshot.recipe.metadata.outputQuantity,
              baseline.recipe.metadata.outputQuantity,
            );
            assert.equal(
              (await service.get(recipe.dish.id)).dish.name,
              'После параллельной правки',
            );
          },
        );
        await t.test(
          'existing modifiers round-trip and archived ingredients do not block group edits or deactivation',
          async () => {
            const baseline = await service.get(recipe.dish.id);
            const pipe = new ValidationPipe({
              transform: true,
              whitelist: true,
              forbidNonWhitelisted: true,
            });
            const request = {
              ...recipeDto,
              expectedVersion: baseline.recipe.version,
              modifiers: {
                allowIngredientExclusions: baseline.modifiers.allowIngredientExclusions,
                groups: baseline.modifiers.groups,
              },
            };
            const validated = await pipe.transform(request, {
              type: 'body',
              metatype: MenuEntryDto,
            });
            const updated = await service.save(recipe.dish.id, validated, actor);
            assert.equal(
              updated.modifiers.groups[0].options[0].id,
              baseline.modifiers.groups[0].options[0].id,
            );
            const archived = await new IngredientsService(db).remove(milk.id);
            assert.equal(archived.deactivated, true);
            const { modifiers: _unchanged, ...withoutModifiers } = request;
            const result = await service.save(
              recipe.dish.id,
              {
                ...withoutModifiers,
                expectedVersion: updated.recipe.version,
                dish: { ...request.dish, price: 175 },
              },
              actor,
            );
            assert.equal(Number(result.dish.price), 175);
            assert.equal(
              result.modifiers.groups[0].options[0].id,
              baseline.modifiers.groups[0].options[0].id,
            );
            const archivedGroup = result.modifiers.groups[0];
            const edited = await service.save(
              recipe.dish.id,
              {
                ...withoutModifiers,
                expectedVersion: result.recipe.version,
                modifiers: {
                  allowIngredientExclusions: result.modifiers.allowIngredientExclusions,
                  groups: [{
                    ...archivedGroup,
                    name: 'Молоко и сливки',
                    options: [
                      { ...archivedGroup.options[0], isActive: false },
                      { name: 'Сливки', price: 15 },
                    ],
                  }],
                },
              },
              actor,
            );
            assert.equal(edited.modifiers.groups[0].name, 'Молоко и сливки');
            assert.equal(edited.modifiers.groups[0].options[0].id, archivedGroup.options[0].id);
            assert.equal(edited.modifiers.groups[0].options[0].isActive, false);
            assert.equal(edited.modifiers.groups[0].options[0].ingredientId, milk.id);
            assert.equal(edited.modifiers.groups[0].options[1].name, 'Сливки');
            const currentGroup = edited.modifiers.groups[0];
            for (const selections of [
              [{ ...currentGroup.options[0], isActive: true }, currentGroup.options[1]],
              [...currentGroup.options, { name: 'Новая добавка', price: 10, ingredientId: milk.id, amount: 0.05, unit: 'l' }],
            ]) {
              await assert.rejects(service.save(recipe.dish.id, {
                ...withoutModifiers,
                expectedVersion: edited.recipe.version,
                modifiers: {
                  allowIngredientExclusions: true,
                  groups: [{ ...currentGroup, options: selections }],
                },
              }, actor), /Складская позиция добавки недоступна/);
            }
          },
        );
        await t.test('main screen accepts zero-price goods and recipes, and previews never create a category', async () => {
          const { MAIN_SCREEN, mainMenuCategoryId } = require('../src/admin/main-menu-category.ts');
          const root = mainMenuCategoryId();
          await new RecipesService(db).preview({ categoryId: MAIN_SCREEN, price: 0, items: [] });
          assert.equal(await db.category.count({ where: { id: root } }), 0);
          const saveOnMain = (name, catalogKind) => service.save(null, {
            catalogKind, requestKey: randomUUID(), dish: { ...product.dish, name, categoryId: MAIN_SCREEN, price: 0 },
            ...(catalogKind === 'recipe' ? { recipe: { items: [] } } : {}),
          }, actor);
          const [first, second] = await Promise.all([saveOnMain('Пробный товар', 'goods'), saveOnMain('Пробное блюдо', 'recipe')]);
          for (const { dish } of [first, second]) {
            assert.equal(dish.categoryId, root);
            assert.equal(Number(dish.price), 0);
            assert.equal(dish.prepStation, 'none');
          }
          assert.equal(await db.category.count({ where: { name: 'Главный экран' } }), 1);
        });
      });
    } finally {
      await db.$transaction(async (tx) => {
        await tx.dish.deleteMany({ where: { cafeId: cafe.id } });
        await tx.category.deleteMany({ where: { cafeId: cafe.id } });
        await tx.ingredient.deleteMany({ where: { cafeId: cafe.id } });
        await tx.cafe.delete({ where: { id: cafe.id } });
      });
      await db.$disconnect();
    }
  },
);

test('PostgreSQL: menu import previews, saves stock and recipe composition, retries and rolls back a failed batch', { skip: !url }, async () => {
  const db = new PrismaClient({ datasourceUrl: url });
  db.$use(tenantPrismaMiddleware);
  db.$use((params, next) => {
    if (params.model === 'Dish' && params.action === 'create' && params.args.data.name === 'Ошибка записи QA') {
      throw new Error('Ошибка записи QA');
    }
    return next(params);
  });
  const cafe = await db.cafe.create({ data: { name: 'Menu import QA ' + randomUUID() } });
  const actor = { id: randomUUID(), role: 'OWNER', name: 'QA', cafeId: cafe.id };
  const service = new MenuEntryService(db, new RecipesService(db), new MenuModifiersService(db), { emitBroadcast() {} }, { async log() {} });
  const file = (lines) => ({ originalname: 'menu.csv', buffer: Buffer.from(lines.join('\n')) });
  try {
    await runWithTenant({ cafeId: cafe.id }, async () => {
      const ingredient = await db.ingredient.create({ data: { name: 'Мука QA', unitType: 'mass', displayUnit: 'kg' } });
      const recipes = file(['Название;Цена;Компонент;Брутто;Ед. измерения', 'Лепёшка QA;70,5;Мука QA;0,09;кг']);
      const preview = await service.importCatalogue('recipe', recipes, false, true, actor);
      assert.equal(preview.count, 1);
      assert.deepEqual(preview.errors, []);
      assert.equal(await db.dish.count(), 0);
      await assert.rejects(service.importCatalogue('recipe', recipes, true, false, actor), /нет права изменять состав/);
      assert.deepEqual(await service.importCatalogue('recipe', recipes, true, true, actor), { count: 1 });
      const item = await db.recipeItem.findFirstOrThrow({ where: { ingredientId: ingredient.id } });
      assert.equal(Number(item.amount), 90);
      assert.deepEqual(await service.importCatalogue('recipe', recipes, true, true, actor), { count: 0 });

      const goods = file(['Название;Цена;Ед. измерения', 'Вода QA;40;шт']);
      const results = await Promise.all([
        service.importCatalogue('goods', goods, true, true, actor),
        service.importCatalogue('goods', goods, true, true, actor),
      ]);
      assert.deepEqual(results.map(({ count }) => count).sort(), [0, 1]);
      const product = await db.dish.findFirstOrThrow({ where: { name: 'Вода QA' } });
      const stock = await db.ingredient.findUniqueOrThrow({ where: { id: product.stockIngredientId } });
      assert.equal(stock.kind, 'goods');
      assert.equal(Number(stock.stock), 0);

      const failed = file(['Название;Цена', 'Не сохранится QA;25', 'Ошибка записи QA;30']);
      await assert.rejects(service.importCatalogue('goods', failed, true, true, actor), /Ошибка записи QA/);
      assert.equal(await db.dish.count(), 2);
      assert.equal(await db.ingredient.count(), 2);
    });
  } finally {
    await db.$transaction([
      db.dish.deleteMany({ where: { cafeId: cafe.id } }),
      db.category.deleteMany({ where: { cafeId: cafe.id } }),
      db.ingredient.deleteMany({ where: { cafeId: cafe.id } }),
      db.cafe.delete({ where: { id: cafe.id } }),
    ]);
    await db.$disconnect();
  }
});

test('PostgreSQL: food-cost basket updates menu list prices atomically with tenant and editor guards', { skip: !url }, async () => {
  const db = new PrismaClient({ datasourceUrl: url });
  db.$use(tenantPrismaMiddleware);
  const prefix = randomUUID();
  const [cafe, foreign] = await Promise.all([
    db.cafe.create({ data: { name: `Menu price QA ${prefix}` } }),
    db.cafe.create({ data: { name: `Other menu price QA ${prefix}` } }),
  ]);
  const events = [];
  const catalog = new CatalogService(db, { emitBroadcast: (...args) => events.push(args) }, {});
  const controller = new CatalogController(catalog, {});
  const change = (dish, price, variant) => ({
    dishId: dish.id, variantId: variant?.id ?? null, price,
    expectedPrice: Number(variant?.price ?? dish.price),
    expectedUnit: dish.isWeighted ? 'ml' : 'pcs',
    expectedPriceBase: dish.isWeighted ? dish.weightedPriceBase : 1,
  });
  try {
    const otherDish = await runWithTenant({ cafeId: foreign.id }, async () => {
      const category = await db.category.create({ data: { name: 'Другая категория' } });
      return db.dish.create({ data: { categoryId: category.id, name: 'Другое кафе', price: 200 } });
    });
    await runWithTenant({ cafeId: cafe.id }, async () => {
      const actor = await db.user.create({ data: { name: 'QA', role: 'ADMIN', phone: prefix, passwordHash: 'local-fixture' } });
      actor.permissions = getDefaultPermissionsByRole('ADMIN');
      actor.permissions.sections.menu = true;
      actor.permissions.actions.editMenu = true;
      const guard = new PermissionsGuard(new Reflector());
      const context = {
        getHandler: () => controller.applyMenuPrices,
        getClass: () => CatalogController,
        switchToHttp: () => ({ getRequest: () => ({ user: actor, method: 'POST' }) }),
      };
      assert.equal(guard.canActivate(context), true);
      actor.permissions.actions.editMenu = false;
      assert.throws(() => guard.canActivate(context), /нет доступа/);
      actor.permissions.actions.editMenu = true;
      actor.permissions.readOnlySections = ['menu'];
      assert.throws(() => guard.canActivate(context), /только просмотр/);
      actor.permissions.readOnlySections = [];

      const category = await db.category.create({ data: { name: 'Напитки' } });
      const coffee = await db.dish.create({
        data: { id: `${prefix}:a`, categoryId: category.id, name: 'Кофе', price: 150,
          variants: { create: [{ name: '250 мл', price: 150, sortOrder: 0 }, { name: '400 мл', price: 180, sortOrder: 1 }] } },
        include: { variants: { orderBy: { sortOrder: 'asc' } } },
      });
      const [small, large] = coffee.variants;
      const tea = await db.dish.create({
        data: { id: `${prefix}:b`, categoryId: category.id, name: 'Чай на розлив', price: 220,
          isWeighted: true, weightedPriceBase: 1000, weightedMeasure: 'volume' },
      });
      const request = { changes: [change(coffee, 189.50, small), change(tea, 249.75)] };
      const pipe = new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true });
      const body = { type: 'body', metatype: MenuPriceBatchDto };
      await assert.rejects(pipe.transform({ changes: [{ ...request.changes[0], price: 1.001 }] }, body), /Bad Request/);
      const validated = await pipe.transform(request, body);

      await assert.rejects(catalog.applyMenuPrices({ changes: [request.changes[0], change(otherDish, 250)] }, actor), /Позиция меню недоступна/);
      await assert.rejects(catalog.applyMenuPrices({ changes: [request.changes[0], request.changes[0]] }, actor), /указана дважды/);
      await assert.rejects(catalog.applyMenuPrices({ changes: [change(coffee, 160)] }, actor), /Изменились варианты/);
      await assert.rejects(catalog.applyMenuPrices({ changes: [request.changes[0], { ...request.changes[1], expectedUnit: 'g' }] }, actor), /Изменилась единица цены/);
      await assert.rejects(catalog.applyMenuPrices({ changes: [request.changes[0], { ...request.changes[1], expectedPrice: 219 }] }, actor), /уже изменилась/);
      assert.equal(Number((await db.dishVariant.findUniqueOrThrow({ where: { id: small.id } })).price), 150);
      assert.equal(await db.recipeRevision.count(), 0);
      assert.equal(await db.auditLog.count(), 0);
      assert.equal(events.length, 0);

      const results = await Promise.all([controller.applyMenuPrices(validated, actor), controller.applyMenuPrices(validated, actor)]);
      assert.deepEqual(results.map(({ changed }) => changed).sort(), [0, 2]);
      const current = await db.dish.findUniqueOrThrow({ where: { id: coffee.id }, include: {
        variants: { orderBy: { sortOrder: 'asc' } },
      } });
      assert.equal(Number(current.price), 180);
      assert.equal(current.recipeVersion, coffee.recipeVersion + 1);
      assert.deepEqual(current.variants.map(({ id, price }) => [id, Number(price)]), [[small.id, 189.5], [large.id, 180]]);
      const weighted = await db.dish.findUniqueOrThrow({ where: { id: tea.id } });
      assert.deepEqual([Number(weighted.price), weighted.weightedPriceBase, weighted.weightedMeasure], [249.75, 1000, 'volume']);
      assert.equal(await db.recipeRevision.count(), 2);
      const audits = await db.auditLog.findMany({ where: { actionType: 'MENU_ITEM_PRICE_CHANGED' } });
      assert.deepEqual(audits.map((row) => [row.metadata.variantId, row.oldValue.price, row.newValue.price]).sort(), [
        [small.id, 150, 189.5], [null, 220, 249.75],
      ].sort());
      assert.deepEqual(events, [['menu:updated', { cafeId: cafe.id, dishIds: [coffee.id, tea.id] }]]);

      const editor = new MenuEntryService(db, new RecipesService(db), new MenuModifiersService(db), {}, {});
      await assert.rejects(editor.save(coffee.id, { catalogKind: 'recipe', expectedVersion: coffee.recipeVersion,
        dish: { name: coffee.name, categoryId: category.id, price: 150 } }, actor), /Позиция уже изменена/);
    });
    assert.equal(Number((await db.dish.findUniqueOrThrow({ where: { id: otherDish.id } })).price), 200);
  } finally {
    const where = { cafeId: { in: [cafe.id, foreign.id] } };
    await db.auditLog.deleteMany({ where });
    await db.dish.deleteMany({ where });
    await db.category.deleteMany({ where });
    await db.user.deleteMany({ where });
    await db.cafe.deleteMany({ where: { id: where.cafeId } });
    await db.$disconnect();
  }
});
