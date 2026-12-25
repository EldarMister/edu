require('ts-node/register/transpile-only');
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { runWithTenant, tenantPrismaMiddleware } = require('../src/tenant/tenant-context.ts');
const { MenuModifiersService, resolveMenuSelections } = require('../src/warehouse/menu-modifiers.ts');
const { IngredientsService } = require('../src/warehouse/ingredients.service.ts');

const url = process.env.ORDER_FEATURE_TEST_DATABASE_URL;
if (url && (!['localhost', '127.0.0.1'].includes(new URL(url).hostname) || !new URL(url).pathname.includes('test'))) {
  throw new Error('Dedicated local test database required');
}

test('Shared modifier groups preserve options, card revisions, check snapshots and tenant isolation', { skip: !url }, async () => {
  const db = new PrismaClient({ datasourceUrl: url });
  db.$use(tenantPrismaMiddleware);
  const cafe = await db.cafe.create({ data: { name: randomUUID() } });
  const foreign = await db.cafe.create({ data: { name: randomUUID() } });
  const editor = { id: randomUUID(), name: 'Проверка общих наборов' };
  const service = new MenuModifiersService(db);
  const save = (dish, groups) => service.save(dish.id, { allowIngredientExclusions: false, groups }, editor);
  try {
    const foreignDish = await runWithTenant({ cafeId: foreign.id }, async () => {
      const category = await db.category.create({ data: { name: 'Второе кафе' } });
      return db.dish.create({ data: { name: 'Чужая техкарта', categoryId: category.id, price: 100 } });
    });
    await runWithTenant({ cafeId: cafe.id }, async () => {
      const category = await db.category.create({ data: { name: 'Кофе' } });
      const espresso = await db.dish.create({ data: { name: 'Эспрессо', categoryId: category.id, price: 100 } });
      const latte = await db.dish.create({ data: { name: 'Латте', categoryId: category.id, price: 150 } });
      const cream = await db.ingredient.create({ data: { name: 'Сливки', unitType: 'volume', displayUnit: 'ml' } });
      const { groups: [shared] } = await save(espresso, [{
        name: 'Добавки к кофе', selectionMode: 'multiple', minSelections: 1, maxSelections: 1,
        options: [{ name: 'Сливки', price: 20, ingredientId: cream.id, amount: 25, unit: 'ml' },
          { name: 'Сироп', price: 30, isActive: false }],
      }]);
      const { id, version, options: [{ id: choiceId }] } = shared;
      assert.equal(shared.selectionMode, 'multiple');
      assert.equal(version, 1);
      const selected = [{ optionId: choiceId, quantity: 1 }];
      const original = await resolveMenuSelections(db, espresso.id, selected);
      await assert.rejects(save(latte, [shared]), /привяжите/);
      await assert.rejects(save(latte, [{ id, version: version + 1, attach: true }]), { status: 409 });
      assert.deepEqual((await service.get(latte.id)).groups, []);

      const { groups: [local, attached] } = await save(latte, [{
        name: 'Температура', minSelections: 1, maxSelections: 1, options: [{ name: 'Тёплый', price: 0 }],
      }, { id, version, attach: true }]);
      assert.equal(local.selectionMode, 'single');
      assert.equal(attached.version, version);
      assert.deepEqual(attached.options.map(({ id }) => id), shared.options.map(({ id }) => id));
      assert.deepEqual(attached.usedBy.map(({ id }) => id).sort(), [espresso.id, latte.id].sort());
      assert.equal((await service.groups()).filter((group) => group.id === id).length, 1);
      assert.deepEqual((await new IngredientsService(db).findOne(cream.id)).usage.map(({ targetId }) => targetId).sort(),
        [espresso.id, latte.id].sort());

      await runWithTenant({ cafeId: foreign.id }, async () => {
        assert.deepEqual(await service.groups(), []);
        await assert.rejects(save(foreignDish, [{ id, version, attach: true }]), /недоступен/);
        assert.deepEqual((await service.get(foreignDish.id)).groups, []);
      });

      const before = await db.dish.findUniqueOrThrow({ where: { id: latte.id } });
      const edited = { ...shared, options: [{ ...shared.options[0], price: 35 }, shared.options[1]] };
      const { groups: [updated] } = await save(espresso, [edited]);
      assert.equal(updated.version, version + 1);
      assert.equal(updated.options[0].id, choiceId);
      assert.deepEqual((await service.get(latte.id)).groups.map(({ id, sortOrder }) => [id, sortOrder]), [[local.id, 0], [id, 1]]);
      const after = await db.dish.findUniqueOrThrow({ where: { id: latte.id } });
      assert.equal(after.recipeVersion, before.recipeVersion + 1);
      const revision = await db.recipeRevision.findUniqueOrThrow({ where: { dishId_version: { dishId: latte.id, version: before.recipeVersion } } });
      assert.equal(revision.snapshot.modifierGroups[1].options[0].price, '20');
      assert.equal(revision.snapshot.replacedBy.name, editor.name);

      const latteSelection = [{ optionId: local.options[0].id, quantity: 1 }, ...selected];
      assert.equal(Number((await resolveMenuSelections(db, latte.id, latteSelection)).price), 35);
      assert.equal(Number((await resolveMenuSelections(db, espresso.id, selected, [], {
        dishVariantId: null, modifierSelections: original.options, excludedIngredientIds: null, excludedIngredientNames: null,
      })).price), 20);
      await assert.rejects(save(latte, [local, { ...attached, name: 'Устаревшая правка' }]), { status: 409 });
      assert.equal((await service.get(latte.id)).groups[1].name, shared.name);

      const noChange = (await service.get(latte.id)).groups;
      const beforeNoChange = await db.dish.findUniqueOrThrow({ where: { id: espresso.id } });
      await save(latte, noChange);
      assert.equal((await db.dish.findUniqueOrThrow({ where: { id: espresso.id } })).recipeVersion, beforeNoChange.recipeVersion);
      assert.equal((await service.get(latte.id)).groups[1].version, updated.version);

      const [choice, syrup] = (await service.get(espresso.id)).groups[0].options;
      const setVersion = async () => (await service.get(espresso.id)).groups[0].version;
      const mark = async (first, second) => save(espresso, [{ ...updated, version: await setVersion(), options: [{ ...choice, ...first }, { ...syrup, ...second }] }]);
      await assert.rejects(mark({ isDefault: true }, { isActive: true, isDefault: true }), /«Выбран сразу» больше/);
      await mark({ isDefault: true }, {});
      assert.deepEqual((await service.get(latte.id, true)).groups[1].options.map(({ id, isDefault }) => [id, isDefault]), [[choiceId, true]]);
      // An older client that does not know the mark keeps it.
      const { isDefault: _mark, ...older } = choice;
      await save(espresso, [{ ...updated, version: await setVersion(), options: [{ ...older, price: 36 }, syrup] }]);
      assert.equal((await service.get(espresso.id)).groups[0].options[0].isDefault, true);
      await mark({ isDefault: false }, {});

      await save(espresso, []);
      assert.deepEqual((await service.get(espresso.id)).groups, []);
      assert.deepEqual((await service.get(latte.id)).groups[1].usedBy, [{ id: latte.id, name: latte.name }]);
      assert.equal(Number((await resolveMenuSelections(db, latte.id, latteSelection)).price), 35);
      await assert.rejects(resolveMenuSelections(db, espresso.id, selected), /доступную добавку/);
      await save(latte, [local]);
      assert.equal(await db.menuModifierGroup.count({ where: { id } }), 0);
      assert.equal(await db.menuModifierOption.count({ where: { id: choiceId } }), 0);
      assert.equal((await db.recipeRevision.findUniqueOrThrow({ where: { id: revision.id } })).snapshot.modifierGroups[1].options[0].id, choiceId);
    });
  } finally {
    const where = { cafeId: { in: [cafe.id, foreign.id] } };
    await db.menuModifierGroup.deleteMany({ where });
    await db.dish.deleteMany({ where });
    await db.ingredient.deleteMany({ where });
    await db.category.deleteMany({ where });
    await db.cafe.deleteMany({ where: { id: { in: [cafe.id, foreign.id] } } });
    await db.$disconnect();
  }
});
