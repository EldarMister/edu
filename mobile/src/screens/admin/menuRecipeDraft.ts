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
  followWeightInput?: boolean;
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

/**
 * Gross of a piece ingredient typed in grams or millilitres: 200 г of a 400 g sausage is 0,5 шт,
 * 50 мл of a 500 ml bottle is 0,1 шт. The recipe stores, costs and writes off the pieces, to 0,001 шт (half up).
 */
export function piecesFromGrams(grams: number | null | undefined, gramsPerPiece: number | null | undefined) {
  if (grams == null || !Number.isFinite(grams) || grams < 0 || gramsPerPiece == null ||
      !Number.isFinite(gramsPerPiece) || gramsPerPiece <= 0) return null;
  return Math.round(Number((grams / gramsPerPiece * 1000).toFixed(6))) / 1000;
}

/** The grams or millilitres shown for a gross kept in pieces: 0,5 шт × 400 г → 200 г. */
export function pieceGrossGrams(pieces: number | null | undefined, gramsPerPiece: number | null | undefined) {
  const grams = pieceNetWeight(pieces, gramsPerPiece);
  return grams == null ? null : Number(grams.toFixed(3));
}

export function pieceNetWeight(pieces: number | null | undefined, gramsPerPiece: number | null | undefined) {
  if (pieces == null || !Number.isFinite(pieces) || pieces < 0 || gramsPerPiece == null ||
      !Number.isFinite(gramsPerPiece) || gramsPerPiece <= 0) return null;
  return Number((pieces * gramsPerPiece).toFixed(6));
}

/** Why a fractional piece norm writes off a whole piece while its cost stays fractional (as in Poster). */
export const PIECE_ROUNDING_HINT = 'В карточке ингредиента включено «Округлять»: со склада спишется целая штука, '
  + 'а себестоимость считается по норме. Для дробного списания выберите «Без округления».';

export function stockWriteoffQuantity(gross: number, unit: UnitCode, roundPieces = false) {
  if (!roundPieces || unit !== 'pcs' || gross <= 0) return gross;
  return Math.ceil(Number(gross.toPrecision(15)));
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

export function validMeasuredNetWeight(grams: number) {
  return Number.isFinite(grams) && grams >= 0 && grams < 100_000_000_000 && Number(grams.toFixed(3)) === grams;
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

export type MenuCategoryRow = { id: string; name: string; depth: number; /** The category itself and the shown ones inside it. */ scope: string[] };

/** PWA menuCategoryTree: the categories that hold the `used` entries, with the categories above them — parents first, in the menu's own order. */
export function menuCategoryTree(categories: MenuCategory[], used: Iterable<string>): MenuCategoryRow[] {
  const byId = new Map(categories.map((category) => [category.id, category]));
  const parentOf = (category: MenuCategory) =>
    category.parentId && !category.parentId.startsWith('menu-root:') ? byId.get(category.parentId) : undefined;
  const shown = new Set<string>();
  for (const id of used) {
    for (let current = byId.get(id); current && !shown.has(current.id); current = parentOf(current)) shown.add(current.id);
  }
  const inside = new Map<string | undefined, MenuCategory[]>();
  for (const category of categories) {
    if (!shown.has(category.id)) continue;
    const parent = parentOf(category)?.id;
    inside.set(parent, [...(inside.get(parent) ?? []), category]);
  }
  const rows = (parent: string | undefined, depth: number): MenuCategoryRow[] => (inside.get(parent) ?? []).flatMap((category) => {
    const nested = rows(category.id, depth + 1);
    return [{ id: category.id, name: category.name, depth, scope: [category.id, ...nested.map(({ id }) => id)] }, ...nested];
  });
  return rows(undefined, 0);
}

/** PWA menuCategoryOf: the row whose categories are exactly the ones the list is filtered by. */
export function menuCategoryOf(rows: MenuCategoryRow[], filter: string[]) {
  const chosen = new Set(filter);
  return rows.find(({ scope }) => scope.length === chosen.size && scope.every((id) => chosen.has(id)))?.id;
}

export function partialCostHint(missing: readonly string[]) {
  return missing.length ? 'Без учёта: ' + missing.join(', ') : 'Посчитано не по всем позициям';
}

export const costPercent = (value: number) => value.toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + '%';

export type RecipeCostRow = { foodCost: number | null; foodCostExcludingVat?: number | null; partialFoodCost?: number | null;
  missingCosts: string[]; price: number; profit?: number | null; markupPercent: number | null };

/** PWA MenuPage: the cost without VAT, or the one accounting cost (the priced part of an incomplete card) without VAT. */
export const costExcludingVat = (row: RecipeCostRow) => row.foodCostExcludingVat ?? null;
export const accountingCost = (row: RecipeCostRow) => row.foodCost ?? row.partialFoodCost ?? null;

/** «—», a single value, a range or «По вариантам» across the variant rows of one dish. */
export function recipeMetric(rows: RecipeCostRow[] | undefined, metric: 'profit' | 'markupPercent', format: (value: number) => string) {
  if (!rows?.length) return '—';
  const values = rows.flatMap((row) => row[metric] == null ? [] : [row[metric] as number]);
  if (!values.length) return '—';
  if (values.length !== rows.length) return 'По вариантам';
  const min = Math.min(...values), max = Math.max(...values);
  return min === max ? format(min) : `${format(min)} – ${format(max)}`;
}

/** Like Poster, a card with unpriced items still shows the priced part — marked * with what it leaves out (PWA recipeCost). */
export function recipeCost(rows: RecipeCostRow[] | undefined, format: (value: number) => string,
  pick: (row: RecipeCostRow) => number | null = accountingCost, showPartial = true) {
  if (!rows?.length) return { label: '—', partial: null as null | string[] };
  const values = rows.flatMap((row) => { const value = pick(row); return value == null ? [] : [value]; });
  if (!values.length) return { label: '—', partial: null };
  if (values.length !== rows.length) return { label: 'По вариантам', partial: null };
  const min = Math.min(...values), max = Math.max(...values);
  const label = min === max ? format(min) : `${format(min)} – ${format(max)}`;
  const partial = showPartial ? rows.filter((row) => row.foodCost == null) : [];
  return { label, partial: partial.length ? [...new Set(partial.flatMap((row) => row.missingCosts))] : null };
}

/** The lowest known value across the variant rows of a dish, the key the PWA list sorts cost columns by. */
export function lowestValue<Row>(rows: readonly Row[] | undefined, pick: (row: Row) => number | null | undefined) {
  const values = (rows ?? []).flatMap((row) => { const value = pick(row); return value == null ? [] : [value]; });
  return values.length ? Math.min(...values) : null;
}

/** PWA byRecipeColumn: numbers or text in the direction asked, empty values last either way, then by name. */
export function compareRecipeValues(left: string | number | null, right: string | number | null, direction: 1 | -1,
  leftName: string, rightName: string) {
  const byName = leftName.localeCompare(rightName, 'ru');
  if (left == null || right == null) return left === right ? byName : left == null ? 1 : -1;
  const order = typeof left === 'number' && typeof right === 'number' ? left - right : String(left).localeCompare(String(right), 'ru');
  return order * direction || byName;
}

/** Dish ids in requests of 30, the limit of /admin/warehouse/recipe-costs (PWA useMenuCostRows). */
export function costChunks(ids: readonly string[], size = 30) {
  const chunks: string[] = [];
  for (let index = 0; index < ids.length; index += size) chunks.push(ids.slice(index, index + size).join(','));
  return chunks;
}

/** Markup in percent as typed in the list: «250», «120,5», «300 %». Below −100% the price would turn negative. */
export function markupValue(draft: string): number | null {
  const normalized = draft.trim().replace(/\s*%$/, '').replace(',', '.');
  if (!/^-?\d{1,6}(?:\.\d{1,2})?$/.test(normalized)) return null;
  const value = Number(normalized);
  return value > -100 ? value : null;
}

/**
 * PWA markupCell: a single cost row with a known cost and a positive price can be repriced from a markup.
 * The sales tax inside the price is kept: price = cost × (1 + markup / 100) × (price / (cost + profit)).
 */
export function markupPricing(row: RecipeCostRow | null | undefined) {
  const cost = row?.foodCost;
  const netPrice = cost != null && row?.profit != null ? cost + row.profit : null;
  if (!row || row.markupPercent == null || !cost || !netPrice || netPrice <= 0 || !(row.price > 0)) return null;
  const withSaleTax = row.price / netPrice;
  return { markupPercent: row.markupPercent, price: (markup: number) => Math.round(cost * (1 + markup / 100) * withSaleTax * 100) / 100 };
}

// ---------- Order source rules (PWA menu-order-source-prices.ts) ----------
export type StoredSourceRule = { sourceId: string; visible: boolean; price: string | number | null };
export type StoredSourcePrice = { sourceId: string; price: string | number | null };
export type SourceRuleDraft = { visible: boolean; price: string | null };
export type RuleDrafts = Record<string, SourceRuleDraft>;
export type PriceDrafts = Record<string, string | null>;

export function ruleDrafts(rules: StoredSourceRule[] = []): RuleDrafts {
  return Object.fromEntries(rules.map(({ sourceId, price, visible }) => [sourceId, { price: price === null ? null : String(price), visible }]));
}

export function priceDrafts(prices: StoredSourcePrice[] = []): PriceDrafts {
  return Object.fromEntries(prices.map(({ sourceId, price }) => [sourceId, price === null ? null : String(price)]));
}

/** null keeps the main price; an emptied field means 0, as in the PWA. */
function sourcePrice(value: string | null) {
  return value === null ? null : value.trim() ? salePrice(value) : 0;
}

export function validSourcePrice(value: string | null) {
  return value === null || !value.trim() || salePrice(value) !== null;
}

/** Only the sources whose visibility or price changed go to the server. */
export function changedSourceRules(draft: RuleDrafts, initial: RuleDrafts) {
  return Object.entries(draft).flatMap(([sourceId, { price, visible }]) => {
    const old = initial[sourceId] ?? { visible: true, price: null };
    if (old.visible === visible && sourcePrice(old.price) === sourcePrice(price)) return [];
    return [{ sourceId, visible, price: sourcePrice(price) }];
  });
}

export function changedSourcePrices(draft: PriceDrafts, initial: PriceDrafts) {
  return Object.entries(draft).flatMap(([sourceId, value]) => {
    const price = sourcePrice(value);
    return price === sourcePrice(initial[sourceId] ?? null) ? [] : [{ sourceId, price }];
  });
}

/** PWA MenuEntryPage: whole minutes 0–32 767 and seconds 0–59 for «Время приготовления»; '' when valid. */
export function cookingTimeError(minutes: string, seconds: string) {
  const value = (text: string) => text.trim() ? Number(text) : 0;
  const m = value(minutes), s = value(seconds);
  if (!Number.isInteger(m) || m < 0 || m > 32767) return 'Введите целое количество минут от 0 до 32 767.';
  if (!Number.isInteger(s) || s < 0 || s > 59) return 'Введите целое количество секунд от 0 до 59.';
  return '';
}

/** PWA IngredientsTab lossText: only the methods that lose weight, named. */
export function ingredientLossText(item: { unitType?: string; processingLosses?: Partial<Record<string, number>> | null }) {
  if (item.unitType !== 'mass') return '';
  return PROCESSING_METHODS.filter(({ value }) => (item.processingLosses?.[value] ?? 0) > 0)
    .map(({ value, label }) => `${label} ${item.processingLosses![value]}%`).join(', ');
}
