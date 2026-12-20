// Port of PWA warehouse/preparation-composition.ts.
// A preparation's composition is edited with the tech card's rows (RecipeDraftFields).
// This file turns the saved preparation into those rows and back, and prices them without a server round trip.
import type { Ingredient, PreparationRecipe } from '@/services/api/warehouse';
import type { RecipePreview } from '@/services/api/menuWorkspace';
import { ALL_UNITS, unitTypeOf, type UnitCode, type UnitType } from '@/services/api/warehouseUnits';
import { displayedProcessingStages, netFromLoss, pieceNetWeight, preparationYieldBase, processingQuantities, processingRetention,
  recipeDraftPayload, stockWriteoffQuantity, supportsProcessing, type RecipeDraftRow } from './menuRecipeDraft';

type SavedItem = PreparationRecipe['items'][number];
type StockItem = Pick<Ingredient, 'name' | 'kind' | 'avgCostBase' | 'isPrepared' | 'preparationMode' | 'pieceWeightGrams' | 'pieceVolumeMl' | 'roundPieceWriteoff'>;
type VirtualCost = Pick<RecipePreview['items'][number], 'lineCost' | 'lineCostForScaling' | 'knownLineCost'>;

export function unitBaseFactor(unit: UnitCode) {
  return ALL_UNITS.find(({ code }) => code === unit)?.factor ?? 1;
}

export function preparationDraftRows(items: readonly SavedItem[]): RecipeDraftRow[] {
  return items.map((item) => {
    const unitType = unitTypeOf(item.unit);
    const mass = supportsProcessing(unitType);
    return {
      ingredientId: item.ingredientId,
      name: item.name,
      unitType,
      amount: item.quantity,
      unit: item.unit,
      netAmount: item.netAmount,
      ...(!mass && item.measuredNetWeightGrams !== undefined && { measuredNetWeightGrams: item.measuredNetWeightGrams }),
      lossPercent: item.lossPercent,
      processingMethod: item.processingMethod,
      processingStages: item.processingStages?.length ? item.processingStages : undefined,
      // Rows saved before the basis existed: a stored net was typed by hand, otherwise it follows the gross.
      processingBasis: item.processingBasis ?? (mass ? item.netAmount != null ? 'manual' as const : 'gross' as const : undefined),
    };
  });
}

/** The net the composition row shows: computed from gross and losses unless it was entered by hand. */
export function draftNetAmount(row: RecipeDraftRow) {
  const retention = processingRetention(displayedProcessingStages(row), row.lossPercent ?? 0);
  if (supportsProcessing(row.unitType)) {
    if (row.processingBasis === 'gross') return processingQuantities(row.amount, 0, 'gross', retention).netAmount;
    if (row.netAmount == null) return row.processingBasis ? null : Number((row.amount * retention).toFixed(6));
    return row.netAmount;
  }
  return row.netAmount ?? netFromLoss(row.amount, row.lossPercent ?? 0);
}

/**
 * Sum of the nets in the output's base unit (g or ml), or null when the rows cannot be added up.
 * Consumables and packaging do not go into the yield. A liquid without a weighed net counts 1 ml as 1 g, as in Poster;
 * so does a piece that has a volume but no weight (a bottle, a pack).
 */
export function preparationYield(outputType: UnitType, rows: readonly RecipeDraftRow[],
  ingredients: ReadonlyMap<string, Pick<Ingredient, 'kind' | 'pieceWeightGrams' | 'pieceVolumeMl'>>,
  savedWeights?: ReadonlyMap<string, number | null | undefined>) {
  return preparationYieldBase(outputType, rows.flatMap((row) => {
    const ingredient = ingredients.get(row.ingredientId);
    // The server also sends 'packaging', which the app's item kinds do not list.
    const kind: string | undefined = ingredient?.kind;
    if (kind === 'consumable' || kind === 'packaging') return [];
    const netAmount = draftNetAmount(row);
    const factor = unitBaseFactor(row.unit);
    const pieceMl = row.unitType === 'count' && !(ingredient?.pieceWeightGrams != null && ingredient.pieceWeightGrams > 0)
      ? pieceNetWeight(netAmount, ingredient?.pieceVolumeMl) : null;
    const liquid = row.unitType === 'volume' && netAmount != null ? Number((netAmount * factor).toFixed(3))
      : pieceMl != null ? Number(pieceMl.toFixed(3)) : undefined;
    return [{ unitType: row.unitType, unitFactor: factor, netAmount, pieceWeightGrams: ingredient?.pieceWeightGrams,
      pieceVolumeMl: ingredient?.pieceVolumeMl,
      measuredNetWeightGrams: row.measuredNetWeightGrams ?? savedWeights?.get(row.ingredientId) ?? liquid }];
  }));
}

/** A liquid whose weight was saved as «1 ml = 1 g» keeps that link when its gross changes. */
export function followLinkedVolume(previous: readonly RecipeDraftRow[], next: RecipeDraftRow[]): RecipeDraftRow[] {
  const before = new Map(previous.map((row) => [row.ingredientId, row]));
  return next.map((row) => {
    const old = before.get(row.ingredientId);
    if (!old || row.unitType !== 'volume' || old.measuredNetWeightGrams == null
      || row.measuredNetWeightGrams !== old.measuredNetWeightGrams) return row;
    const grams = (value: RecipeDraftRow) => Number((value.amount * unitBaseFactor(value.unit)).toFixed(3));
    return grams(old) === old.measuredNetWeightGrams && grams(row) !== grams(old)
      ? { ...row, measuredNetWeightGrams: grams(row) } : row;
  });
}

export function preparationPayloadItems(rows: readonly RecipeDraftRow[]) {
  return recipeDraftPayload(rows).map((row) => ({
    ingredientId: row.ingredientId,
    quantity: row.amount,
    unit: row.unit,
    netAmount: row.netAmount,
    ...(row.measuredNetWeightGrams !== undefined && { measuredNetWeightGrams: row.measuredNetWeightGrams }),
    lossPercent: row.lossPercent,
    processingMethod: row.processingStages?.length ? undefined : row.processingMethod ?? null,
    processingStages: row.processingStages,
    processingBasis: row.processingBasis,
  }));
}

const cents = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

/**
 * Costs of the draft in the shape the composition rows read.
 * Stock items are priced from their average cost at once; preparations without stock come from the server (`virtual`).
 */
export function preparationPreview(rows: readonly RecipeDraftRow[], ingredients: ReadonlyMap<string, StockItem>,
  virtual: ReadonlyMap<string, VirtualCost>, saved: ReadonlyMap<string, SavedItem>): RecipePreview {
  let known = 0;
  const missing: string[] = [];
  const items = rows.map((row) => {
    const ingredient = ingredients.get(row.ingredientId);
    const prior = saved.get(row.ingredientId);
    const base = row.amount * unitBaseFactor(row.unit);
    const unchanged = prior && prior.quantity * unitBaseFactor(prior.unit) === base ? prior : undefined;
    const calculated = ingredient?.isPrepared && ingredient.preparationMode === 'virtual' ? virtual.get(row.ingredientId) : undefined;
    let lineCost: number | null = null;
    if (row.amount > 0) {
      if (calculated) lineCost = calculated.lineCostForScaling ?? calculated.lineCost;
      else if (ingredient && !(ingredient.isPrepared && ingredient.preparationMode === 'virtual')) {
        // As in Poster the cost follows the norm; piece rounding changes only what the warehouse writes off.
        lineCost = ingredient.avgCostBase == null ? null : ingredient.avgCostBase * base;
      }
      lineCost ??= unchanged?.lineCost ?? null;
    }
    if (lineCost == null) {
      if (row.amount > 0) missing.push(row.name);
      known += calculated?.knownLineCost ?? unchanged?.knownLineCost ?? 0;
    } else known += lineCost;
    return {
      ingredientId: row.ingredientId,
      name: row.name,
      warehouseName: null,
      amount: row.amount,
      amountUnit: row.unit,
      stockWriteoffAmount: stockWriteoffQuantity(row.amount, row.unit, ingredient?.roundPieceWriteoff ?? prior?.roundPieceWriteoff),
      netAmount: draftNetAmount(row),
      pieceWeightGrams: ingredient?.pieceWeightGrams,
      pieceVolumeMl: ingredient?.pieceVolumeMl,
      avgCost: null,
      lineCost: lineCost == null ? null : cents(lineCost),
    };
  });
  const complete = rows.length > 0 && !missing.length;
  const total = complete ? cents(known) : null;
  return {
    items,
    accountingConfigured: rows.length > 0,
    foodCost: total,
    partialFoodCost: complete ? null : cents(known),
    missingCosts: missing,
    price: null,
    foodCostPercent: null,
    markupPercent: null,
    marginPercent: null,
    marginAmount: null,
    stockItem: null,
    output: null,
    compositionFoodCost: total,
    compositionPartialCost: complete || !rows.length ? null : cents(known),
    compositionCostForScaling: total,
    compositionMissingCosts: missing,
  };
}
