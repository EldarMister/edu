import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { getCafeId } from '../tenant/tenant-context';
import { lockIngredients } from './stock-lock';
import { inputVatWarehouseTotals, loadInputVatLedger } from './input-vat-ledger';
import { warehouseBalances } from './warehouse-location';

const ingredientScope = { isPrepared: false, kind: { in: ['raw', 'consumable', 'packaging'] } } satisfies Prisma.IngredientWhereInput;

export async function lockIngredientCategories(db: Prisma.TransactionClient) {
  const cafeId = getCafeId();
  if (cafeId) await db.$queryRaw`SELECT 1 FROM (
    SELECT pg_advisory_xact_lock(hashtext(${`ingredient-categories:${cafeId}`}))
  ) AS category_lock`;
}

function categoryScope() {
  const cafeId = getCafeId();
  if (!cafeId) throw new BadRequestException('Кафе не выбрано');
  return { cafeId, ...ingredientScope };
}

export async function listIngredientCategories(db: Prisma.TransactionClient) {
  const scope = categoryScope();
  const categories = await db.ingredientCategory.findMany({ where: { cafeId: scope.cafeId }, orderBy: { number: 'asc' },
    select: { id: true, name: true, number: true, _count: { select: { ingredients: { where: { ...scope, isActive: true } } } } },
  });
  return categories.map(({ _count, ...row }) => ({ ...row, count: _count.ingredients }));
}

export async function listIngredientCategoriesWithStock(db: Prisma.TransactionClient) {
  const scope = categoryScope();
  const [categories, ingredients] = await Promise.all([
    listIngredientCategories(db),
    db.ingredient.findMany({
      where: { ...scope, isActive: true, categoryId: { not: null } },
      select: { id: true, categoryId: true, unitType: true, stock: true, avgCost: true, valuationKnown: true },
    }),
  ]);
  const tax = await loadInputVatLedger(db, scope.cafeId, ingredients.map(({ id }) => id));
  const taxByIngredient = inputVatWarehouseTotals(tax.lanes, []);
  const balances = await warehouseBalances(db, null, ingredients);
  const totals = new Map(categories.map(({ id }) => [id, {
    stock: { mass: new Prisma.Decimal(0), volume: new Prisma.Decimal(0), count: new Prisma.Decimal(0) },
    value: new Prisma.Decimal(0),
    complete: true, gross: new Prisma.Decimal(0), grossKnown: true,
  }]));
  for (const { id, categoryId, unitType } of ingredients) {
    const total = categoryId == null ? undefined : totals.get(categoryId);
    if (!total) continue;
    const balance = balances.get(id)!;
    total.stock[unitType] = total.stock[unitType].add(balance.stock);
    total.value = total.value.add(balance.knownStockValue);
    total.complete &&= balance.stockValueKnown;
    const valuation = taxByIngredient.get(id);
    if (valuation) {
      total.grossKnown &&= valuation.known;
      total.gross = total.gross.add(valuation.gross);
    }
  }
  return categories.map((category) => {
    const total = totals.get(category.id)!;
    return {
      ...category,
      stockByUnit: { kg: total.stock.mass.div(1000).toNumber(), l: total.stock.volume.div(1000).toNumber(), pcs: total.stock.count.toNumber() },
      stockValue: total.complete ? total.value.toNumber() : null,
      stockValueWithVat: total.grossKnown ? total.gross.toDecimalPlaces(2).toNumber() : null,
      knownStockValueWithVat: total.gross.toDecimalPlaces(2).toNumber(),
    };
  });
}

export type IngredientCategoryKey = { id: string } | { name: string };
const categoryFields = { id: true, name: true, number: true } as const;

export async function findIngredientCategory(db: Prisma.TransactionClient, key: IngredientCategoryKey) {
  const found = await db.ingredientCategory.findMany({
    where: { cafeId: categoryScope().cafeId, ...key }, select: categoryFields, take: 2,
  });
  if (found.length > 1) throw new ConflictException('Найдено несколько категорий с этим названием. Выберите категорию по номеру.');
  return found[0];
}

export async function requireIngredientCategory(db: Prisma.TransactionClient, key: IngredientCategoryKey) {
  const category = await findIngredientCategory(db, key);
  if (!category) throw new NotFoundException('Категория не найдена');
  return category;
}

/** Legacy clients can submit a fresh name together with the ingredient. The caller holds the category lock. */
export async function ingredientCategoryAssignment(db: Prisma.TransactionClient, kind: string,
  input: { category?: string | null; categoryId?: string | null }) {
  const name = input.category?.trim() || null;
  if (kind !== 'raw' && kind !== 'consumable' && kind !== 'packaging') {
    if (input.categoryId) throw new BadRequestException('Категория ингредиента доступна только для сырья и расходных материалов');
    return { category: name, categoryId: null };
  }
  if (input.categoryId != null) {
    const row = await requireIngredientCategory(db, { id: input.categoryId });
    return { category: row.name, categoryId: row.id };
  }
  if (input.categoryId === null || !name) return { category: null, categoryId: null };
  const row = await findIngredientCategory(db, { name })
    ?? await db.ingredientCategory.create({ data: { cafeId: categoryScope().cafeId, name }, select: categoryFields });
  return { category: row.name, categoryId: row.id };
}

export async function saveIngredientCategory(db: Prisma.TransactionClient, input: string, from?: IngredientCategoryKey) {
  const name = input.trim();
  if (!name) throw new BadRequestException('Укажите название категории');
  const scope = categoryScope();
  await lockIngredientCategories(db);
  if (!from) {
    const row = await db.ingredientCategory.create({ data: { cafeId: scope.cafeId, name }, select: categoryFields });
    return { ...row, count: 0 };
  }
  const current = await requireIngredientCategory(db, from);
  if (name !== current.name) {
    await db.ingredientCategory.update({ where: { id: current.id, cafeId: scope.cafeId }, data: { name } });
    await updateIngredientCategory(db, { ...scope, categoryId: current.id }, { category: name });
  }
  const count = await db.ingredient.count({ where: { ...scope, categoryId: current.id, isActive: true } });
  return { ...current, name, count };
}

export function activeIngredientCategoryMembers(db: Prisma.TransactionClient, categoryId: string) {
  return db.ingredient.findMany({
    where: { ...categoryScope(), categoryId, isActive: true },
    select: { id: true },
  });
}

export async function removeIngredientCategory(db: Prisma.TransactionClient, id: string) {
  const scope = categoryScope();
  await updateIngredientCategory(db, { ...scope, categoryId: id }, { category: null, categoryId: null });
  await db.ingredientCategory.delete({ where: { cafeId: scope.cafeId, id } });
  return { ok: true };
}

async function updateIngredientCategory(db: Prisma.TransactionClient, where: Prisma.IngredientWhereInput,
  data: { category: string | null; categoryId?: null }) {
  const ingredients = await db.ingredient.findMany({ where, select: { id: true } });
  await lockIngredients(db, ingredients.map(({ id }) => id));
  await db.ingredient.updateMany({ where, data });
}
