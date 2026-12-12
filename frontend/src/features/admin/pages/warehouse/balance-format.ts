import type { UnitType } from './units';

// Display prices are rounded for readability; valuations use the base-unit cost.
export function balanceValue(item: { stockBase: number; avgCostBase: number | null; stockValue?: number | null }): number | null {
  if (item.stockValue !== undefined) return item.stockValue;
  if (item.stockBase === 0) return 0;
  if (item.avgCostBase == null) return null;
  return Math.round((item.stockBase * item.avgCostBase + Number.EPSILON) * 100) / 100;
}

export function balanceQuantity(value: number, unit: string, unitType?: UnitType, includeUnit = true): string {
  const isCount = unitType ? unitType === 'count' : ['шт', 'шт.', 'pcs'].includes(unit);
  const digits = isCount ? 2 : 3;
  const number = value.toLocaleString('ru-RU', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return includeUnit ? `${number} ${unit}` : number;
}

/** Weight of a stock counted in pieces: 2,5 pieces of 400 g → «1 кг», 1,5 → «600 г». */
export function pieceStockWeight(pieces: number, gramsPerPiece?: number | null): string | null {
  if (gramsPerPiece == null || !Number.isFinite(gramsPerPiece) || gramsPerPiece <= 0 || !Number.isFinite(pieces)) return null;
  const grams = Number((pieces * gramsPerPiece).toFixed(3));
  if (grams === 0) return null;
  return Math.abs(grams) >= 1000
    ? `${(grams / 1000).toLocaleString('ru-RU', { maximumFractionDigits: 3 })} кг`
    : `${grams.toLocaleString('ru-RU', { maximumFractionDigits: 1 })} г`;
}

/** Volume of a stock counted in pieces: 7 bottles of 500 ml → «3,5 л», 1 → «500 мл». */
export function pieceStockVolume(pieces: number, mlPerPiece?: number | null): string | null {
  if (mlPerPiece == null || !Number.isFinite(mlPerPiece) || mlPerPiece <= 0 || !Number.isFinite(pieces)) return null;
  const ml = Number((pieces * mlPerPiece).toFixed(3));
  if (ml === 0) return null;
  return Math.abs(ml) >= 1000
    ? `${(ml / 1000).toLocaleString('ru-RU', { maximumFractionDigits: 3 })} л`
    : `${ml.toLocaleString('ru-RU', { maximumFractionDigits: 1 })} мл`;
}

/**
 * Stock as the warehouse sees it. Pieces drop the padding zeros (2,5 шт, not 2,50) and add their weight
 * or volume when the card knows them for one piece: «2,5 шт (1 кг)», «7 шт (3,5 л)». Weights and volumes keep balanceQuantity.
 */
export function stockQuantity(value: number, item: { unit: string; unitType?: UnitType; pieceWeightGrams?: number | null; pieceVolumeMl?: number | null },
  includeUnit = true): string {
  if (item.unitType !== 'count') return balanceQuantity(value, item.unit, item.unitType, includeUnit);
  const pieces = value.toLocaleString('ru-RU', { maximumFractionDigits: 3 });
  const size = [pieceStockWeight(value, item.pieceWeightGrams), pieceStockVolume(value, item.pieceVolumeMl)].filter(Boolean).join(', ');
  return (includeUnit ? `${pieces} ${item.unit}` : pieces) + (size ? ` (${size})` : '');
}

export function balanceMoney(value: number): string {
  return `${value.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} с`;
}
