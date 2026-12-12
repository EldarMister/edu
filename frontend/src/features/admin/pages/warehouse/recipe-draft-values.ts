import type { Ingredient, ProcessingBasis, ProcessingStage, RecipeItem, RecipeRowInput } from './api';
import type { UnitCode, UnitType } from './units';

export function recipeQuantity(amount: number, unit: string) {
  return `${amount.toLocaleString('ru-RU', { maximumFractionDigits: 6 })} ${unit}`.trim();
}

export function supportsProcessing(unitType: Ingredient['unitType']) {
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
    const gross = net / retention;
    // Same precision as Poster shows: 14.117647 g → 14.118 g; small kg/l values keep their grams.
    return { amount: Number(gross.toFixed(Math.abs(gross) >= 1 ? 3 : 6)), netAmount: net };
  }
  if (basis === 'gross') return { amount: gross, netAmount: Number((gross * retention).toFixed(6)) };
  return { amount: gross, netAmount: net };
}

export const recipeWeight = (amount: number) => String(Number(amount.toFixed(Math.abs(amount) >= 1 ? 3 : 6)));

export function weightEditBasis(edited: 'gross' | 'net' | 'stages', fixedBasis?: ProcessingBasis) {
  return fixedBasis ?? (edited === 'gross' ? 'gross' : 'net');
}

export function preparationWeights(quantity: string, netAmount: string, retention: number,
  edited: 'gross' | 'net' | 'stages', fixedBasis?: ProcessingBasis) {
  const processingBasis = weightEditBasis(edited, fixedBasis);
  const amounts = processingQuantities(Number(quantity), Number(netAmount), processingBasis, retention);
  if (processingBasis === 'net') quantity = netAmount === '' ? '' : recipeWeight(amounts.amount);
  if (processingBasis === 'gross') netAmount = quantity === '' ? '' : recipeWeight(amounts.netAmount);
  return { quantity, netAmount, processingBasis };
}

export function parsePieceWeightGrams(input: string) {
  const typed = input.trim().replace(',', '.');
  if (!typed) return null;
  if (!/^(?:\d{1,11}(?:\.\d{1,3})?|\.\d{1,3})$/.test(typed)) return undefined;
  const grams = Number(typed);
  return grams >= 0.001 && grams <= 99_999_999_999.999 ? grams : undefined;
}

export const PIECE_SIZE_UNITS = [
  { value: 'g', label: 'г', factor: 1, volume: false },
  { value: 'kg', label: 'кг', factor: 1000, volume: false },
  { value: 'ml', label: 'мл', factor: 1, volume: true },
  { value: 'l', label: 'л', factor: 1000, volume: true },
] as const;
export type PieceSizeUnit = typeof PIECE_SIZE_UNITS[number]['value'];

/** How the card shows one piece's saved size: 500 мл, 1,5 л, 400 г, 2 кг. A weight wins when both are stored. */
export function pieceSizeField(item?: { pieceWeightGrams?: number | null; pieceVolumeMl?: number | null } | null) {
  const volume = item?.pieceWeightGrams == null && item?.pieceVolumeMl != null;
  const base = volume ? item!.pieceVolumeMl! : item?.pieceWeightGrams ?? null;
  const large = base != null && base >= 1000;
  const unit: PieceSizeUnit = volume ? (large ? 'l' : 'ml') : large ? 'kg' : 'g';
  return { text: base == null ? '' : String(large ? Number((base / 1000).toFixed(6)) : base).replace('.', ','), unit };
}

/**
 * One piece's size typed in the chosen unit, as the two fields the server keeps (grams or millilitres, the other cleared).
 * Empty clears both; undefined means the text is not a valid size.
 */
export function parsePieceSize(input: string, unit: PieceSizeUnit) {
  const { factor, volume } = PIECE_SIZE_UNITS.find(({ value }) => value === unit)!;
  const typed = input.trim().replace(',', '.');
  if (!typed) return { pieceWeightGrams: null, pieceVolumeMl: null };
  if (!/^(?:\d{1,11}(?:\.\d{1,6})?|\.\d{1,6})$/.test(typed)) return undefined;
  const base = Number((Number(typed) * factor).toFixed(6));
  if (Number(base.toFixed(3)) !== base || base < 0.001 || base > 99_999_999_999.999) return undefined;
  return volume ? { pieceWeightGrams: null, pieceVolumeMl: base } : { pieceWeightGrams: base, pieceVolumeMl: null };
}

export function pieceNetWeight(pieces: number | null | undefined, gramsPerPiece: number | null | undefined) {
  if (pieces == null || !Number.isFinite(pieces) || pieces < 0 || gramsPerPiece == null ||
      !Number.isFinite(gramsPerPiece) || gramsPerPiece <= 0) return null;
  return Number((pieces * gramsPerPiece).toFixed(6));
}

/**
 * Gross of a piece ingredient typed in grams: 200 г of a 400 g sausage is 0,5 шт.
 * The same goes for millilitres of a bottle or a pack: 50 мл of a 500 ml bottle is 0,1 шт.
 * The recipe stores, costs and writes off the pieces, to the 0,001 шт the server keeps (half up).
 */
export function piecesFromGrams(grams: number | null | undefined, gramsPerPiece: number | null | undefined) {
  if (grams == null || !Number.isFinite(grams) || grams < 0 || gramsPerPiece == null ||
      !Number.isFinite(gramsPerPiece) || gramsPerPiece <= 0) return null;
  return Math.round(Number((grams / gramsPerPiece * 1000).toFixed(6))) / 1000;
}

/** The grams shown for a gross kept in pieces: 0,5 шт × 400 г → 200 г. */
export function pieceGrossGrams(pieces: number | null | undefined, gramsPerPiece: number | null | undefined) {
  const grams = pieceNetWeight(pieces, gramsPerPiece);
  return grams == null ? null : Number(grams.toFixed(3));
}

/** Why a fractional piece norm writes off a whole piece while its cost stays fractional (as in Poster). */
export const PIECE_ROUNDING_HINT = 'В карточке ингредиента включено «Округлять»: со склада спишется целая штука, '
  + 'а себестоимость считается по норме. Для дробного списания выберите «Без округления».';

export function stockWriteoffQuantity(gross: number, unit: UnitCode, roundPieces = false) {
  if (!roundPieces || unit !== 'pcs' || gross <= 0) return gross;
  // A decimal production factor can produce 14.000000000000002 for exactly 14 pieces.
  return Math.ceil(Number(gross.toPrecision(15)));
}

export function validMeasuredNetWeight(grams: number) {
  return Number.isFinite(grams) && grams >= 0 && grams < 100_000_000_000 && Number(grams.toFixed(3)) === grams;
}

type YieldRow = {
  unitType: UnitType | null;
  unitFactor: number;
  netAmount: number | null;
  pieceWeightGrams?: number | null;
  pieceVolumeMl?: number | null;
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
    } else if (outputType === 'volume' && row.unitType === 'count') {
      // Pieces with a known volume (bottles, packs) add their millilitres to a liquid preparation.
      const millilitres = pieceNetWeight(row.netAmount, row.pieceVolumeMl);
      if (millilitres == null) return null;
      total += millilitres;
    } else return null;
  }
  return total;
}

export type RecipeDraftRow = Omit<RecipeRowInput, 'netAmount'> & {
  ingredientId: string;
  name: string;
  unit: UnitCode;
  unitType: Ingredient['unitType'];
  netAmount?: number | null;
  followWeightInput?: boolean;
};

export function recipeDraftRows(items: RecipeItem[], copying = false): RecipeDraftRow[] {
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

export function scaleRecipeDraftRows(rows: RecipeDraftRow[], fromPortions: number, toPortions: number): RecipeDraftRow[] {
  if (fromPortions === toPortions) return rows;

  function scale(amount: number, decimals: number) {
    if (!Number.isFinite(amount) || amount <= 0) return amount;
    // Round decimal quantities half up, as the API does when it stores a portion.
    const [mantissa, exponent = '0'] = String(amount).split('e');
    const [whole, fraction = ''] = mantissa.split('.');
    const places = decimals + Number(exponent) - fraction.length;
    const units = BigInt(whole + fraction) * 10n ** BigInt(Math.max(0, places));
    const divisor = BigInt(fromPortions) * 10n ** BigInt(Math.max(0, -places));
    const portionUnits = (2n * units + divisor) / (2n * divisor);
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
  return rows.map(({ name: _name, unitType: _type, followWeightInput: _follow, ...row }) => ({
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

export function netFromLoss(gross: number, loss: number) {
  return Number((gross * (1 - loss / 100)).toFixed(6));
}

export function grossFromLoss(net: number, loss: number, currentGross: number) {
  return loss < 100 ? Number((net / (1 - loss / 100)).toFixed(6)) : currentGross;
}

export function lossFromAmounts(gross: number, net: number) {
  return gross > 0 ? Number(Math.max(0, (1 - net / gross) * 100).toFixed(2)) : 0;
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
