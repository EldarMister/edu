import type { StockDocument } from './stock-documents-api';
import Decimal from 'decimal.js-light';
export interface InventoryScopeProduct {
  id: string;
  name: string;
  kind?: string;
  category?: string | null;
}

const INVENTORY_GROUPS = [
  { id: 'ingredients', name: 'Ингредиенты' },
  { id: 'prepared', name: 'Полуфабрикаты и заготовленные блюда' },
  { id: 'goods', name: 'Товары' },
] as const;

export function inventoryScopeGroups<T extends InventoryScopeProduct>(products: T[], search = '') {
  const query = search.trim().toLocaleLowerCase('ru');
  return INVENTORY_GROUPS.map((group) => {
    const items = products.filter((item) => {
      const id = item.kind === 'goods' || item.kind === 'beverage' ? 'goods'
        : item.kind === 'preparation' || item.kind === 'prepared_dish' ? 'prepared' : 'ingredients';
      return id === group.id && (!query || `${item.name} ${item.category ?? ''}`.toLocaleLowerCase('ru').includes(query));
    }).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
    const categories = [...new Set(items.map((item) => item.category?.trim() || 'Без категории'))].sort((a, b) => a.localeCompare(b, 'ru'));
    return { ...group, items, categories: categories.map((name) => ({ name, items: items.filter((item) => (item.category?.trim() || 'Без категории') === name) })) };
  });
}

/** Toggle only the indicated scope. Other selections survive searches and collapsed branches. */
export function toggleInventoryScope(selected: string[], ids: string[], checked: boolean) {
  const changed = new Set(ids);
  return checked ? [...new Set([...selected, ...ids])] : selected.filter((id) => !changed.has(id));
}

/** Inventory quantities and unit costs are stored as decimals. Keep sub-cent
 * line values until the document or the selected variance group is totalled. */
export function inventoryDifference(counted: number, expected: number) {
  return new Decimal(counted).minus(expected).toNumber();
}

export function inventoryLineValue(difference: number | null, unitCost: number | null) {
  if (difference === null || (difference !== 0 && unitCost === null)) return null;
  return new Decimal(difference).times(unitCost ?? 0).toNumber();
}

export function inventoryVarianceTotal(rows: InventoryCountValue[]) {
  let total: Decimal | null = null;
  for (const row of rows) {
    if (row.quantity === null) continue;
    if (row.difference === null || (row.value === null && row.difference !== 0)) return null;
    total = (total ?? new Decimal(0)).plus(row.value ?? 0);
  }
  return total?.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber() ?? null;
}

export function inventoryPostedVariance(rows: Pick<StockDocument, 'status' | 'reopenedAt' | 'varianceValue'>[]) {
  let total = new Decimal(0);
  for (const row of rows) {
    if (row.status !== 'posted' && !(row.status === 'draft' && row.reopenedAt)) continue;
    if (row.varianceValue == null) return null;
    total = total.plus(row.varianceValue);
  }
  return total.toNumber();
}

const varianceNumber = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 11 });
export function inventoryLineMoney(value: number | null) {
  if (value === null) return '—';
  const sign = value > 0 ? '+' : value < 0 ? '−' : '';
  return sign + varianceNumber.format(Math.abs(value)) + ' с';
}

export type InventoryCountFilter = '' | 'uncounted' | 'differences' | 'shortage' | 'surplus';
export interface InventoryCountValue { quantity: number | null; difference: number | null; value: number | null }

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
