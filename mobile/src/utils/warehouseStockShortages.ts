import { ALL_UNITS } from '@/services/api/warehouseUnits';

type StockDemand = { ingredientId: string; quantity: number | null; unit: string };

function stockUnit(unit: string) {
  const code = unit.trim().replace(/\.$/, '');
  return ALL_UNITS.find((entry) => entry.code === code || entry.label === code);
}

export function documentStockShortages(catalog: readonly { id: string; name: string; unit: string; stockBase: number }[], demands: readonly StockDemand[]) {
  const items = new Map(catalog.map((item) => [item.id, item]));
  const needed = new Map<string, number>();
  for (const { ingredientId, quantity, unit } of demands) {
    const item = items.get(ingredientId);
    if (!item || quantity == null || !Number.isFinite(quantity) || quantity <= 0) continue;
    const definition = stockUnit(unit);
    if (!definition || definition.type !== stockUnit(item.unit)?.type) continue;
    needed.set(ingredientId, (needed.get(ingredientId) ?? 0) + quantity * definition.factor);
  }
  return [...needed].flatMap(([ingredientId, base]) => {
    const item = items.get(ingredientId)!;
    const deficit = base - item.stockBase;
    if (deficit < 0.0005) return [];
    const factor = stockUnit(item.unit)!.factor;
    return [{ ingredientId, name: item.name, unit: item.unit, available: item.stockBase / factor,
      requested: base / factor, deficit: deficit / factor }];
  });
}

/** PWA stock-document-form: a ledger cost per base unit expressed per document unit. */
export function documentUnitCost(unit: string, costBase: number | null | undefined): number | null {
  const definition = stockUnit(unit);
  return definition && costBase != null ? definition.factor * costBase : null;
}

export function documentQuantityFromBase(value: number, unit: string): number | undefined {
  const definition = stockUnit(unit);
  return definition ? value / definition.factor : undefined;
}

export function documentQuantityInUnit(value: number, from: string, to: string): number | undefined {
  const source = stockUnit(from);
  const target = stockUnit(to);
  if (!source || !target || source.type !== target.type) return undefined;
  return value * source.factor / target.factor;
}

export function returnableQuantityInUnit(remainingBase: number, unit: string): number | undefined {
  return documentQuantityFromBase(Math.max(0, remainingBase), unit);
}
