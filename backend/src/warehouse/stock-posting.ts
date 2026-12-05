import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma, type StockMovement } from '@prisma/client';
import { getCafeId } from '../tenant/tenant-context';
import { getWarehouseBalance, setWarehouseBalance, WarehouseLocation } from './warehouse-location';

type MovementData = Omit<Prisma.StockMovementUncheckedCreateInput,
  'id' | 'ingredientId' | 'cafeId' | 'warehouseId' | 'warehouseKey' | 'beforeStock' | 'afterStock' | 'change' | 'costAtMoment' | 'valuationAdjustment' | 'costKnown' | 'beforeValuationKnown' | 'valuationKnown' | 'receiptValue'>;

type Balance = { stock: Prisma.Decimal; avgCost: Prisma.Decimal; valuationKnown: boolean };
type ValuationInput = {
  change: Prisma.Decimal;
  cost?: Prisma.Decimal;
  costKnown?: boolean;
  value?: Prisma.Decimal;
  valuation?: 'preserve' | 'average' | 'value';
  carriedAverage?: Prisma.Decimal;
  directTransferReceipt?: Pick<StockMovement, 'beforeStock' | 'afterStock' | 'change' | 'costAtMoment' | 'costKnown'
    | 'valuationAdjustment' | 'beforeValuationKnown' | 'valuationKnown' | 'recipeSnapshot'>;
};

export function transferOpeningAverage(receipt: Pick<StockMovement, 'recipeSnapshot'>) {
  const hint = (receipt.recipeSnapshot as Prisma.JsonObject | null)?.transferOpeningAverage;
  return typeof hint === 'string' && /^\d+(?:\.\d+)?$/.test(hint) ? new Prisma.Decimal(hint) : null;
}

// The journal rounds value adjustments to eight places. Accept an opening
// price only when unique at that precision or confirmed by a stored witness.
export function confirmedOpeningAverage(value: Prisma.Decimal, quantity: Prisma.Decimal, hint: Prisma.Decimal | null) {
  const tolerance = new Prisma.Decimal('0.000000005');
  const [first, last] = [value.sub(tolerance).div(quantity), value.add(tolerance).div(quantity)]
    .sort((a, b) => a.comparedTo(b));
  const low = first.toDecimalPlaces(8, Prisma.Decimal.ROUND_CEIL);
  const high = last.toDecimalPlaces(8, Prisma.Decimal.ROUND_FLOOR);
  const price = hint && hint.gte(low) && hint.lte(high) ? hint : low.eq(high) ? low : null;
  return price?.gte(0) ? price : null;
}

export function calculateStockValuation(before: Balance, input: ValuationInput) {
  const change = input.change.toDecimalPlaces(3);
  const stock = before.stock.add(change);
  if (!stock.isFinite() || stock.abs().gte('100000000000')) throw new ConflictException('Остаток вне допустимого диапазона');
  const cost = (input.cost ?? before.avgCost).toDecimalPlaces(8);
  const costKnown = input.costKnown ?? (change.lte(0) && before.valuationKnown && before.stock.gte(change.abs()));
  if (!cost.isFinite() || cost.lt(0)) throw new ConflictException('Себестоимость должна быть неотрицательной');
  const receipt = input.directTransferReceipt;
  let restored: Prisma.Decimal | null = null;
  if (receipt?.beforeValuationKnown && !receipt.costKnown && stock.gt(0) && stock.eq(receipt.beforeStock)
      && change.neg().eq(receipt.change) && before.stock.eq(receipt.afterStock) && before.valuationKnown === receipt.valuationKnown) {
    const value = before.stock.mul(before.avgCost).sub(receipt.change.mul(receipt.costAtMoment)).sub(receipt.valuationAdjustment);
    restored = confirmedOpeningAverage(value, stock, transferOpeningAverage(receipt));
  }
  let avgCost = before.avgCost;
  if (restored !== null) avgCost = restored;
  else if (input.valuation === 'average' && change.gt(0)) {
    const positive = Prisma.Decimal.max(before.stock, 0);
    avgCost = positive.mul(before.avgCost).add(input.value ?? change.mul(cost)).div(positive.add(change));
  } else if (input.valuation === 'value' && stock.gt(0)) {
    avgCost = before.stock.mul(before.avgCost).add(change.mul(cost)).div(stock);
    if (avgCost.lt(0)) throw new ConflictException('Корректировка создаёт отрицательную стоимость. Проверьте последующие операции');
  }
  // A verified zero count or its direct reversal may change the carried
  // average without revaluing positive stock.
  if (stock.lte(0) && input.carriedAverage !== undefined) avgCost = input.carriedAverage;
  avgCost = avgCost.toDecimalPlaces(8);
  // Partially unpriced stock stays unpriced after a receipt with a known cost.
  let valuationKnown = before.valuationKnown;
  if (change.gt(0)) valuationKnown = (before.stock.lte(0) || before.valuationKnown) && costKnown;
  else if (input.valuation === 'value') valuationKnown = before.valuationKnown && costKnown;
  if (restored !== null) valuationKnown = true;
  if (stock.lte(0)) valuationKnown = false;
  const valuationAdjustment = stock.mul(avgCost).sub(before.stock.mul(before.avgCost)).sub(change.mul(cost)).toDecimalPlaces(8);
  return { stock, avgCost, valuationKnown, change, cost, costKnown, valuationAdjustment };
}

/** The caller locks all affected ingredient rows in sorted order in its transaction.
 * Every posting writes the balance and immutable evidence together. Costs and
 * quantities remain Decimal until serialization at the API boundary. */
export async function postStockMovement(tx: Prisma.TransactionClient, input: ValuationInput & {
  ingredientId: string;
  warehouse: WarehouseLocation | null;
  allowNegative?: boolean;
  movement: MovementData;
}) {
  const cafeId = getCafeId();
  const ingredient = await tx.ingredient.findFirst({ where: { id: input.ingredientId, ...(cafeId ? { cafeId } : {}) } });
  if (!ingredient || (input.warehouse && ingredient.cafeId !== input.warehouse.cafeId)) {
    throw new NotFoundException('Товар не найден');
  }
  const before = await getWarehouseBalance(tx, input.warehouse, ingredient);
  const { stock, avgCost, valuationKnown, change, cost, costKnown, valuationAdjustment } = calculateStockValuation(before, input);
  if (ingredient.preparationMode === 'virtual' && !change.isZero()) throw new ConflictException('Заготовка без отдельного остатка раскрывается по рецептуре и не участвует в складских движениях');
  if (change.lt(0) && stock.lt(0)) {
    const allowNegative = input.allowNegative ?? (await tx.settings.findFirst({ where: cafeId ? { cafeId } : {}, select: { allowNegativeIngredientStock: true } }))?.allowNegativeIngredientStock ?? false;
    if (!allowNegative) throw new ConflictException(`На выбранном складе недостаточно товара «${ingredient.name}»`);
  }
  await setWarehouseBalance(tx, input.warehouse, ingredient.id, { stock, avgCost, valuationKnown });
  const movement = await tx.stockMovement.create({ data: {
    // PostgreSQL now() is the transaction start, which may precede a long lock
    // wait. Record the actual posting time so dependent operations stay ordered.
    ...input.movement, createdAt: input.movement.createdAt ?? new Date(), cafeId: ingredient.cafeId, ingredientId: ingredient.id,
    warehouseId: input.warehouse?.id ?? null,
    warehouseKey: input.warehouse?.isDefault ? 'default' : input.warehouse?.id ?? 'default',
    beforeStock: before.stock, change, afterStock: stock, costAtMoment: cost, valuationAdjustment,
    ...(input.movement.type === 'transfer' && change.gt(0) && !costKnown && before.valuationKnown
      ? { recipeSnapshot: { transferOpeningAverage: before.avgCost.toFixed() } } : {}),
    receiptValue: input.movement.sourceType === 'purchase' && input.movement.type === 'purchase' ? input.value : undefined,
    costKnown, beforeValuationKnown: before.valuationKnown, valuationKnown,
  } });
  return { stock, avgCost, valuationKnown, before, cost, movement };
}
