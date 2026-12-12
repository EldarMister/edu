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

function pieceStockSize(pieces: number, perPiece: number | null | undefined, small: string, large: string): string | null {
  if (perPiece == null || !Number.isFinite(perPiece) || perPiece <= 0 || !Number.isFinite(pieces)) return null;
  const total = Number((pieces * perPiece).toFixed(3));
  if (total === 0) return null;
  return Math.abs(total) >= 1000
    ? (total / 1000).toLocaleString('ru-RU', { maximumFractionDigits: 3 }) + ' ' + large
    : total.toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + ' ' + small;
}

/**
 * Stock as the warehouse sees it. Pieces drop the padding zeros (2,5 шт, not 2,50) and add their weight
 * or volume when the card knows them for one piece: «2,5 шт (1 кг)», «7 шт (3,5 л)». Weights and volumes keep balanceQuantity.
 */
export function stockQuantity(value: number, item: { unit: string; unitType?: UnitType; pieceWeightGrams?: number | null; pieceVolumeMl?: number | null },
  includeUnit = true): string {
  if (item.unitType !== 'count') return includeUnit ? balanceQuantity(value, item.unit, item.unitType) : balanceQuantity(value, '', item.unitType).trim();
  const pieces = value.toLocaleString('ru-RU', { maximumFractionDigits: 3 });
  const size = [pieceStockSize(value, item.pieceWeightGrams, 'г', 'кг'), pieceStockSize(value, item.pieceVolumeMl, 'мл', 'л')]
    .filter(Boolean).join(', ');
  return (includeUnit ? pieces + ' ' + item.unit : pieces) + (size ? ' (' + size + ')' : '');
}

export function balanceMoney(value: number): string {
  return value.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' с';
}
