import type { StockDocument } from '@/services/api/stockDocuments';

export const STOCK_DOCUMENT_STATUS = {
  draft: 'Черновик', submitted: 'На утверждении', posted: 'Проведён', reopened: 'Открыта для редактирования', reversed: 'Сторнирован',
  deleted: 'Удалено',
} as const;

export const documentDisplayStatus = ({ status, reopenedAt, deletedAt }: Pick<StockDocument, 'status' | 'reopenedAt' | 'deletedAt'>): keyof typeof STOCK_DOCUMENT_STATUS =>
  deletedAt ? 'deleted' : status === 'draft' && reopenedAt ? 'reopened' : status;

export interface DocumentQuantityRow { ingredientId: string; value: string }

/** Empty is an uncounted selected position; zero is a real count. */
export function documentQuantity(value: string): number | null {
  return value.trim() === '' ? null : Number(value.trim().replace(',', '.'));
}

export function documentQuantities(rows: DocumentQuantityRow[], inventory: boolean) {
  const items = rows.map(({ ingredientId, value }) => ({ ingredientId, quantity: documentQuantity(value) }));
  const counted = items.filter((item) => item.quantity !== null).length;
  const valid = rows.every((row) => row.value.trim() === '' || (
    /^\d+(?:[.,]\d+)?$/.test(row.value.trim()) && Number.isFinite(documentQuantity(row.value)) &&
    (inventory ? documentQuantity(row.value)! >= 0 : documentQuantity(row.value)! > 0)
  ));
  return { items, counted, valid, canSubmit: valid && counted > 0 && counted === rows.length };
}

export function documentOperationDate(document: { countedAt?: string | null; effectiveAt?: string | null; postedAt?: string | null; createdAt: string }) {
  return document.countedAt ?? document.effectiveAt ?? document.postedAt ?? document.createdAt;
}

/** PWA stock-document-form documentQuantityError: an inventory count may be 0, other documents need a positive quantity. */
export function documentQuantityError(input: string, inventory: boolean, remaining?: number): string | undefined {
  if (!input.trim()) return inventory ? undefined : 'Введите количество больше нуля.';
  const quantity = documentQuantity(input);
  if (quantity === null || !/^\d+(?:[.,]\d+)?$/.test(input.trim()) || !Number.isFinite(quantity) || quantity < 0 || (!inventory && quantity === 0))
    return inventory ? 'Введите фактическое количество от 0 и выше.' : 'Введите количество больше нуля.';
  if (remaining !== undefined && quantity > remaining + 1e-8)
    return `Можно вернуть не больше ${remaining.toLocaleString('ru-RU', { maximumFractionDigits: 6 })}.`;
  return undefined;
}

export type InventoryCountFilter = '' | 'uncounted' | 'differences' | 'shortage' | 'surplus';
export interface InventoryCountValue { quantity: number | null; difference: number | null; value: number | null }

/**
 * Exact decimal arithmetic for counts and their money (the PWA uses decimal.js-light): a number is its shortest decimal
 * text, kept as an integer and a power of ten.
 */
type Decimal = { digits: bigint; places: number };
function decimal(value: number): Decimal {
  const [mantissa, exponent] = value.toExponential().split('e');
  const [whole, fraction = ''] = mantissa.split('.');
  return { digits: BigInt(whole + fraction), places: fraction.length - Number(exponent) };
}
const scaled = ({ digits, places }: Decimal, to: number) => digits * BigInt(10) ** BigInt(to - places);
function plus(a: Decimal, b: Decimal): Decimal {
  const places = Math.max(a.places, b.places);
  return { digits: scaled(a, places) + scaled(b, places), places };
}
const toNumber = ({ digits, places }: Decimal) => Number(`${digits}e${-places}`);

/** Quantities and unit costs keep their sub-cent values until a document or a group of differences is totalled. */
export const inventoryDifference = (counted: number, expected: number) => toNumber(plus(decimal(counted), decimal(-expected)));

export function inventoryLineValue(difference: number | null, unitCost: number | null) {
  if (difference === null || (difference !== 0 && unitCost === null)) return null;
  const [quantity, cost] = [decimal(difference), decimal(unitCost ?? 0)];
  return toNumber({ digits: quantity.digits * cost.digits, places: quantity.places + cost.places });
}

/** The counted rows' money, rounded once to tyiyns (halves away from zero); unknown when a difference has no cost. */
export function inventoryVarianceTotal(rows: InventoryCountValue[]) {
  let total: Decimal | null = null;
  for (const row of rows) {
    if (row.quantity === null) continue;
    if (row.difference === null || (row.value === null && row.difference !== 0)) return null;
    total = plus(total ?? { digits: BigInt(0), places: 0 }, decimal(row.value ?? 0));
  }
  if (!total) return null;
  if (total.places <= 2) return toNumber(total);
  const divisor = BigInt(10) ** BigInt(total.places - 2);
  const half = divisor / BigInt(2);
  return toNumber({ digits: (total.digits + (total.digits < BigInt(0) ? -half : half)) / divisor, places: 2 });
}

/** A line's money as counted, without rounding to tyiyns: «−4,1110848 с». */
export function inventoryLineMoney(value: number | null) {
  if (value === null) return '—';
  const sign = value > 0 ? '+' : value < 0 ? '−' : '';
  return sign + Math.abs(value).toLocaleString('ru-RU', { maximumFractionDigits: 11 }) + ' с';
}

/** PWA inventory-workflow: floating-point noise never counts as a discrepancy. */
export function inventoryCountMatches(row: InventoryCountValue, filter: InventoryCountFilter) {
  if (!filter) return true;
  if (filter === 'uncounted') return row.quantity === null;
  if (row.quantity === null || row.difference === null) return false;
  const roundedDifference = Math.round(Math.abs(row.difference) * 1_000_000) / 1_000_000;
  if (!roundedDifference) return false;
  if (filter === 'shortage') return row.difference < 0;
  if (filter === 'surplus') return row.difference > 0;
  return true;
}

export function inventoryCountSummary(rows: InventoryCountValue[]) {
  const shortage = rows.filter((row) => inventoryCountMatches(row, 'shortage'));
  const surplus = rows.filter((row) => inventoryCountMatches(row, 'surplus'));
  const sum = (items: InventoryCountValue[]) => {
    const value = items.length ? inventoryVarianceTotal(items) : 0;
    return value === null ? null : Math.abs(value);
  };
  return { total: rows.length, counted: rows.filter((row) => row.quantity !== null).length,
    uncounted: rows.filter((row) => row.quantity === null).length, shortage: shortage.length, surplus: surplus.length,
    shortageValue: sum(shortage), surplusValue: sum(surplus) };
}

/** Keep small real discrepancies visible, while suppressing floating-point noise and negative zero. */
export function inventoryQuantity(value: number, unit: string, signed = false) {
  const rounded = Math.round(Math.abs(value) * 1_000_000) / 1_000_000;
  const sign = rounded === 0 ? '' : value < 0 ? '−' : signed ? '+' : '';
  return `${sign}${rounded.toLocaleString('ru-RU', { maximumFractionDigits: 6 })} ${unit}`;
}

/** PWA inventoryPostedVariance: the result of posted (and reopened) counts; unknown when one of them has no value. */
export function inventoryPostedVariance(rows: { status: string; reopenedAt?: string | null; varianceValue: number | null }[]) {
  let cents = 0;
  for (const row of rows) {
    if (row.status !== 'posted' && !(row.status === 'draft' && row.reopenedAt)) continue;
    if (row.varianceValue == null) return null;
    cents += Math.round(row.varianceValue * 100);
  }
  return cents / 100;
}

/** PWA SaleReturnDialog: «Вернуть» needs an amount above zero and a reason. */
export function saleReturnInput(amount: string, reason: string) {
  const quantity = Number(amount.replace(',', '.'));
  return Number.isFinite(quantity) && quantity > 0 && reason.trim() ? { quantity, reason: reason.trim() } : null;
}

/** PWA stock-document-format formatVariance with an injected money formatter. */
export function formatVariance(value: number | null, money: (value: number) => string) {
  if (value === null) return '—';
  const rounded = Math.round(Math.abs(value) * 100) / 100;
  const sign = rounded === 0 ? '' : value < 0 ? '−' : '+';
  return `${sign}${money(rounded)}`;
}

export function documentLabel(document: Pick<StockDocument, 'kind' | 'mode'>) {
  if (document.kind === 'transfer') return 'Перемещение';
  if (document.kind === 'supplier_return') return 'Возврат поставщику';
  if (document.kind === 'inventory') return document.mode === 'full' ? 'Полная инвентаризация' : 'Частичная инвентаризация';
  return 'Списание';
}

/** The draft's comparable values; untouched invalid text stays text so it is still recognised as a change. */
export function inventoryDraftValues(items: { ingredientId: string; input: string }[], reason: string, note: string, countedAt?: string | null) {
  return JSON.stringify({ items: items.map(({ ingredientId, input }) => [ingredientId,
    input.trim() && !Number.isFinite(documentQuantity(input) ?? NaN) ? input : documentQuantity(input)]),
  reason, note: note.trim(), countedAt: countedAt ?? null });
}
