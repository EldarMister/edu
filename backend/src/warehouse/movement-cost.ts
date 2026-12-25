import { Prisma } from '@prisma/client';

/** Движения упаковок по позиции заказа хранятся отдельно от списания блюда, с этим префиксом в orderItemId. */
export const PACKAGING_LINE = 'packaging:';
/** Упаковка заказа целиком (пакет), а не отдельного блюда: строка движения 'packaging:order'. */
export const ORDER_PACKAGING_KEY = 'order';

/** Потеря, снятая повторным открытием заказа: блюдо снова продаётся, а в журнале остаётся след. */
export const REOPENED_LOSS = 'reopened_loss';

export function preparedLossQuantity(movement: { type: string; sourceType: string; recipeSnapshot: unknown }) {
  const snapshot = movement.recipeSnapshot as { kind?: string; lossQuantity?: unknown } | null;
  if (movement.type !== 'writeoff' || movement.sourceType !== 'order' || snapshot?.kind !== 'prepared_loss') return new Prisma.Decimal(0);
  if (typeof snapshot.lossQuantity !== 'string' && typeof snapshot.lossQuantity !== 'number') return new Prisma.Decimal(0);
  try {
    const quantity = new Prisma.Decimal(snapshot.lossQuantity);
    return quantity.isFinite() && quantity.gt(0) ? quantity : new Prisma.Decimal(0);
  } catch { return new Prisma.Decimal(0); }
}

export const warehouseLossFilter: Prisma.StockMovementWhereInput = {
  OR: [
    { sourceType: 'writeoff' },
    { sourceType: 'inventory', OR: [
      { type: 'inventory', change: { lt: 0 } },
      { type: 'cancel', change: { gt: 0 } },
    ] },
    { sourceType: 'order', type: 'writeoff', recipeSnapshot: { path: ['kind'], equals: 'prepared_loss' } },
  ],
};
