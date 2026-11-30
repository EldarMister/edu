import type { UnitType } from '@/services/api/warehouseUnits';

/** The server stock value wins; never-supplied and empty stock is worth 0,00. */
export function balanceValue(item: { stock?: number; stockBase: number; avgCostBase: number | null; stockValue?: number | null }): number | null {
  if (item.stockValue !== undefined) return item.stockValue;
  if (item.stockBase === 0) return 0;
  if (item.avgCostBase == null) return null;
  return Math.round((item.stockBase * item.avgCostBase + Number.EPSILON) * 100) / 100;
}

export function balanceQuantity(value: number, unit: string, unitType?: UnitType): string {
  const digits = (unitType ? unitType === 'count' : ['шт', 'шт.', 'pcs'].includes(unit)) ? 2 : 3;
  return value.toLocaleString('ru-RU', { minimumFractionDigits: digits, maximumFractionDigits: digits }) + ' ' + unit;
}

export function balanceMoney(value: number): string {
  return value.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' с';
}
