import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { loadInputVatLedger, taxLane } from './input-vat-ledger';
import { calculateSaleTaxes } from '../settings/order-taxes';
import { getCafeId } from '../tenant/tenant-context';
import { recipeAmount, RecipeResolver, recipeStockAmount } from './recipe-resolution';
import { warehouseBalanceForRecipe } from './recipe-price-at-zero-stock';
import { measuredNetWeightForGross, processingStageResults, readProcessingStages, stagedNetAmount } from './recipe-processing';
import { assertUnitMatchesType, baseUnitForType, costUnitLabel, normalizeUnit, toBase, unitLabel, type UnitCode } from './units';
import { getWarehouseBalance, type WarehouseLocation } from './warehouse-location';

export type RecipeIngredient = Prisma.IngredientGetPayload<{}>;
export type RecipeCostRow = {
  id?: string;
  ingredientId: string;
  ingredient: RecipeIngredient;
  warehouseId: string | null;
  fromCommonWarehouse: boolean;
  amount: Prisma.Decimal;
  netAmount: Prisma.Decimal | null;
  measuredNetWeightGrams: Prisma.Decimal | null;
  amountUnit: string;
  lossPercent: Prisma.Decimal;
  processingMethod: string | null;
  processingStages?: Prisma.JsonValue | null;
  processingBasis?: string | null;
  variantAmounts: Prisma.JsonValue | null;
};

const zero = new Prisma.Decimal(0);
const hundred = new Prisma.Decimal(100);
export const emptyCalculation = () => ({ cost: zero, netInputCost: zero, inputTaxKnown: true, packaging: zero, missing: new Set<string>(), inactive: new Set<string>() });
type Valuation = ReturnType<typeof emptyCalculation>;
type TaxRate = Parameters<typeof calculateSaleTaxes>[0][number]['rate'];
const roundMoney = (value: Prisma.Decimal) => value.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
const money = (value: Prisma.Decimal) => roundMoney(value).toNumber();
const quantity = (value: Prisma.Decimal, unit: UnitCode) => Number(value.div(toBase(1, unit)).toDecimalPlaces(6));

export function recipeMetrics(price: Prisma.Decimal | null, value: Valuation, configured: boolean, tax: TaxRate | null = null) {
  const costKnown = configured && value.missing.size === 0;
  const amount = price != null && tax ? calculateSaleTaxes([{ rate: tax, salesAmount: price }])[0]?.amount ?? zero : zero;
  const netPrice = price?.sub(amount) ?? null;
  const profit = netPrice?.sub(value.cost) ?? null;
  const positivePrice = price?.gt(0);
  const displayedPrice = price == null ? null : roundMoney(price);
  const displayedCost = costKnown ? roundMoney(value.cost) : null;
  const displayedProfit = displayedPrice != null && displayedCost != null ? displayedPrice.sub(amount).sub(displayedCost).toNumber() : null;
  return {
    price: displayedPrice?.toNumber() ?? null,
    foodCost: displayedCost?.toNumber() ?? null,
    foodCostExcludingVat: configured && value.inputTaxKnown ? money(value.netInputCost) : null,
    // Poster counts an unpriced item as 0; we show that sum too, but only next to the list of what it leaves out.
    partialFoodCost: configured && !costKnown ? money(value.cost) : null,
    ingredientCost: costKnown ? money(value.cost.sub(value.packaging)) : null,
    packagingCost: costKnown ? money(value.packaging) : null,
    taxAmount: price == null ? null : money(amount),
    profit: displayedProfit,
    markupPercent: costKnown && positivePrice && value.cost.gt(0) && profit != null ? money(profit.div(value.cost).mul(100)) : null,
    marginAmount: displayedProfit,
    marginPercent: costKnown && netPrice?.gt(0) && profit != null ? money(profit.div(netPrice).mul(100)) : null,
    foodCostPercent: costKnown && positivePrice ? money(value.cost.div(price!).mul(100)) : null,
    missingCosts: [...value.missing], inactiveIngredients: [...value.inactive], costKnown, accountingConfigured: configured,
  };
}

export function addRecipeValue(target: Valuation, value: Valuation, count = 1) {
  target.cost = target.cost.add(value.cost.mul(count));
  target.netInputCost = target.netInputCost.add(value.netInputCost.mul(count));
  target.inputTaxKnown &&= value.inputTaxKnown;
  target.packaging = target.packaging.add(value.packaging.mul(count));
  for (const name of value.missing) target.missing.add(name);
  for (const name of value.inactive) target.inactive.add(name);
}

/** Shares the sale resolver, while keeping an incomplete legacy recipe visible for correction. */
export class RecipeCalculator {
  private readonly resolver: RecipeResolver;
  private readonly balances = new Map<string, ReturnType<typeof getWarehouseBalance>>();
  private readonly inputTax = new Map<string, ReturnType<typeof loadInputVatLedger>>();
  private readonly ingredients = new Map<string, Promise<RecipeIngredient | null>>();

  private constructor(private readonly db: Prisma.TransactionClient, private readonly locations: Map<string, WarehouseLocation>,
    private readonly routes: Map<string, WarehouseLocation>, private readonly defaultName: string, readonly taxesEnabled: boolean) {
    this.resolver = new RecipeResolver(db, { allowInactive: true });
  }

  static async create(db: Prisma.TransactionClient) {
    const cafeId = getCafeId() ?? null;
    const [warehouses, routes, settings] = await Promise.all([
      cafeId ? db.warehouse.findMany({ where: { cafeId } }) : [],
      cafeId ? db.stationWarehouse.findMany({ where: { cafeId }, include: { warehouse: true } }) : [],
      db.settings.findFirst({ where: { cafeId }, select: { taxesEnabled: true } }),
    ]);
    const locations: WarehouseLocation[] = warehouses;
    return new RecipeCalculator(db, new Map(locations.map((row) => [row.id, row])),
      new Map(routes.map((row) => [row.stationId, row.warehouse])), locations.find((row) => row.isDefault)?.name ?? 'Основной склад',
      settings?.taxesEnabled === true);
  }

  stationWarehouseName(station: string) {
    return this.routes.get(station)?.name ?? this.defaultName;
  }

  private balance(ingredient: RecipeIngredient, warehouse: WarehouseLocation | null) {
    const key = JSON.stringify([ingredient.id, warehouse?.isDefault ? null : (warehouse?.id ?? null)]);
    const previous = this.balances.get(key);
    if (previous) return previous;
    const value = warehouseBalanceForRecipe(this.db, warehouse, ingredient);
    this.balances.set(key, value);
    return value;
  }

  private primeInputVat(ids: string[]) {
    const cafeId = getCafeId();
    const missing = [...new Set(ids)].filter((id) => !this.inputTax.has(id));
    if (!cafeId || !missing.length) return;
    const pending = loadInputVatLedger(this.db, cafeId, missing);
    for (const id of missing) this.inputTax.set(id, pending);
    return pending;
  }

  /** A recipe's cost follows its norm, as in Poster: the piece rounding of the ingredient card affects only the stock writeoff. */
  private async value(ingredient: RecipeIngredient, amount: Prisma.Decimal, warehouse: WarehouseLocation | null) {
    const result = emptyCalculation();
    if (!amount.gt(0)) return result;
    try {
      const parts = await this.resolver.expand(ingredient.id, amount, warehouse, { roundPieces: false });
      await this.primeInputVat(parts.map((part) => part.ingredient.id));
      for (const part of parts) {
        const balance = await this.balance(part.ingredient, part.warehouse);
        // A depleted stock keeps its last average. A positive, partially valued balance remains incomplete.
        const hasLastAverage = balance.stock.lte(0) && balance.avgCost.gt(0);
        if (!balance.valuationKnown && !hasLastAverage) result.missing.add(part.ingredient.name);
        if (!part.ingredient.isActive) result.inactive.add(part.ingredient.name);
        const tax = await this.inputTax.get(part.ingredient.id);
        const lane = tax?.lanes.get(taxLane(part.ingredient.id, part.warehouse?.isDefault ? 'default' : part.warehouse?.id ?? 'default'));
        if (lane?.lastNetPrice != null) result.netInputCost = result.netInputCost.add(part.amount.mul(lane.lastNetPrice));
        else result.inputTaxKnown = false;
        const cost = part.amount.mul(balance.avgCost);
        result.cost = result.cost.add(cost);
        if (part.ingredient.kind === 'consumable' || part.ingredient.kind === 'packaging') result.packaging = result.packaging.add(cost);
      }
    } catch (error) {
      if (!(error instanceof BadRequestException)) throw error;
      result.missing.add(ingredient.name);
      result.inputTaxKnown = false;
    }
    return result;
  }

  async composition(rows: readonly RecipeCostRow[], station: string, variantId?: string, portions = 1) {
    await this.primeInputVat(rows.filter((row) => !row.ingredient.isPrepared).map((row) => row.ingredientId));
    const value = emptyCalculation();
    const totalsByUnit = new Map<UnitCode, Prisma.Decimal>();
    let hasMeasuredWeight = false;
    let countFallback: Prisma.Decimal | null = zero;
    const items = [];
    for (const row of rows) {
      const ingredient = row.ingredient;
      const warehouse = row.warehouseId ? this.locations.get(row.warehouseId) : row.fromCommonWarehouse ? null : this.routes.get(station) ?? null;
      const baseUnit = baseUnitForType(ingredient.unitType);
      let unit = baseUnit;
      let invalidUnit = false;
      try {
        const savedUnit = normalizeUnit(row.amountUnit);
        assertUnitMatchesType(savedUnit, ingredient.unitType);
        unit = savedUnit;
      } catch (error) {
        if (!(error instanceof BadRequestException)) throw error;
        invalidUnit = true;
      }
      let amount = row.amount;
      let invalidVariant = false;
      try { amount = recipeAmount(row, variantId).mul(portions); } catch (error) {
        if (!(error instanceof BadRequestException)) throw error;
        invalidVariant = true;
      }
      const stages = readProcessingStages(row.processingStages);
      const configuredNet = () => stages.length ? stagedNetAmount(stages, amount) : amount.mul(hundred.sub(row.lossPercent)).div(hundred).toDecimalPlaces(3);
      let net: Prisma.Decimal | null = zero;
      if (amount.gt(0)) {
        if (amount.eq(row.amount)) net = row.netAmount;
        else if (stages.length && row.processingBasis !== 'manual') net = configuredNet();
        else if (row.netAmount != null && row.amount.gt(0)) net = amount.mul(row.netAmount).div(row.amount).toDecimalPlaces(3);
        else net = configuredNet();
      }
      const yieldAmount = net ?? configuredNet();
      const pieceWeight = ingredient.unitType === 'count' ? ingredient.pieceWeightGrams : null;
      const manualWeight = ingredient.unitType === 'mass' ? null : row.measuredNetWeightGrams;
      const measured = measuredNetWeightForGross(manualWeight, row.amount, amount);
      const netWeight = measured ?? pieceWeight?.mul(yieldAmount) ?? null;
      // A bottle or a pack without a weight still has a volume: 0,1 of a 500 ml bottle goes into the output as 50 ml.
      const pieceVolume = ingredient.unitType === 'count' ? ingredient.pieceVolumeMl : null;
      const netVolume = netWeight == null ? pieceVolume?.mul(yieldAmount) ?? null : null;
      const outputUnit = netWeight != null ? 'g' : netVolume != null ? 'ml' : baseUnit;
      const outputAmount = netWeight ?? netVolume ?? yieldAmount;
      if (ingredient.kind !== 'consumable' && ingredient.kind !== 'packaging' && measured != null && amount.gt(0)) hasMeasuredWeight = true;
      if (outputAmount.gt(0) && ingredient.kind !== 'consumable' && ingredient.kind !== 'packaging') {
        totalsByUnit.set(outputUnit, (totalsByUnit.get(outputUnit) ?? zero).add(outputAmount));
        // When every row is a piece and some weights are missing, the pieces still add up.
        if (countFallback != null) countFallback = baseUnit === 'pcs' && measured == null ? countFallback.add(yieldAmount) : null;
      }
      const rowValue = invalidVariant || (amount.gt(0) && (invalidUnit || row.warehouseId && !warehouse))
        ? { ...emptyCalculation(), inputTaxKnown: false, missing: new Set([ingredient.name]) }
        : await this.value(ingredient, amount, warehouse ?? null);
      addRecipeValue(value, rowValue);
      const balance = row.warehouseId && !warehouse ? null : await this.balance(ingredient, warehouse ?? null);
      const costKnown = rowValue.missing.size === 0;
      const stockAmount = recipeStockAmount(amount, ingredient.roundPieceWriteoff);
      const unitCost = !costKnown ? null : amount.gt(0) ? rowValue.cost.div(amount) : balance?.valuationKnown ? balance.avgCost : null;
      items.push({ id: row.id, ingredientId: row.ingredientId, fromCommonWarehouse: row.fromCommonWarehouse,
        warehouseId: row.warehouseId, warehouseName: row.warehouseId && !warehouse ? null : warehouse?.name ?? this.defaultName,
        isPrepared: ingredient.isPrepared, preparationMode: ingredient.preparationMode, name: ingredient.name, unit: unitLabel(unit),
        amountUnit: unit, unitType: ingredient.unitType, ingredientDisplayUnit: ingredient.displayUnit, amount: quantity(amount, unit),
        baseAmount: quantity(row.amount, unit), netAmount: net == null ? null : quantity(net, unit), lossPercent: Number(row.lossPercent),
        pieceWeightGrams: pieceWeight == null ? null : Number(pieceWeight),
        pieceVolumeMl: pieceVolume == null ? null : Number(pieceVolume),
        roundPieceWriteoff: ingredient.roundPieceWriteoff, stockWriteoffAmount: quantity(stockAmount, unit),
        measuredNetWeightGrams: manualWeight == null ? null : quantity(manualWeight, 'g'),
        netWeightGrams: netWeight == null ? null : quantity(netWeight, 'g'),
        processingMethod: row.processingMethod, processingStages: stages, processingBasis: row.processingBasis ?? null,
        processingStageResults: processingStageResults(stages, amount, unit), variantAmounts: Object.fromEntries(
          Object.entries((row.variantAmounts ?? {}) as Record<string, unknown>).flatMap(([id, amount]) => {
            if (!(typeof amount === 'number' || typeof amount === 'string' && amount.trim()) || !Number.isFinite(Number(amount)) || Number(amount) < 0) return [];
            return [[id, quantity(new Prisma.Decimal(amount), unit)]];
          })),
        costKnown, avgCost: unitCost == null ? null : Number(unitCost.mul(toBase(1, unit)).toDecimalPlaces(8)),
        costUnitLabel: costUnitLabel(unit), lineCostExcludingVat: rowValue.inputTaxKnown ? money(rowValue.netInputCost) : null,
        lineCost: costKnown ? money(rowValue.cost) : null, knownLineCost: money(rowValue.cost),
        lineCostForScaling: costKnown ? Number(rowValue.cost) : null,
        stock: balance ? quantity(balance.stock, unit) : null, isLow: !!balance && balance.stock.lte(ingredient.lowStockThreshold), isActive: ingredient.isActive });
    }
    const [one] = totalsByUnit;
    const output = totalsByUnit.size === 1 ? { amount: quantity(one[1], one[0]), unit: one[0] }
      : countFallback?.gt(0) ? { amount: quantity(countFallback, 'pcs'), unit: 'pcs' as const }
      : !totalsByUnit.size && hasMeasuredWeight ? { amount: 0, unit: 'g' as const } : null;
    // An exact output needs measured weights for liquids. Poster simply counts 1 ml as 1 g
    // (fries 140 g + oil 30 ml + sauce 40 g → 212 g); show that as an approximate output meanwhile.
    const approximateOutput = !output && totalsByUnit.size === 2 && totalsByUnit.has('g') && totalsByUnit.has('ml')
      ? { amount: quantity(totalsByUnit.get('g')!.add(totalsByUnit.get('ml')!), 'g'), unit: 'g' as const } : null;
    return { items, value, output, approximateOutput };
  }

  async direct(ingredientId: string, amount: Prisma.Decimal, station: string) {
    const warehouse = this.routes.get(station) ?? null;
    let record = this.ingredients.get(ingredientId);
    if (!record) {
      record = this.db.ingredient.findUnique({ where: { id: ingredientId } });
      this.ingredients.set(ingredientId, record);
    }
    const ingredient = await record;
    if (!ingredient) return { value: { ...emptyCalculation(), inputTaxKnown: false, missing: new Set(['Складская позиция недоступна']) }, stockItem: null };
    const unit = normalizeUnit(ingredient.displayUnit);
    const balance = await this.balance(ingredient, warehouse);
    return { value: await this.value(ingredient, amount, warehouse), emptyStock: balance.stock.isZero(), stockItem: { id: ingredient.id, name: ingredient.name,
      unit, amount: quantity(amount, unit), warehouseName: warehouse?.name ?? this.defaultName, kind: ingredient.kind } };
  }
}

export function recipeOutput(metadata: unknown, fallback: { amount: number; unit: UnitCode } | null,
  rows: readonly Pick<RecipeCostRow, 'variantAmounts'>[] = [], variantId?: string) {
  if (variantId && rows.some(({ variantAmounts }) => variantAmounts && typeof variantAmounts === 'object'
    && !Array.isArray(variantAmounts) && Object.prototype.hasOwnProperty.call(variantAmounts, variantId))) return fallback;
  if (!metadata || typeof metadata !== 'object' || !('outputQuantity' in metadata) || !('outputUnit' in metadata)) return fallback;
  const { outputQuantity: amount, outputUnit: unit } = metadata;
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0 || typeof unit !== 'string') return fallback;
  try { return { amount, unit: normalizeUnit(unit) }; } catch (error) {
    if (!(error instanceof BadRequestException)) throw error;
    return fallback;
  }
}
