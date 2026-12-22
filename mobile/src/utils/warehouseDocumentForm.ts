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
  const sum = (items: InventoryCountValue[]) => items.some((row) => row.value === null) ? null
    : Math.round(items.reduce((value, row) => value + Math.abs(row.value ?? 0), 0) * 100) / 100;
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

/** PWA stock-document-format formatVariance with an injected money formatter. */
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
