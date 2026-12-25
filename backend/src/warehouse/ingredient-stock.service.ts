import { BadRequestException, Injectable } from '@nestjs/common';
import { isAtlasOrder } from '../orders/external-payment';
import { Prisma } from '@prisma/client';
import { getCafeId } from '../tenant/tenant-context';
import { offlineWork } from '../common/offline-work';
import { lockIngredients } from './stock-lock';
import { fromBase, normalizeUnit, unitLabel, type UnitCode } from './units';
import { getWarehouseBalance } from './warehouse-location';
import { RecipeResolver, recipeAmount, recipeRowsForVariant, warehouseKey, lockRecipeGraph } from './recipe-resolution';
import { processingSnapshot } from './recipe-processing';
import { ORDER_PACKAGING_KEY, PACKAGING_LINE, REOPENED_LOSS } from './movement-cost';
import { legacyReturnPortions } from './stock-return-portions';
import { postStockMovement } from './stock-posting';
import type { ModifierSelectionSnapshot } from './menu-modifiers';

type OrderLine = {
  id?: string | null; sourceLineId?: string; sourceLineQuantity?: number; sourceStatus?: string; stockSourceLineId?: string | null;
  dishId?: string | null; dishVariantId?: string | null; weightGrams?: number | null;
  prepStation?: string; quantity?: number | null; status?: string; rejectReason?: string | null; componentId?: string;
  modifierSelections?: unknown; excludedIngredientIds?: unknown;
};
type Ingredient = Prisma.IngredientGetPayload<{}>;
type Warehouse = Pick<Prisma.WarehouseGetPayload<{}>, 'id' | 'name' | 'cafeId' | 'isDefault'>;
type Movement = {
  ingredient: Ingredient; warehouse: Warehouse | null; lineId: string | null;
  quantity: number; cycle: number; sourceLineId?: string; change: Prisma.Decimal;
  cost?: Prisma.Decimal; costKnown?: boolean; comment: string; snapshot?: Prisma.InputJsonValue;
};
type SalePart = { kind?: string; amount?: string | number; componentId?: string | null;
  pieceRounding?: { rawAmount: string; portions: number; offset: number } };
type PieceReturn = { portions: number; componentId: string | null; parts: SalePart[] };
type SaleSnapshot = SalePart & { parts?: SalePart[]; restockedDirectGoods?: boolean; pieceReturn?: PieceReturn; proportionalReturn?: boolean };

// Each split owns a contiguous range of the original portions. Differences of
// cumulative rounded requirements telescope to the original debit, even after reopening.
function pieceReturnSlice(parts: SalePart[], salePortions: number, previousCancellations: number, requested: number, componentId?: string): PieceReturn | null {
  const selected = parts.filter((part) => !componentId || part.componentId === componentId);
  if (!selected.length || !parts.some((part) => part.pieceRounding)) return null;
  const before = Math.max(0, salePortions - previousCancellations);
  const after = Math.max(0, before - requested);
  const slice = selected.map((part) => {
    const rounding = part.pieceRounding;
    if (rounding) {
      const raw = new Prisma.Decimal(rounding.rawAmount);
      const at = (portions: number) => raw.mul(rounding.offset + portions).div(rounding.portions).ceil();
      return { ...part, amount: at(before).sub(at(after)).toString(), pieceRounding: { ...rounding, offset: rounding.offset + after } };
    }
    const amount = new Prisma.Decimal(part.amount ?? 0);
    const at = (portions: number) => amount.mul(portions).div(salePortions).toDecimalPlaces(3);
    return { ...part, amount: at(before).sub(at(after)).toString() };
  });
  return { portions: before - after, componentId: componentId ?? null, parts: slice };
}

function mixedSaleAllocation(snapshot: SaleSnapshot | null, sold: Prisma.Decimal) {
  const parts = snapshot?.parts;
  if (!Array.isArray(parts) || !parts.some((part) => part?.kind === 'direct') || parts.every((part) => part?.kind === 'direct')) return null;
  const containsRounding = parts.some((part) => part?.pieceRounding);
  const quantities = [];
  for (const part of parts) {
    if (!part || (typeof part.amount !== 'number' && (typeof part.amount !== 'string' || !part.amount.trim()))
      || !Number.isFinite(Number(part.amount)) || Number(part.amount) < 0 || (!containsRounding && Number(part.amount) === 0)) return null;
    quantities.push({ part, recorded: new Prisma.Decimal(part.amount) });
  }
  const postedTotal = quantities.reduce((sum, { recorded }) => sum.add(recorded.toDecimalPlaces(3)), new Prisma.Decimal(0));
  // A reopened or split movement may retain original proportions with a different ledger quantity.
  const exactParts = postedTotal.eq(sold);
  const weights = quantities.map(({ part, recorded }) => ({ ...part, weight: exactParts ? recorded.toDecimalPlaces(3) : recorded }));
  const directShare = (quantity: Prisma.Decimal, componentId?: string, onlyComponent = false) => {
    const total = weights.reduce((sum, part) => sum.add(!onlyComponent || part.componentId === componentId ? part.weight : 0), new Prisma.Decimal(0));
    const direct = weights.reduce((sum, part) => sum.add(part.kind === 'direct' && (!componentId || part.componentId === componentId) ? part.weight : 0), new Prisma.Decimal(0));
    return total.gt(0) ? quantity.mul(direct).div(total).toDecimalPlaces(3) : new Prisma.Decimal(0);
  };
  return {
    target: (componentId?: string) => directShare(sold, componentId),
    previous: (quantity: Prisma.Decimal, movementItemId: string | null) => {
      const componentId = weights.find(({ componentId }) => componentId &&
        (movementItemId === componentId || movementItemId?.endsWith(':' + componentId)))?.componentId ?? undefined;
      return directShare(quantity, componentId, !!componentId);
    },
  };
}

/** Ручной возврат автосписания на склад: orderItemId такого движения, а saleLineId — строка исходной продажи. */
export const MANUAL_RETURN_LINE = 'manual-return:';

export async function lockOrderStock(tx: Prisma.TransactionClient, orderId: string) {
  const key = 'warehouse-order:' + (getCafeId() ?? 'legacy') + ':' + orderId;
  await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtext(${key}))) AS order_stock_lock`;
}

export type PackagingChoice = { ingredientId: string; amount: string };

/** Выбор официанта из JSON позиции: [{ ingredientId, amount (в базовых единицах) }]. */
export function packagingSelection(value: Prisma.JsonValue | null | undefined): PackagingChoice[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((row) => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) return [];
    const { ingredientId, amount } = row as Record<string, unknown>;
    const parsed = typeof amount === 'string' || typeof amount === 'number' ? Number(amount) : NaN;
    return typeof ingredientId === 'string' && Number.isFinite(parsed) && parsed > 0 ? [{ ingredientId, amount: String(amount) }] : [];
  });
}

export type IngredientStockWarning = {
  ingredientId: string; ingredient: string; warehouseId: string | null; warehouseName?: string;
  unit: string; needed: number; available: number; missing: number;
  kind?: 'shortage' | 'unconfigured'; dishId?: string; message?: string;
};

@Injectable()
export class IngredientStockService {
  async applyDishSale(tx: Prisma.TransactionClient, orderId: string, lines: OrderLine[], reopen = false) {
    await this.lockOrderStock(tx, orderId);
    await lockRecipeGraph(tx, true);
    const usable = lines.filter((line) => line.id && line.dishId && (line.quantity ?? 0) > 0);
    if (!usable.length) return [];
    const storedLines = await tx.orderItem.findMany({ where: { orderId, id: { in: [...new Set(usable.flatMap((line) => [line.id!, ...(line.stockSourceLineId ? [line.stockSourceLineId] : [])]))] } },
      select: { id: true, stockAccountingSnapshot: true, modifierSelections: true, excludedIngredientIds: true } });
    const storedById = new Map(storedLines.map((line) => [line.id, line]));
    const recordedSnapshots = new Map<string, Prisma.InputJsonValue>();
    const lineWarnings = new Map<string, string[]>();
    const history = await tx.stockMovement.findMany({
      where: { sourceType: 'order', sourceId: orderId, type: { in: ['sale', 'return', 'writeoff'] } },
      include: { ingredient: true, warehouse: true },
    });
    if (reopen) await this.liftPreparedLosses(tx, history, usable.map((line) => line.id!));
    const usableIds = new Set(usable.map((line) => line.id!));
    const cafeId = getCafeId();
    const dishes = await tx.dish.findMany({
      where: { id: { in: usable.map((line) => line.dishId!) } },
      include: { recipeItems: true, variants: true, category: { select: { prepStation: true } }, setComponents: true },
    });
    const routes = cafeId ? await tx.stationWarehouse.findMany({ where: { cafeId }, include: { warehouse: true } }) : [];
    const warehouses = cafeId ? await tx.warehouse.findMany({ where: { cafeId } }) : [];
    const routeByStation = new Map(routes.map((route) => [route.stationId, route.warehouse]));
    const warehouseById = new Map(warehouses.map((warehouse) => [warehouse.id, warehouse]));
    const byDish = new Map(dishes.map((dish) => [dish.id, dish]));
    const resolver = new RecipeResolver(tx);
    const plan: Movement[] = [];
    const warnings: IngredientStockWarning[] = [];
    for (const line of usable) {
      const split = reopen ? history.find((row) => row.orderItemId === line.id && row.saleLineId && row.saleLineId !== line.id) : undefined;
      const ownSale = history.some((row) => row.orderItemId === line.id && row.type === 'sale');
      const originalId = ownSale ? line.id : split?.saleLineId ?? line.stockSourceLineId ?? line.id;
      const sales = history.filter((row) => row.orderItemId === originalId && row.type === 'sale');
      // A zero-consumption result is an immutable accounting decision too. It must
      // never acquire a later recipe on a retry or when a cancelled check is reopened.
      if (!sales.length && (storedById.get(line.id!)?.stockAccountingSnapshot || storedById.get(originalId!)?.stockAccountingSnapshot)) continue;
      if (sales.length && !reopen) continue;
      if (sales.length && reopen) {
        // Reopening consumes only previously returned stock, using the historical recipe and route.
        const cycle = Math.max(...sales.map((sale) => sale.saleCycle));
        const returned = await tx.stockMovement.findMany({ where: {
          sourceType: 'order', sourceId: orderId, type: 'return', saleCycle: cycle,
          OR: [{ orderItemId: originalId }, { saleLineId: originalId }],
        } });
        for (const sale of sales.filter((row) => row.saleCycle === cycle)) {
          const matching = returned.filter((row) => row.ingredientId === sale.ingredientId && row.warehouseKey === sale.warehouseKey);
          const roundedReturns = matching.filter((row) => (row.recipeSnapshot as SaleSnapshot | null)?.pieceReturn);
          if (roundedReturns.length) {
            const lineReturns = roundedReturns.filter((row) => row.orderItemId === line.id || row.orderItemId?.startsWith(line.id + ':'));
            if (!lineReturns.length) continue;
            const parts = lineReturns.flatMap((row) => (row.recipeSnapshot as SaleSnapshot).pieceReturn!.parts);
            const amount = lineReturns.reduce((sum, row) => sum.add(row.change), new Prisma.Decimal(0));
            plan.push({ ingredient: sale.ingredient, warehouse: sale.warehouse, lineId: line.id!, quantity: line.quantity!, cycle: cycle + 1,
              change: amount.negated(), comment: 'Повторное открытие: восстановление исторического расхода',
              snapshot: (parts.length === 1 ? parts[0] : { parts }) as Prisma.InputJsonValue });
            continue;
          }
          // Restore the exact rounded credit attributed to this split, including zero.
          const ownReturns = matching.filter((row) => row.orderItemId === line.id || row.orderItemId?.startsWith(line.id + ':'));
          if (ownReturns.some((row) => (row.recipeSnapshot as SaleSnapshot | null)?.proportionalReturn)) {
            const amount = ownReturns.reduce((sum, row) => sum.add(row.change), new Prisma.Decimal(0));
            plan.push({ ingredient: sale.ingredient, warehouse: sale.warehouse, lineId: line.id!, quantity: line.quantity!, cycle: cycle + 1,
              change: amount.negated(), comment: 'Повторное открытие: восстановление исторического расхода',
              snapshot: sale.recipeSnapshot as Prisma.InputJsonValue ?? undefined });
            continue;
          }
          // What another line of the check gave back is taken by that line itself.
          const amount = matching.filter((row) => row.orderItemId === line.id || (!split && !usableIds.has(row.orderItemId?.split(':')[0] ?? '')
            || row.orderItemId?.startsWith(line.id + ':')))
            .reduce((sum, row) => sum.add(row.change), new Prisma.Decimal(0));
          if (amount.lte(0)) continue;
          plan.push({ ingredient: sale.ingredient, warehouse: sale.warehouse, lineId: line.id!, quantity: line.quantity!, cycle: cycle + 1,
            change: Prisma.Decimal.min(amount, sale.change.abs().mul(line.quantity!).div(sale.saleQuantity ?? line.quantity!)).toDecimalPlaces(3).negated(), comment: 'Повторное открытие: восстановление исторического расхода',
            snapshot: sale.recipeSnapshot as Prisma.InputJsonValue ?? undefined });
        }
        continue;
      }
      const parentDish = byDish.get(line.dishId!);
      if (!parentDish) continue;
      const warningsStart = warnings.length;
      const stored = storedById.get(line.id!);
      const modifierSelections = stored?.modifierSelections ?? line.modifierSelections;
      const excludedIngredientIds = stored?.excludedIngredientIds ?? line.excludedIngredientIds;
      const modifiers = (Array.isArray(modifierSelections) ? modifierSelections : []) as ModifierSelectionSnapshot[];
      const exclusions = new Set(Array.isArray(excludedIngredientIds) ? excludedIngredientIds as string[] : []);
      for (const modifier of modifiers) if (modifier.replacesIngredientId) exclusions.add(modifier.replacesIngredientId);
      recordedSnapshots.set(line.id!, { version: 1, recordedAt: new Date().toISOString(), dishId: parentDish.id,
        recipeVersion: parentDish.recipeVersion, variantId: line.dishVariantId ?? null, excludedIngredientIds: [...exclusions],
        modifierSelections: modifiers as unknown as Prisma.InputJsonValue });
      const requiredByStock = new Map<string, Prisma.Decimal>();
      const servings: { dish: typeof parentDish; variantId?: string | null; quantity: number; componentId?: string; modifiersOnly?: boolean }[] = [];
      if (parentDish.isSet && !parentDish.stockIngredientId && !parentDish.recipeItems.length) {
        const components = await tx.orderItemSetComponent.findMany({ where: { orderItemId: line.id! } });
        const definitions = components.length ? components.filter((component) => component.action !== 'removed').map((component) => ({
          id: component.id, dishId: component.action === 'replaced' ? component.finalDishId : component.originalDishId,
          variantId: component.finalVariantId, variantName: component.originalVariantNameSnapshot, quantity: component.quantity,
        })) : parentDish.setComponents.map((component) => ({ id: component.id, dishId: component.dishId, variantId: component.dishVariantId, variantName: null, quantity: component.quantity }));
        for (const component of definitions) {
          if (!component.dishId) continue;
          const dish = await tx.dish.findUnique({ where: { id: component.dishId }, include: { recipeItems: true, variants: true, category: { select: { prepStation: true } }, setComponents: true } });
          if (!dish || dish.isSet) throw new BadRequestException('Блюдо состава сета недоступно');
          servings.push({ dish, quantity: line.quantity! * component.quantity, componentId: component.id,
            variantId: component.variantId ?? dish.variants.find((variant) => variant.name === component.variantName)?.id });
        }
        if (modifiers.length) servings.push({ dish: parentDish, quantity: line.quantity!, componentId: '__parent__', modifiersOnly: true });
      } else servings.push({ dish: parentDish, quantity: line.quantity!, variantId: line.dishVariantId });
      for (const serving of servings) {
      const { dish } = serving;
      const variant = serving.variantId ? dish.variants.find((value) => value.id === serving.variantId) : null;
      const directId = variant?.stockIngredientId ?? dish.stockIngredientId;
      const directAmount = variant?.stockIngredientId ? variant.stockAmount : dish.stockAmount;
      const route = routeByStation.get(serving.componentId ? dish.prepStation ?? dish.category.prepStation : line.prepStation ?? dish.prepStation ?? dish.category.prepStation) ?? null;
      const multiplier = new Prisma.Decimal(serving.quantity).mul(dish.isWeighted && line.weightGrams ? new Prisma.Decimal(line.weightGrams).div(dish.weightedPriceBase) : 1);
      const roots = serving.modifiersOnly ? [] : directId ? [{ ingredientId: directId, amount: directAmount, warehouseId: null, fromCommonWarehouse: false, variantAmounts: null }]
        : recipeRowsForVariant(dish.recipeItems, variant);
      const selectedModifiers = dish.id === parentDish.id ? modifiers : [];
      if (!roots.length && !serving.modifiersOnly && !selectedModifiers.some(({ ingredientId, stockTarget }) => ingredientId || stockTarget?.roots.length)) warnings.push({ kind: 'unconfigured', dishId: dish.id, ingredientId: '', ingredient: dish.name, warehouseId: route?.id ?? null,
        unit: '', needed: 0, available: 0, missing: 0, message: 'Складской учёт для блюда «' + dish.name + '» не настроен' });
      const selectedRoots = roots.filter((row) => dish.id !== parentDish.id || directId || !exclusions.has(row.ingredientId))
        .map((row) => ({ ...row, consumed: recipeAmount(row, variant?.recipeMetadata == null ? serving.variantId : undefined)
          .mul(multiplier), modifier: null as ModifierSelectionSnapshot | null, exactStockQuantity: !!directId }));
      for (const modifier of selectedModifiers) if (modifier.ingredientId) selectedRoots.push({ ingredientId: modifier.ingredientId,
        amount: new Prisma.Decimal(modifier.amount), warehouseId: modifier.warehouseId, fromCommonWarehouse: modifier.fromCommonWarehouse,
        variantAmounts: null, exactStockQuantity: false, consumed: new Prisma.Decimal(modifier.amount).mul(modifier.quantity)
          .mul(modifier.replacesIngredientId ? multiplier : line.quantity!), modifier } as typeof selectedRoots[number]);
      for (const modifier of selectedModifiers) {
        if (!modifier.stockTarget) continue;
        const portions = new Prisma.Decimal(modifier.amount).mul(modifier.quantity).mul(line.quantity!);
        for (const root of modifier.stockTarget.roots) {
          const amount = new Prisma.Decimal(root.amount);
          selectedRoots.push({ ...root, amount, variantAmounts: null, consumed: amount.mul(portions), modifier } as typeof selectedRoots[number]);
        }
      }
      for (const row of selectedRoots) {
        const target = row.modifier?.stockTarget;
        const defaultRoute = target ? routeByStation.get(target.prepStation) ?? route : route;
        const warehouse = row.warehouseId ? warehouseById.get(row.warehouseId) : row.fromCommonWarehouse ? null : defaultRoute;
        if (row.warehouseId && !warehouse) throw new BadRequestException('Склад рецептуры недоступен');
        const parts = await resolver.expand(row.ingredientId, row.consumed, warehouse ?? null, { exactStockQuantity: row.exactStockQuantity });
        for (const part of parts) {
          // Упаковка не уходит вместе с блюдом: её списывает syncOrderPackaging (навынос / «Упаковать»).
          if (part.ingredient.kind === 'packaging') continue;
          // Different preparations can draw from the same stock. Allocate the rounded
          // total across paths so their snapshots add up to the actual debit.
          const key = warehouseKey(part.warehouse) + ':' + part.ingredient.id;
          const before = requiredByStock.get(key) ?? new Prisma.Decimal(0);
          const after = before.add(part.amount);
          requiredByStock.set(key, after);
          const posted = after.toDecimalPlaces(3).sub(before.toDecimalPlaces(3));
          if (posted.isZero()) continue;
          plan.push({ ingredient: part.ingredient, warehouse: part.warehouse, lineId: line.id!, quantity: line.quantity!, cycle: 0, change: posted.negated(),
            comment: (directId ? 'Прямая продажа: ' : 'Списание по техкарте: ') + dish.name + ' × ' + line.quantity,
            snapshot: { dishId: dish.id, dishName: dish.name, recipeVersion: dish.recipeVersion, variantId: serving.variantId ?? null,
              kind: row.modifier ? 'modifier' : directId ? 'direct' : 'recipe', modifier: row.modifier as unknown as Prisma.InputJsonValue ?? null,
              excludedIngredientIds: [...exclusions], componentId: serving.componentId ?? null, path: part.path, preparationRecipes: part.preparations,
              ...('processingStages' in row ? processingSnapshot(row) : {}),
              amount: posted.toString(), warehouseId: part.warehouse?.id ?? null,
              ...(part.roundedFromAmount && { pieceRounding: { rawAmount: part.roundedFromAmount.toString(), portions: line.quantity!, offset: 0 } }) } });
        }
      }
      }
      lineWarnings.set(line.id!, warnings.slice(warningsStart).map((warning) => warning.message ?? warning.kind ?? ''));
    }
    await lockIngredients(tx, plan.map((row) => row.ingredient.id));
    const postedWarnings = await this.post(tx, orderId, this.aggregate(plan), 'sale');
    for (const [id, snapshot] of recordedSnapshots) await tx.orderItem.update({ where: { id }, data: {
      stockAccountingSnapshot: { ...(snapshot as Prisma.InputJsonObject), consumed: plan.some((row) => row.lineId === id),
        parts: plan.filter((row) => row.lineId === id).map((row) => row.snapshot!),
        warnings: lineWarnings.get(id) ?? [] },
    } });
    return [...warnings, ...postedWarnings];
  }

  async restockPaidGoods(
    tx: Prisma.TransactionClient, orderId: string, refundId: string,
    lines: { item: { id: string; stockSourceLineId: string | null }; quantity: number }[], reason: string,
    includeRecipes = false,
  ) {
    // Keep each refund movement distinct while pointing it to the original sale line.
    const items = lines.map(({ item, quantity }) => ({
      id: refundId + ':' + item.id, sourceLineId: item.stockSourceLineId ?? item.id, quantity,
    }));
    // includeRecipes: also return the ingredients of recipe dishes at their sale cost, like deleting a check in Poster.
    await this.restoreDishSale(tx, orderId, items, reason, !includeRecipes, includeRecipes);
    return !!await tx.stockMovement.findFirst({
      where: { sourceType: 'order', sourceId: orderId, type: 'return', change: { gt: 0 }, orderItemId: { startsWith: refundId + ':' } },
      select: { id: true },
    });
  }

  /**
   * A dish cooked, cancelled and opened again is sold after all: its stock is the cost of the sale, not a loss.
   * The row stays as a mark that the goods were used, so another cancellation records a loss and returns nothing.
   */
  private async liftPreparedLosses(tx: Prisma.TransactionClient, history: { id: string; type: string; orderItemId: string | null; recipeSnapshot: Prisma.JsonValue }[], lineIds: string[]) {
    const reopened = new Set(lineIds);
    for (const row of history) {
      const snapshot = row.recipeSnapshot as Prisma.JsonObject | null;
      if (row.type !== 'writeoff' || snapshot?.kind !== 'prepared_loss' || !reopened.has(row.orderItemId?.split(':')[0] ?? '')) continue;
      await tx.stockMovement.update({ where: { id: row.id }, data: { orderItemId: 'reopened:' + row.id, saleQuantity: 0,
        comment: 'Заказ снова открыт: потеря снята',
        recipeSnapshot: { kind: REOPENED_LOSS, lossQuantity: '0', previous: { ...snapshot, orderItemId: row.orderItemId } } } });
    }
  }

  async restoreDishSale(
    tx: Prisma.TransactionClient, orderId: string, lines: OrderLine[], reason?: string, paidGoodsOnly = false, restockAll = false,
  ) {
    await this.lockOrderStock(tx, orderId);
    const sourceIds = [...new Set(lines.flatMap((line) => [line.sourceLineId, line.stockSourceLineId, line.id].filter((id): id is string => !!id)))];
    if (!sourceIds.length) return [];
    const saleFilter = { sourceType: 'order', sourceId: orderId, type: 'sale', orderItemId: { in: sourceIds } } as const;
    const affected = await tx.stockMovement.findMany({ where: saleFilter, select: { ingredientId: true } });
    if (!affected.length) return [];
    await lockIngredients(tx, affected.map((sale) => sale.ingredientId));
    // A historical repost can reprice the sale while the return waits for the
    // ingredient lock. Read the final sale price only after obtaining the lock.
    const sales = await tx.stockMovement.findMany({
      where: saleFilter,
      include: { ingredient: true, warehouse: true },
    });
    if (!sales.length) return [];
    const sourceIdFor = (line: OrderLine) => line.sourceLineId ?? (sales.some((sale) => sale.orderItemId === line.id) ? line.id : line.stockSourceLineId ?? line.id);
    const expandedLines: OrderLine[] = [];
    for (const line of lines) {
      const sourceId = sourceIdFor(line);
      const recordedComponents = new Set(sales.filter((sale) => sale.orderItemId === sourceId).flatMap((sale) => {
        const snapshot = sale.recipeSnapshot as { componentId?: string; parts?: { componentId?: string }[] } | null;
        return (snapshot?.parts ?? (snapshot ? [snapshot] : [])).flatMap((part) => part.componentId ? [part.componentId] : []);
      }));
      if (!line.componentId && recordedComponents.size && sourceId) {
        const components = await tx.orderItemSetComponent.findMany({ where: { orderItemId: sourceId, id: { in: [...recordedComponents] } } });
        if (components.length) {
          for (const component of components) expandedLines.push({ ...line, id: line.id + ':' + component.id, sourceLineId: sourceId,
            sourceStatus: component.status, componentId: component.id });
          if (recordedComponents.has('__parent__')) expandedLines.push({ ...line, id: line.id + ':__parent__', sourceLineId: sourceId, componentId: '__parent__' });
          continue;
        }
      }
      expandedLines.push(line);
    }
    const returns = await tx.stockMovement.findMany({ where: {
      sourceType: 'order', sourceId: orderId, type: { in: ['return', 'writeoff'] }, OR: [{ orderItemId: { in: sourceIds } }, { saleLineId: { in: sourceIds } }],
    } });
    const originals = await tx.orderItem.findMany({ where: { orderId, id: { in: sourceIds } }, select: { id: true, quantity: true, status: true, prepStation: true } });
    const originalById = new Map(originals.map((line) => [line.id, line]));
    const recorded = new Set(returns.map((row) => [row.orderItemId, row.ingredientId, row.saleCycle, row.warehouseKey].join(':')));
    const movementKey = (lineId: string | null, movement: { ingredientId: string; saleCycle: number; warehouseKey: string }) =>
      [lineId, movement.ingredientId, movement.saleCycle, movement.warehouseKey].join(':');
    const usedBefore = new Set(returns.filter((row) => (row.recipeSnapshot as { kind?: string } | null)?.kind === REOPENED_LOSS)
      .map((row) => movementKey(row.saleLineId, row)));
    const salesByKey = new Map(sales.map((sale) => [movementKey(sale.orderItemId, sale), sale]));
    const mixedSales = new Map(paidGoodsOnly ? sales.map((sale) => [movementKey(sale.orderItemId, sale),
      mixedSaleAllocation(sale.recipeSnapshot as SaleSnapshot | null, sale.change.abs())] as const) : []);
    const refunded = new Map<string, Prisma.Decimal>();
    const refundedDirect = new Map<string, Prisma.Decimal>();
    const cancelledPortions = new Map<string, number>();
    const priorAmounts = new Map<string, Prisma.Decimal>();
    const directOnlyScopes = new Set<string>();
    const legacy = await legacyReturnPortions(tx, orderId, returns.filter((row) =>
      row.saleQuantity == null && !(row.recipeSnapshot as SaleSnapshot | null)?.pieceReturn));
    const impreciseScopes = new Set<string>();
    for (const row of returns) {
      const key = movementKey(row.saleLineId ?? row.orderItemId, row);
      const slice = (row.recipeSnapshot as SaleSnapshot | null)?.pieceReturn;
      const sale = salesByKey.get(key);
      const snapshot = sale?.recipeSnapshot as SaleSnapshot | null;
      const component = (snapshot?.parts ?? (snapshot ? [snapshot] : [])).find((part) =>
        part.componentId && row.orderItemId?.endsWith(':' + part.componentId))?.componentId;
      const scope = JSON.stringify([key, slice?.componentId ?? component ?? null]);
      if ((row.recipeSnapshot as SaleSnapshot | null)?.restockedDirectGoods) directOnlyScopes.add(scope);
      const portions = slice?.portions ?? row.saleQuantity ?? legacy.get(row.id);
      if (portions == null) impreciseScopes.add(scope);
      else cancelledPortions.set(scope, (cancelledPortions.get(scope) ?? 0) + portions);
      const loss = row.type === 'writeoff' ? new Prisma.Decimal(String((row.recipeSnapshot as { lossQuantity?: string } | null)?.lossQuantity ?? 0)) : new Prisma.Decimal(0);
      const handled = row.change.add(loss);
      priorAmounts.set(scope, (priorAmounts.get(scope) ?? new Prisma.Decimal(0)).add(handled));
      refunded.set(key, (refunded.get(key) ?? new Prisma.Decimal(0)).add(handled));
      const mixed = mixedSales.get(key);
      if (mixed && handled.gt(0)) {
        // Prior regular cancellations covered the recorded mix. Paid returns below cover the direct portion alone.
        const paidDirect = row.type === 'return' && (row.recipeSnapshot as SaleSnapshot | null)?.restockedDirectGoods === true;
        const directAmount = paidDirect ? handled : slice
          ? slice.parts.reduce((sum, part) => sum.add(part.kind === 'direct' ? part.amount ?? 0 : 0), new Prisma.Decimal(0))
          : mixed.previous(handled, row.orderItemId);
        refundedDirect.set(key, (refundedDirect.get(key) ?? new Prisma.Decimal(0)).add(directAmount));
      }
    }
    const plan: Movement[] = [];
    for (const line of expandedLines) {
      if (!line.id || !line.quantity || line.quantity <= 0) continue;
      const sourceId = sourceIdFor(line)!;
      const original = originalById.get(sourceId);
      const status = line.sourceStatus ?? (line.sourceLineId ? original?.status : line.status ?? original?.status);
      const sourceSales = sales.filter((sale) => sale.orderItemId === sourceId);
      const latestCycle = Math.max(...sourceSales.map((sale) => sale.saleCycle));
      for (const sale of sourceSales) {
        // A prepared portion's cancellation is a loss, already recorded by the order/kitchen audit.
        // Returning money must not replenish consumed ingredients.
        const snapshot = sale.recipeSnapshot as SaleSnapshot | null;
        const direct = snapshot?.kind === 'direct' || (snapshot?.parts?.length && snapshot.parts.every((part) => part.kind === 'direct'));
        const key = movementKey(sourceId, sale);
        const mixed = mixedSales.get(key);
        if (paidGoodsOnly && !direct && !mixed) continue;
        const unstarted = (status === 'new' || status === 'accepted') && !usedBefore.has(key);
        const restorable = paidGoodsOnly || restockAll || unstarted
          || (direct && (line.prepStation ?? original?.prepStation) === 'none' && status === 'ready');
        const eventKey = movementKey(line.id, sale);
        if ((sale.saleCycle !== latestCycle && !usedBefore.has(key)) || recorded.has(eventKey)) continue;
        const quantity = sale.saleQuantity ?? line.sourceLineQuantity ?? original?.quantity ?? line.quantity;
        const remaining = sale.change.abs().sub(refunded.get(key) ?? 0);
        const parts = snapshot?.parts ?? (snapshot ? [snapshot] : []);
        const componentAmount = line.componentId ? parts
          .filter((part) => part.componentId === line.componentId).reduce((sum, part) => sum.add(part.amount ?? 0), new Prisma.Decimal(0)) : null;
        const target = mixed?.target(line.componentId) ?? componentAmount ?? sale.change.abs();
        const remainingDirect = mixed ? mixed.target().sub(refundedDirect.get(key) ?? 0) : remaining;
        const scope = JSON.stringify([key, line.componentId ?? null]);
        const prior = cancelledPortions.get(scope) ?? 0;
        const slice = paidGoodsOnly ? null : pieceReturnSlice(parts, quantity, prior, line.quantity, line.componentId);
        const unitShare = target.div(quantity);
        const proportional = !slice && !impreciseScopes.has(scope) && !unitShare.eq(unitShare.toDecimalPlaces(3));
        const portions = Math.min(line.quantity, Math.max(0, quantity - prior));
        if (proportional && !portions) continue;
        let share = slice ? slice.parts.reduce((sum, part) => sum.add(part.amount ?? 0), new Prisma.Decimal(0))
          : target.mul(line.quantity).div(quantity).toDecimalPlaces(3);
        if (proportional) {
          const through = (count: number) => target.mul(count).div(quantity).toDecimalPlaces(3);
          share = through(prior + portions).sub(through(prior));
          // Older credits may have rounded independently. Close the exact
          // remaining amount when all portions share the same physical target.
          if (prior + portions === quantity) {
            if (!mixed && !directOnlyScopes.has(scope)) share = target.sub(priorAmounts.get(scope) ?? 0);
            else if (mixed && !line.componentId) share = remainingDirect;
          }
        }
        const change = Prisma.Decimal.min(remaining, remainingDirect, share);
        if (slice ? !slice.portions : change.lt(0) || (change.isZero() && !proportional)) continue;
        recorded.add(eventKey);
        cancelledPortions.set(scope, prior + (slice?.portions ?? portions));
        priorAmounts.set(scope, (priorAmounts.get(scope) ?? new Prisma.Decimal(0)).add(change));
        refunded.set(key, (refunded.get(key) ?? new Prisma.Decimal(0)).add(change));
        if (mixed) directOnlyScopes.add(scope);
        if (mixed) refundedDirect.set(key, (refundedDirect.get(key) ?? new Prisma.Decimal(0)).add(change));
        if (!restorable) {
          await postStockMovement(tx, { ingredientId: sale.ingredientId, warehouse: sale.warehouse, change: new Prisma.Decimal(0), cost: sale.costAtMoment, costKnown: sale.costKnown, allowNegative: true,
            movement: { type: 'writeoff', sourceType: 'order', sourceId: orderId, orderItemId: line.id, saleLineId: sourceId, saleQuantity: slice?.portions ?? portions, saleCycle: sale.saleCycle,
              comment: reason ?? line.rejectReason ?? 'Отмена после начала приготовления',
              recipeSnapshot: { kind: 'prepared_loss', lossQuantity: change.toString(), reason: reason ?? line.rejectReason ?? 'Отмена после начала приготовления', sourceLineId: sourceId,
                originalRecipe: sale.recipeSnapshot ?? null, status: status ?? 'unknown', ...(slice && { pieceReturn: slice }) } } });
          continue;
        }
        plan.push({ ingredient: sale.ingredient, warehouse: sale.warehouse, lineId: line.id, quantity: slice?.portions ?? portions, cycle: sale.saleCycle,
          sourceLineId: sourceId, change, cost: sale.costAtMoment, costKnown: sale.costKnown,
          comment: paidGoodsOnly ? 'Возврат оплаченного товара: ' + reason
            : restockAll ? 'Возврат оплаченного заказа со склада: ' + reason : 'Возврат до начала приготовления',
          snapshot: slice ? { ...(sale.recipeSnapshot as Prisma.InputJsonObject), pieceReturn: slice }
            : mixed || proportional ? { ...(sale.recipeSnapshot as Prisma.InputJsonObject),
              ...(mixed && { restockedDirectGoods: true }), ...(proportional && { proportionalReturn: true }) }
            : sale.recipeSnapshot as Prisma.InputJsonValue ?? undefined });
      }
    }
    return this.post(tx, orderId, plan, 'return');
  }

  /**
   * Приводит списание упаковок по каждой позиции заказа к нужному состоянию:
   * - «Упаковать» (packed) — упаковки, выбранные официантом;
   * - иначе «с собой» / доставка / самовывоз (takeaway) — упаковки из техкарты × количество;
   * - иначе (в заведении, отменено, отказано, заказ закрыт отменой) — ничего.
   * Плюс упаковка заказа целиком (внешний пакет): выбор кассира, иначе для доставки/самовывоза —
   * упаковки «на каждый заказ» из карточек.
   * Разница списывается (sale) или возвращается (return). Идемпотентно: повторный вызов ничего не меняет.
   */
  async syncOrderPackaging(tx: Prisma.TransactionClient, orderId: string): Promise<IngredientStockWarning[]> {
    await this.lockOrderStock(tx, orderId);
    const order = await tx.order.findUnique({ where: { id: orderId }, select: {
      status: true, paymentStatus: true, source: true, packaging: true, packagingFee: true, externalOrderId: true,
      items: { select: { id: true, dishId: true, dishVariantId: true, dishNameSnapshot: true, quantity: true, status: true,
        prepStation: true, takeaway: true, packed: true, packaging: true } },
    } });
    if (!order?.items.length) return [];
    const closed = order.status === 'cancelled' || order.status === 'rejected';
    const active = (item: typeof order.items[number]) => !closed && item.status !== 'cancelled' && item.status !== 'rejected';
    const lineId = (itemId: string) => PACKAGING_LINE + itemId;
    const posted = await tx.stockMovement.findMany({
      where: { sourceType: 'order', type: { in: ['sale', 'return'] }, OR: [
        { orderItemId: { in: order.items.map((item) => lineId(item.id)) } },
        { orderItemId: lineId(ORDER_PACKAGING_KEY), sourceId: orderId },
        // Упаковка, которую вернули на склад вручную: её больше не списывают при пересчёте.
        { orderItemId: { startsWith: MANUAL_RETURN_LINE }, sourceId: orderId, saleLineId: { startsWith: PACKAGING_LINE } },
      ] },
      include: { ingredient: true, warehouse: true },
    });
    const wanted = order.items.filter((item) => active(item) && (item.packed || item.takeaway));
    const orderActive = !closed && order.items.some(active);
    const offsite = order.source === 'delivery' || order.source === 'pickup';
    const orderManual = order.packaging != null;
    if (!wanted.length && !posted.length && !(orderActive && (orderManual || offsite))) return [];

    await lockRecipeGraph(tx, true);
    const cafeId = getCafeId();
    const routes = cafeId ? await tx.stationWarehouse.findMany({ where: { cafeId }, include: { warehouse: true } }) : [];
    const warehouses = cafeId ? await tx.warehouse.findMany({ where: { cafeId } }) : [];
    const routeByStation = new Map(routes.map((route) => [route.stationId, route.warehouse]));
    const warehouseById = new Map(warehouses.map((warehouse) => [warehouse.id, warehouse]));
    const dishes = await tx.dish.findMany({
      where: { id: { in: wanted.filter((item) => !item.packed && item.dishId).map((item) => item.dishId!) } },
      include: { variants: true, recipeItems: { include: { ingredient: true } } },
    });
    const byDish = new Map(dishes.map((dish) => [dish.id, dish]));
    const selections = new Map(wanted.filter((item) => item.packed).map((item) => [item.id, packagingSelection(item.packaging)]));
    // A bag or another package for the whole order is not used on Atlas orders: only the containers of the dishes.
    const orderSelection = !orderActive || isAtlasOrder(order) ? [] : orderManual ? packagingSelection(order.packaging)
      : offsite ? await this.orderPackagingDefaults(tx) : [];
    const selected = await tx.ingredient.findMany({ where: {
      id: { in: [...new Set([...selections.values()].flat().concat(orderSelection).map((row) => row.ingredientId))] }, kind: 'packaging' } });
    const selectedById = new Map(selected.map((ingredient) => [ingredient.id, ingredient]));

    type Target = { ingredient: Ingredient; warehouse: Warehouse | null; itemId: string; amount: Prisma.Decimal };
    const targets = new Map<string, Target>();
    const keyOf = (itemId: string, ingredientId: string, warehouse: Warehouse | null) => [itemId, ingredientId, warehouseKey(warehouse)].join('|');
    const want = (itemId: string, ingredient: Ingredient, warehouse: Warehouse | null, amount: Prisma.Decimal) => {
      if (amount.lte(0)) return;
      const key = keyOf(itemId, ingredient.id, warehouse);
      const current = targets.get(key);
      if (current) current.amount = current.amount.add(amount);
      else targets.set(key, { ingredient, warehouse, itemId, amount });
    };
    for (const item of wanted) {
      const route = routeByStation.get(item.prepStation) ?? null;
      if (item.packed) {
        for (const row of selections.get(item.id) ?? []) {
          const ingredient = selectedById.get(row.ingredientId);
          if (ingredient) want(item.id, ingredient, route, new Prisma.Decimal(row.amount));
        }
        continue;
      }
      const dish = item.dishId ? byDish.get(item.dishId) : undefined;
      if (!dish) continue;
      const variant = item.dishVariantId ? dish.variants.find((value) => value.id === item.dishVariantId) ?? null : null;
      for (const row of recipeRowsForVariant(dish.recipeItems, variant)) {
        if (row.ingredient.kind !== 'packaging') continue;
        const warehouse = row.warehouseId ? warehouseById.get(row.warehouseId) ?? null : row.fromCommonWarehouse ? null : route;
        want(item.id, row.ingredient, warehouse,
          recipeAmount(row, variant?.recipeMetadata == null ? item.dishVariantId : undefined).mul(item.quantity));
      }
    }

    // Упаковка заказа — с общего склада.
    for (const row of orderSelection) {
      const ingredient = selectedById.get(row.ingredientId);
      if (ingredient) want(ORDER_PACKAGING_KEY, ingredient, null, new Prisma.Decimal(row.amount));
    }

    const done = new Map<string, { ingredient: Ingredient; warehouse: Warehouse | null; itemId: string; consumed: Prisma.Decimal;
      cycle: number; soldQuantity: Prisma.Decimal; soldValue: Prisma.Decimal; costKnown: boolean; manual: Prisma.Decimal }>();
    for (const row of posted) {
      const manual = row.orderItemId!.startsWith(MANUAL_RETURN_LINE);
      const itemId = (manual ? row.saleLineId! : row.orderItemId!).slice(PACKAGING_LINE.length);
      const key = keyOf(itemId, row.ingredientId, row.warehouse);
      const entry = done.get(key) ?? { ingredient: row.ingredient, warehouse: row.warehouse, itemId, consumed: new Prisma.Decimal(0),
        cycle: 0, soldQuantity: new Prisma.Decimal(0), soldValue: new Prisma.Decimal(0), costKnown: true, manual: new Prisma.Decimal(0) };
      entry.consumed = entry.consumed.sub(row.change);
      if (manual) entry.manual = entry.manual.add(row.change);
      entry.cycle = Math.max(entry.cycle, row.saleCycle);
      if (row.type === 'sale') {
        entry.soldQuantity = entry.soldQuantity.add(row.change.abs());
        entry.soldValue = entry.soldValue.add(row.change.abs().mul(row.costAtMoment));
        entry.costKnown &&= row.costKnown;
      }
      done.set(key, entry);
    }

    const items = new Map(order.items.map((item) => [item.id, item]));
    const sales: Movement[] = [];
    const returns: Movement[] = [];
    for (const key of new Set([...targets.keys(), ...done.keys()])) {
      const target = targets.get(key);
      const previous = done.get(key);
      const base = (target ?? previous)!;
      const forOrder = base.itemId === ORDER_PACKAGING_KEY;
      const item = forOrder ? undefined : items.get(base.itemId);
      // Упаковку не делят: штучную всегда списывают целыми, с округлением вверх (1,5 контейнера → 2).
      const needed = target ? (target.ingredient.unitType === 'count' ? target.amount.toDecimalPlaces(0, Prisma.Decimal.ROUND_UP)
        : target.amount.toDecimalPlaces(3)) : new Prisma.Decimal(0);
      // Вручную возвращённое на склад на деле не потратили: столько же меньше и нужно.
      const wanted = Prisma.Decimal.max(0, needed.sub(previous?.manual ?? 0));
      const diff = wanted.sub(previous?.consumed ?? 0);
      if (diff.isZero() || (!forOrder && !item)) continue;
      const movement: Movement = { ingredient: base.ingredient, warehouse: base.warehouse, lineId: lineId(base.itemId), quantity: item?.quantity ?? 1,
        cycle: (previous?.cycle ?? -1) + 1, change: diff.negated(),
        comment: (diff.gt(0) ? 'Упаковка' : 'Возврат упаковки') + (item ? ': ' + item.dishNameSnapshot + ' × ' + item.quantity : ' заказа'),
        snapshot: { kind: 'packaging', reason: !item ? 'order' : item.packed ? 'packed' : 'takeaway', amount: diff.abs().toString(),
          warehouseId: base.warehouse?.id ?? null } };
      if (diff.gt(0)) sales.push(movement);
      else {
        // Возврат — по себестоимости, с которой упаковку списали.
        if (previous?.soldQuantity.gt(0)) {
          movement.cost = previous.soldValue.div(previous.soldQuantity);
          movement.costKnown = previous.costKnown;
        }
        returns.push(movement);
      }
    }
    await this.syncPackagingCharges(tx, orderId, order, [...targets.values()]);
    if (!sales.length && !returns.length) return [];
    await lockIngredients(tx, [...sales, ...returns].map((row) => row.ingredient.id));
    await this.post(tx, orderId, returns, 'return');
    return this.post(tx, orderId, sales, 'sale');
  }

  /**
   * «Включать в цену»: платная упаковка идёт в чек отдельными строками и в итог (packagingFee внутри finalAmount).
   * Оплаченный чек не трогаем — упаковка после оплаты только списывается со склада.
   * Заказ Atlas клиент оплатил в Atlas по его цене: упаковка в нём только списывается, в сумму не входит.
   */
  private async syncPackagingCharges(tx: Prisma.TransactionClient, orderId: string,
    order: { status: string; paymentStatus: string; packagingFee: Prisma.Decimal; externalOrderId?: string | null },
    targets: { ingredient: Ingredient; amount: Prisma.Decimal }[]) {
    if (order.status === 'paid' || order.paymentStatus === 'paid' || order.paymentStatus === 'refunded') return;
    // Without the internet the till did not know the price of the packaging, and the guest has paid what it counted.
    if (offlineWork()?.paid) return;
    if (isAtlasOrder(order)) targets = [];
    const lines = new Map<string, { ingredientId: string; name: string; quantity: Prisma.Decimal; price: Prisma.Decimal }>();
    for (const { ingredient, amount } of targets) {
      if (ingredient.chargePrice == null) continue;
      const quantity = ingredient.unitType === 'count' ? amount.toDecimalPlaces(0, Prisma.Decimal.ROUND_UP)
        : new Prisma.Decimal(fromBase(Number(amount), normalizeUnit(ingredient.displayUnit))).toDecimalPlaces(3);
      if (quantity.lte(0)) continue;
      const line = lines.get(ingredient.id) ?? { ingredientId: ingredient.id, name: ingredient.name, quantity: new Prisma.Decimal(0), price: ingredient.chargePrice };
      line.quantity = line.quantity.add(quantity);
      lines.set(ingredient.id, line);
    }
    const charges = [...lines.values()].sort((a, b) => a.name.localeCompare(b.name, 'ru')).map((line) => ({
      ingredientId: line.ingredientId, name: line.name, quantity: line.quantity.toString(), price: line.price.toFixed(2),
      amount: line.quantity.mul(line.price).toDecimalPlaces(2).toFixed(2) }));
    const fee = charges.reduce((sum, line) => sum.add(line.amount), new Prisma.Decimal(0));
    const delta = fee.sub(order.packagingFee);
    await tx.order.update({ where: { id: orderId }, data: {
      packagingFee: fee, packagingCharges: charges.length ? charges : Prisma.DbNull,
      ...(delta.isZero() ? {} : { finalAmount: { increment: delta } }),
    } });
  }

  /** Активные упаковки кафе — варианты для кнопки «Упаковать». */
  packagingOptions(db: Prisma.TransactionClient) {
    const cafeId = getCafeId();
    return db.ingredient.findMany({
      where: { kind: 'packaging', isActive: true, ...(cafeId ? { cafeId } : {}) },
      select: { id: true, name: true, displayUnit: true, unitType: true, leftoverPacking: true, orderPacking: true },
      orderBy: { name: 'asc' },
    });
  }

  /** Упаковки «на каждый заказ» доставки/самовывоза (например, пакет), в базовых единицах. */
  async orderPackagingDefaults(db: Prisma.TransactionClient): Promise<PackagingChoice[]> {
    const cafeId = getCafeId();
    const rows = await db.ingredient.findMany({ where: { kind: 'packaging', isActive: true, orderPacking: { gt: 0 }, ...(cafeId ? { cafeId } : {}) },
      select: { id: true, orderPacking: true } });
    return rows.map((row) => ({ ingredientId: row.id, amount: String(row.orderPacking) }));
  }

  /** Упаковки из техкарты блюда на заданное количество порций, в базовых единицах. */
  async recipePackaging(db: Prisma.TransactionClient, item: { dishId: string | null; dishVariantId: string | null; quantity: number }) {
    if (!item.dishId) return [];
    const dish = await db.dish.findUnique({ where: { id: item.dishId },
      include: { variants: true, recipeItems: { include: { ingredient: { select: { id: true, kind: true, isActive: true } } } } } });
    if (!dish) return [];
    const variant = item.dishVariantId ? dish.variants.find((value) => value.id === item.dishVariantId) ?? null : null;
    const amounts = new Map<string, Prisma.Decimal>();
    for (const row of recipeRowsForVariant(dish.recipeItems, variant)) {
      if (row.ingredient.kind !== 'packaging') continue;
      const amount = recipeAmount(row, variant?.recipeMetadata == null ? item.dishVariantId : undefined).mul(item.quantity);
      amounts.set(row.ingredientId, (amounts.get(row.ingredientId) ?? new Prisma.Decimal(0)).add(amount));
    }
    return [...amounts].map(([ingredientId, amount]) => ({ ingredientId, amount }));
  }

  private aggregate(plan: Movement[]) {
    const grouped = new Map<string, Movement>();
    for (const row of plan) {
      const key = [row.lineId, row.ingredient.id, warehouseKey(row.warehouse), row.cycle].join(':');
      const previous = grouped.get(key);
      if (previous) {
        previous.change = previous.change.add(row.change);
        const existing = previous.snapshot as { parts?: Prisma.InputJsonValue[] };
        previous.snapshot = { parts: [...(existing.parts ?? [previous.snapshot!]), row.snapshot!] };
      } else grouped.set(key, { ...row });
    }
    return [...grouped.values()];
  }

  private async lockOrderStock(tx: Prisma.TransactionClient, orderId: string) {
    await lockOrderStock(tx, orderId);
  }

  private async post(tx: Prisma.TransactionClient, orderId: string, plan: Movement[], type: 'sale' | 'return') {
    if (!plan.length) return [];
    const fresh = await tx.ingredient.findMany({ where: { id: { in: [...new Set(plan.map((row) => row.ingredient.id))] } } });
    const ingredients = new Map(fresh.map((ingredient) => [ingredient.id, ingredient]));
    const grouped = new Map<string, Movement[]>();
    for (const row of plan) {
      const key = warehouseKey(row.warehouse) + ':' + row.ingredient.id;
      grouped.set(key, [...(grouped.get(key) ?? []), row]);
    }
    const warnings: IngredientStockWarning[] = [];
    for (const rows of grouped.values()) {
      const { warehouse, ingredient } = rows[0];
      const current = ingredients.get(ingredient.id);
      if (!current) throw new BadRequestException('Позиция склада не найдена');
      const balance = await getWarehouseBalance(tx, warehouse, current);
      const total = rows.reduce((sum, row) => sum.add(row.change), new Prisma.Decimal(0));
      if (type === 'sale' && balance.stock.add(total).isNegative()) {
        const unit = ingredient.displayUnit as UnitCode;
        const display = (amount: Prisma.Decimal) => Math.round(fromBase(Number(amount), unit) * 1000) / 1000;
        warnings.push({ kind: 'shortage', ingredientId: ingredient.id, ingredient: ingredient.name, warehouseId: warehouse?.id ?? null,
          warehouseName: warehouse?.name, unit: unitLabel(unit), needed: display(total.abs()), available: display(balance.stock), missing: display(balance.stock.add(total).abs()) });
      }
    }
    const settings = warnings.length ? await tx.settings.findFirst({ select: { allowNegativeIngredientStock: true } }) : null;
    // Sold without the internet: the food is gone whatever the stock says, and the balance has to show it.
    const allowNegative = settings?.allowNegativeIngredientStock === true || !!offlineWork();
    if (warnings.length && !allowNegative) throw new BadRequestException({ message: 'Недостаточно сырья', shortages: warnings });
    for (const row of plan) await postStockMovement(tx, {
      ingredientId: row.ingredient.id, warehouse: row.warehouse, change: row.change, cost: row.cost, costKnown: row.costKnown,
      valuation: type === 'return' ? 'average' : 'preserve', allowNegative: type === 'return' || allowNegative,
      movement: { orderItemId: row.lineId, saleQuantity: row.quantity, saleCycle: row.cycle,
        saleLineId: row.sourceLineId, type, sourceType: 'order', sourceId: orderId, comment: row.comment, recipeSnapshot: row.snapshot },
    });
    return warnings;
  }
}
