// Port of PWA warehouse/recipe-draft-values.ts, menu-sale-price.ts and lib/menu-category-scope.ts.
// Pure functions only: the menu entry editor, its composition rows and the list tests share them.
import type { UnitCode, UnitType } from '@/services/api/warehouseUnits';

export type ProcessingMethod = 'cleaning' | 'boiling' | 'frying' | 'stewing' | 'baking';
export type ProcessingBasis = 'gross' | 'net' | 'manual';
export type ProcessingStage = { method: ProcessingMethod; lossPercent: number };
export const PROCESSING_METHODS: { value: ProcessingMethod; label: string }[] = [
  { value: 'cleaning', label: 'Очистка' },
  { value: 'boiling', label: 'Варка' },
  { value: 'frying', label: 'Жарка' },
  { value: 'stewing', label: 'Тушение' },
  { value: 'baking', label: 'Запекание' },
];

export interface RecipeRowInput {
  processingStages?: ProcessingStage[] | null;
  processingBasis?: ProcessingBasis | null;
  processingMethod?: ProcessingMethod | null;
  amount: number;
  unit?: string;
  fromCommonWarehouse?: boolean;
  warehouseId?: string | null;
  netAmount?: number;
  measuredNetWeightGrams?: number | null;
  lossPercent?: number;
  variantAmounts?: Record<string, number>;
}

/** Saved recipe line as the API returns it (subset used by the editor). */
export interface SavedRecipeItem {
  ingredientId: string;
  name: string;
  unitType: UnitType;
  amount: number;
  amountUnit: UnitCode;
  netAmount?: number | null;
  measuredNetWeightGrams?: number | null;
  lossPercent?: number;
  processingMethod?: ProcessingMethod | null;
  processingStages?: ProcessingStage[] | null;
  processingBasis?: ProcessingBasis | null;
  variantAmounts?: Record<string, number>;
  fromCommonWarehouse?: boolean;
  warehouseId?: string | null;
}

export type RecipeDraftRow = Omit<RecipeRowInput, 'netAmount'> & {
  ingredientId: string;
  name: string;
  unit: UnitCode;
  unitType: UnitType;
  netAmount?: number | null;
};

export function recipeQuantity(amount: number, unit: string) {
  return `${amount.toLocaleString('ru-RU', { maximumFractionDigits: 6 })} ${unit}`.trim();
}

export function supportsProcessing(unitType: UnitType) {
  return unitType === 'mass';
}

export const MAX_PROCESSING_STAGES = 10;
export const MIN_STAGE_LOSS = -999.99;

export function displayedProcessingStages({ processingStages, processingMethod, lossPercent }: Pick<RecipeRowInput,
  'processingStages' | 'processingMethod' | 'lossPercent'>): ProcessingStage[] {
  if (processingStages?.length) return processingStages;
  return processingMethod ? [{ method: processingMethod, lossPercent: lossPercent ?? 0 }] : [];
}

export function processingRetention(stages: readonly ProcessingStage[], legacyLoss = 0) {
  return stages.length ? stages.reduce((remaining, stage) => remaining * (1 - stage.lossPercent / 100), 1)
    : 1 - legacyLoss / 100;
}

export function validProcessingStages(stages: readonly ProcessingStage[]) {
  return stages.length <= MAX_PROCESSING_STAGES && stages.every(({ lossPercent }) =>
    Number.isFinite(lossPercent) && lossPercent >= MIN_STAGE_LOSS && lossPercent <= 100);
}

export function processingQuantities(gross: number, net: number, basis: ProcessingBasis, retention: number) {
  if (basis === 'net' && retention > 0) {
    const value = net / retention;
    return { amount: Number(value.toFixed(Math.abs(value) >= 1 ? 3 : 6)), netAmount: net };
  }
  if (basis === 'gross') return { amount: gross, netAmount: Number((gross * retention).toFixed(6)) };
  return { amount: gross, netAmount: net };
}

export function recipeProcessingLabel(item: Pick<RecipeRowInput, 'processingStages' | 'processingMethod' | 'lossPercent'>) {
  return displayedProcessingStages(item)
    .map(({ method }) => PROCESSING_METHODS.find(({ value }) => value === method)?.label ?? method).join(' → ');
}

export function parsePieceWeightGrams(input: string) {
  const typed = input.trim().replace(',', '.');
  if (!typed) return null;
  if (!/^(?:\d{1,11}(?:\.\d{1,3})?|\.\d{1,3})$/.test(typed)) return undefined;
  const grams = Number(typed);
  return grams >= 0.001 && grams <= 99_999_999_999.999 ? grams : undefined;
}

export function pieceNetWeight(pieces: number | null | undefined, gramsPerPiece: number | null | undefined) {
  if (pieces == null || !Number.isFinite(pieces) || pieces < 0 || gramsPerPiece == null ||
      !Number.isFinite(gramsPerPiece) || gramsPerPiece <= 0) return null;
  return Number((pieces * gramsPerPiece).toFixed(6));
}

export function stockWriteoffQuantity(gross: number, unit: UnitCode, roundPieces = false) {
  if (!roundPieces || unit !== 'pcs' || gross <= 0) return gross;
  return Math.ceil(Number(gross.toPrecision(15)));
}

type YieldRow = {
  unitType: UnitType | null;
  unitFactor: number;
  netAmount: number | null;
  pieceWeightGrams?: number | null;
  measuredNetWeightGrams?: number | null;
};

export function preparationYieldBase(outputType: UnitType, rows: readonly YieldRow[]) {
  let total = 0;
  for (const row of rows) {
    if (outputType === 'mass' && (row.unitType === 'volume' || row.unitType === 'count') && row.measuredNetWeightGrams != null) {
      if (!validMeasuredNetWeight(row.measuredNetWeightGrams)) return null;
      total += row.measuredNetWeightGrams;
      continue;
    }
    if (row.netAmount == null || !Number.isFinite(row.netAmount) || row.netAmount < 0) return null;
    if (row.netAmount === 0) continue;
    if (row.unitType === outputType) total += row.netAmount * row.unitFactor;
    else if (outputType === 'mass' && row.unitType === 'count') {
      const grams = pieceNetWeight(row.netAmount, row.pieceWeightGrams);
      if (grams == null) return null;
      total += grams;
    } else return null;
  }
  return total;
}

export function validMeasuredNetWeight(grams: number) {
  return Number.isFinite(grams) && grams >= 0 && grams < 100_000_000_000 && Number(grams.toFixed(3)) === grams;
}

export function netFromLoss(gross: number, loss: number) {
  return Number((gross * (1 - loss / 100)).toFixed(6));
}

export function lossFromAmounts(gross: number, net: number) {
  return gross > 0 ? Number(Math.max(0, (1 - net / gross) * 100).toFixed(2)) : 0;
}

export function recipeDraftRows(items: SavedRecipeItem[], copying = false): RecipeDraftRow[] {
  return items.map((row) => {
    const copyNonMass = copying && !supportsProcessing(row.unitType);
    const net = copyNonMass ? row.netAmount ?? netFromLoss(row.amount, row.lossPercent ?? 0) : row.netAmount;
    return {
      ingredientId: row.ingredientId,
      name: row.name,
      unitType: row.unitType,
      amount: row.amount,
      unit: row.amountUnit,
      netAmount: net,
      ...(row.unitType !== 'mass' && row.measuredNetWeightGrams !== undefined && {
        measuredNetWeightGrams: row.measuredNetWeightGrams,
      }),
      lossPercent: copyNonMass ? undefined : row.lossPercent,
      processingMethod: copyNonMass ? undefined : row.processingMethod,
      processingStages: !copyNonMass && row.processingStages?.length ? row.processingStages : undefined,
      processingBasis: copyNonMass ? undefined : row.processingBasis,
      variantAmounts: row.variantAmounts,
      fromCommonWarehouse: row.fromCommonWarehouse,
      warehouseId: row.warehouseId,
    };
  });
}

/** Scales typed batch norms to another portion count, rounding half up like the API. */
export function scaleRecipeDraftRows(rows: RecipeDraftRow[], fromPortions: number, toPortions: number): RecipeDraftRow[] {
  if (fromPortions === toPortions) return rows;

  function scale(amount: number, decimals: number) {
    if (!Number.isFinite(amount) || amount <= 0) return amount;
    const [mantissa, exponent = '0'] = String(amount).split('e');
    const [whole, fraction = ''] = mantissa.split('.');
    const places = decimals + Number(exponent) - fraction.length;
    const units = BigInt(whole + fraction) * BigInt(10) ** BigInt(Math.max(0, places));
    const divisor = BigInt(fromPortions) * BigInt(10) ** BigInt(Math.max(0, -places));
    const portionUnits = (BigInt(2) * units + divisor) / (BigInt(2) * divisor);
    return Number(`${portionUnits * BigInt(toPortions)}e-${decimals}`);
  }

  return rows.map((row) => {
    const decimals = row.unit === 'kg' || row.unit === 'l' ? 6 : 3;
    const measured = row.measuredNetWeightGrams;
    return {
      ...row,
      amount: scale(row.amount, decimals),
      netAmount: row.netAmount == null ? row.netAmount : scale(row.netAmount, decimals),
      ...(measured != null && { measuredNetWeightGrams: scale(measured, 3) }),
      variantAmounts: row.variantAmounts && Object.fromEntries(
        Object.entries(row.variantAmounts).map(([id, amount]) => [id, scale(amount, decimals)]),
      ),
    };
  });
}

export function recipeDraftPayload(rows: readonly RecipeDraftRow[]) {
  return rows.map(({ name: _name, unitType: _type, ...row }) => ({
    ...row,
    netAmount: row.processingBasis === 'gross' ? undefined : row.netAmount,
    ...(row.processingStages?.length && { lossPercent: undefined, processingMethod: undefined }),
  }));
}

export function recipePreviewItems(rows: readonly RecipeDraftRow[], savedVariantIds: readonly string[], unsavedVariantKey?: string) {
  const savedIds = new Set(savedVariantIds);
  return recipeDraftPayload(rows).map((row) => {
    const amount = unsavedVariantKey ? row.variantAmounts?.[unsavedVariantKey] : undefined;
    const variantAmounts = Object.fromEntries(Object.entries(row.variantAmounts ?? {}).filter(([id]) => savedIds.has(id)));
    const netAmount = amount != null && row.netAmount != null && row.amount > 0
      ? Number((row.netAmount * amount / row.amount).toFixed(6)) : row.netAmount;
    const measured = row.measuredNetWeightGrams;
    return { ...row, amount: amount ?? row.amount, netAmount, variantAmounts,
      ...(measured != null && amount != null && row.amount > 0 && {
        measuredNetWeightGrams: Number((measured * amount / row.amount).toFixed(3)),
      }) };
  });
}

export function validRecipeRows(rows: readonly RecipeDraftRow[]) {
  return rows.every(({ amount, netAmount, measuredNetWeightGrams, lossPercent = 0, unitType, processingStages, processingBasis }) => {
    if (!Number.isFinite(amount) || amount <= 0 || (netAmount != null && (!Number.isFinite(netAmount) || netAmount < 0))) return false;
    if (measuredNetWeightGrams != null && (supportsProcessing(unitType) || !validMeasuredNetWeight(measuredNetWeightGrams))) return false;
    if (!supportsProcessing(unitType)) return (netAmount ?? 0) <= amount && lossPercent >= 0 && lossPercent <= 100
      && (lossPercent < 100 || (netAmount ?? 0) === 0);
    if ((processingStages == null && (!Number.isFinite(lossPercent) || lossPercent < -1e16 || lossPercent > 100)) ||
      !validProcessingStages(processingStages ?? [])) return false;
    if (processingBasis === 'net') return (netAmount ?? 0) > 0 && processingRetention(processingStages ?? [], lossPercent) > 0;
    if (processingBasis === 'manual') return netAmount != null;
    if (processingBasis == null && processingStages == null && lossPercent >= 0 && (netAmount ?? 0) > amount) return false;
    return processingBasis === 'gross' || lossPercent < 100 || (netAmount ?? 0) === 0;
  });
}

/** Sale price with at most two decimals (PWA menu-sale-price.ts). */
export function salePrice(value: string): number | null {
  const normalized = value.trim().replace(',', '.').replace(/^0+(?=\d)/, '');
  if (!/^(?:\d{1,8}(?:\.\d{1,2})?|\.\d{1,2})$/.test(normalized)) return null;
  return Number(normalized);
}

type MenuCategory = { id: string; name: string; parentId?: string | null };

/** Nested category labels «Напитки / Холодные»; the hidden «menu-root:» row is the main screen. */
export function menuCategoryOptions(categories: MenuCategory[], { excludeId, includeMain = false }: {
  excludeId?: string; includeMain?: boolean;
} = {}) {
  const byId = new Map(categories.map((category) => [category.id, category]));
  return categories.flatMap((category) => {
    if (category.id.startsWith('menu-root:')) return includeMain ? [{ value: category.id, label: category.name }] : [];
    const path: string[] = [];
    const visited = new Set<string>();
    let current: MenuCategory | undefined = category;
    while (current && !current.id.startsWith('menu-root:')) {
      if (current.id === excludeId || visited.has(current.id)) return [];
      visited.add(current.id);
      path.unshift(current.name);
      current = current.parentId ? byId.get(current.parentId) : undefined;
    }
    return [{ value: category.id, label: path.join(' / ') }];
  });
}

export function partialCostHint(missing: readonly string[]) {
  return missing.length ? 'Без учёта: ' + missing.join(', ') : 'Посчитано не по всем позициям';
}

export const costPercent = (value: number) => value.toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + '%';

type CostRow = { foodCost: number | null; partialFoodCost?: number | null; missingCosts: string[];
  markupPercent: number | null; foodCostPercent: number | null };

/** «—», a single value, a range or «По вариантам» across the variant rows of one dish. */
export function recipeMetric(rows: CostRow[] | undefined, metric: 'markupPercent' | 'foodCostPercent', format: (value: number) => string) {
  if (!rows?.length) return '—';
  const values = rows.flatMap((row) => row[metric] == null ? [] : [row[metric] as number]);
  if (!values.length) return '—';
  if (values.length !== rows.length) return 'По вариантам';
  const min = Math.min(...values), max = Math.max(...values);
  return min === max ? format(min) : `${format(min)} – ${format(max)}`;
}

/** Like Poster, an unpriced item still shows the priced part, marked partial. */
export function recipeCost(rows: CostRow[] | undefined, format: (value: number) => string) {
  if (!rows?.length) return { label: '—', partial: null as null | string[] };
  const values = rows.flatMap((row) => { const value = row.foodCost ?? row.partialFoodCost; return value == null ? [] : [value]; });
  if (!values.length) return { label: '—', partial: null };
  if (values.length !== rows.length) return { label: 'По вариантам', partial: null };
  const min = Math.min(...values), max = Math.max(...values);
  const label = min === max ? format(min) : `${format(min)} – ${format(max)}`;
  const partial = rows.filter((row) => row.foodCost == null);
  return { label, partial: partial.length ? [...new Set(partial.flatMap((row) => row.missingCosts))] : null };
}
