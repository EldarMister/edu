import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { getCafeId } from '../tenant/tenant-context';
import { RecipeCalculator } from './recipe-calculation';

const stockTargetSelect = {
  id: true, name: true, catalogKind: true, prepStation: true, recipeVersion: true,
  stockIngredientId: true, stockAmount: true,
  category: { select: { prepStation: true } },
  recipeItems: { where: { variantId: null, amount: { gt: 0 } }, include: { ingredient: true } },
} satisfies Prisma.DishSelect;

type StockTarget = Prisma.DishGetPayload<{ select: typeof stockTargetSelect }>;

export type ModifierStockTarget = {
  dishId: string;
  name: string;
  prepStation: string;
  recipeVersion: number;
  roots: { ingredientId: string; amount: string; warehouseId: string | null; fromCommonWarehouse: boolean; exactStockQuantity: boolean }[];
};

function modifierTargetsWhere(): Prisma.DishWhereInput {
  return {
    cafeId: getCafeId() ?? null, archivedAt: null, isActive: true,
    isSet: false, isWeighted: false, allowIngredientExclusions: false,
    variants: { none: {} }, modifierGroups: { none: {} },
    OR: [
      { stockAmount: { gt: 0 }, stockIngredient: { isActive: true } },
      { stockIngredientId: null, recipeItems: { some: { variantId: null, amount: { gt: 0 } } } },
    ],
  };
}

function targetStation(dish: StockTarget) {
  return dish.prepStation ?? dish.category.prepStation;
}

export async function readModifierStockTarget(tx: Prisma.TransactionClient, targetDishId: string, hostDishIds: readonly string[]): Promise<ModifierStockTarget> {
  if (hostDishIds.includes(targetDishId)) {
    throw new BadRequestException('Техкарта не может входить в собственный набор модификаторов');
  }
  const dish = await tx.dish.findFirst({ where: { ...modifierTargetsWhere(), id: targetDishId }, select: stockTargetSelect });
  if (!dish) throw new BadRequestException('Выберите товар или техкарту без вариантов и наборов модификаторов');
  const roots = dish.stockIngredientId
    ? [{ ingredientId: dish.stockIngredientId, amount: dish.stockAmount.toString(), warehouseId: null, fromCommonWarehouse: false, exactStockQuantity: true }]
    : dish.recipeItems.map(({ ingredientId, amount, warehouseId, fromCommonWarehouse }) => ({
      ingredientId, amount: amount.toString(), warehouseId, fromCommonWarehouse, exactStockQuantity: false,
    }));
  return { dishId: dish.id, name: dish.name, prepStation: targetStation(dish), recipeVersion: dish.recipeVersion, roots };
}

export async function availableModifierStockTargets(tx: Prisma.TransactionClient, ids: readonly string[]) {
  if (!ids.length) return new Set<string>();
  const dishes = await tx.dish.findMany({ where: { ...modifierTargetsWhere(), id: { in: [...new Set(ids)] } }, select: { id: true } });
  return new Set(dishes.map(({ id }) => id));
}

export async function listModifierStockTargets(tx: Prisma.TransactionClient, costIds: readonly string[] = []) {
  const where = modifierTargetsWhere();
  const [dishes, pricedDishes, calculator] = await Promise.all([
    tx.dish.findMany({ where, orderBy: [{ name: 'asc' }, { id: 'asc' }], select: { id: true, name: true, catalogKind: true } }),
    costIds.length ? tx.dish.findMany({ where: { ...where, id: { in: [...costIds] } }, select: stockTargetSelect }) : [],
    costIds.length ? RecipeCalculator.create(tx) : null,
  ]);
  const prices = new Map<string, number | null>();
  if (calculator) {
    for (const dish of pricedDishes) {
      const station = targetStation(dish);
      const { value } = dish.stockIngredientId
        ? await calculator.direct(dish.stockIngredientId, dish.stockAmount, station)
        : await calculator.composition(dish.recipeItems, station);
      prices.set(dish.id, value.missing.size ? null : Number(value.cost));
    }
  }
  return dishes.map(({ id, name, catalogKind }) => ({
    id, name, kind: catalogKind === 'goods' ? 'goods' as const : 'dish' as const, unit: 'pcs' as const,
    ...(prices.has(id) && { unitCost: prices.get(id) }),
  }));
}
