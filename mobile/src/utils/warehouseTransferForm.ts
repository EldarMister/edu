import { ALL_UNITS, type UnitCode } from '@/services/api/warehouseUnits';
import type { StockDocumentItem } from '@/services/api/stockDocuments';

export interface TransferDraftRow {
  key: string;
  ingredientId: string;
  name: string;
  quantity: string;
  unit: UnitCode;
  /** Existing documents accept quantity in their saved unit, even after a catalogue unit change. */
  documentUnit: UnitCode;
}
export const transferUnit = (unit: string): UnitCode => ALL_UNITS.find((entry) => entry.code === unit || entry.label === unit)?.code ?? 'pcs';
export function transferDraftRows(items: StockDocumentItem[] = []): TransferDraftRow[] {
  return items.map((item) => ({ key: item.ingredientId, ingredientId: item.ingredientId, name: item.name,
    quantity: item.quantity == null ? '' : String(item.quantity), unit: transferUnit(item.unit), documentUnit: transferUnit(item.unit) }));
}
export function transferRowsInput(rows: TransferDraftRow[]) {
  const entered = rows.filter((row) => row.ingredientId || row.quantity.trim());
  const seen = new Set<string>();
  const items: { ingredientId: string; quantity: number }[] = [];
  /** What is wrong with each row, shown under its fields once the user has tried to save (PWA validationFor). */
  const errors = new Map<string, { product?: string; quantity?: string }>();
  for (const row of entered) {
    if (!row.ingredientId) { errors.set(row.key, { product: 'Выберите продукт.', ...(row.quantity.trim() ? {} : { quantity: 'Введите количество больше нуля.' }) }); continue; }
    if (seen.has(row.ingredientId)) { errors.set(row.key, { product: 'Продукт уже добавлен.' }); continue; }
    seen.add(row.ingredientId);
    const quantity = Number(row.quantity.trim().replace(',', '.'));
    const source = ALL_UNITS.find((unit) => unit.code === row.unit);
    const target = ALL_UNITS.find((unit) => unit.code === row.documentUnit);
    if (!/^\d+(?:[.,]\d+)?$/.test(row.quantity.trim()) || !Number.isFinite(quantity) || quantity <= 0 || !source || !target || source.type !== target.type) {
      errors.set(row.key, { quantity: 'Введите количество больше нуля.' });
      continue;
    }
    const base = quantity * source.factor;
    if (base < 0.0005 || base > 99_999_999_999.999) {
      errors.set(row.key, { quantity: 'Количество выходит за допустимый диапазон складского учёта.' });
      continue;
    }
    items.push({ ingredientId: row.ingredientId, quantity: Number((base / target.factor).toPrecision(15)) });
  }
  return { items, errors, count: entered.length, canPost: !errors.size && entered.length > 0 };
}
