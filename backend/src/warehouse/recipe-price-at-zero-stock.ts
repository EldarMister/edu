import { Prisma } from '@prisma/client';
import { getCafeId } from '../tenant/tenant-context';
import { getWarehouseBalance, warehouseBalances, type WarehouseLocation } from './warehouse-location';

type Balance = Awaited<ReturnType<typeof getWarehouseBalance>>;
type ClosingPrice = { id: string; price: Prisma.Decimal | null };

// A physical zero has no inventory value. For recipe estimates only, an exhausted
// fully priced balance can still supply a last unit price, including a known zero.
async function recipePricesAtZeroStock(db: Prisma.TransactionClient,
  candidates: { id: string; balance: Balance & { stockValueKnown?: boolean } }[], warehouseKeys: string[]) {
  const exhausted = candidates.filter(({ balance }) => balance.stock.isZero() && !balance.valuationKnown && balance.stockValueKnown !== false);
  const prices = new Map<string, Prisma.Decimal | null>();
  if (!exhausted.length) return prices;
  for (const { id, balance } of exhausted) prices.set(id, balance.avgCost.gt(0) ? balance.avgCost : null);

  const cafeId = getCafeId() ?? null;
  const rows = await db.$queryRaw<ClosingPrice[]>`
    SELECT requested.id,
      CASE WHEN bool_and(last.type <> 'cancel' AND last.before_stock > 0 AND last.after_stock = 0 AND last.change < 0
                         AND last.before_valuation_known AND last.cost_known)
                 AND min(last.previous_price) = max(last.previous_price)
           THEN min(last.previous_price) END AS price
    FROM unnest(ARRAY[${Prisma.join(exhausted.map(({ id }) => id))}]::text[]) AS requested(id)
    CROSS JOIN LATERAL (
      SELECT type, before_stock, after_stock, change, before_valuation_known, cost_known,
             round(-(change * cost_at_moment + valuation_adjustment) / nullif(before_stock, 0), 8) AS previous_price
      FROM stock_movements
      WHERE ingredient_id = requested.id AND cafe_id IS NOT DISTINCT FROM ${cafeId}
        ${warehouseKeys.length ? Prisma.sql`AND warehouse_key IN (${Prisma.join(warehouseKeys)})` : Prisma.empty}
        AND (change <> 0 OR valuation_adjustment <> 0)
      ORDER BY created_at DESC, coalesce(recorded_at, created_at) DESC
      FETCH FIRST 1 ROW WITH TIES
    ) AS last
    GROUP BY requested.id`;
  // Legacy balances can carry a positive average without a journal. Once a matching
  // journal exists, use its evidence; equally recent conflicting prices stay unknown.
  for (const row of rows) prices.set(row.id, row.price);
  return prices;
}

export async function balancesWithRecipePrices(db: Prisma.TransactionClient, warehouses: WarehouseLocation[],
  ingredients: Parameters<typeof warehouseBalances>[2], leafIds: Set<string>) {
  const balances = await warehouseBalances(db, warehouses, ingredients);
  const exhausted = await recipePricesAtZeroStock(db, [...leafIds].flatMap((id) => {
    const balance = balances.get(id);
    return balance ? [{ id, balance }] : [];
  }), warehouses.map((warehouse) => warehouse.isDefault ? 'default' : warehouse.id));
  return new Map([...balances].map(([id, balance]) => [id, {
    ...balance, recipePrice: balance.valuationKnown ? balance.avgCost : exhausted.get(id) ?? null,
  }]));
}

export async function warehouseBalanceForRecipe(db: Prisma.TransactionClient, warehouse: WarehouseLocation | null,
  ingredient: Parameters<typeof getWarehouseBalance>[2]) {
  const balance = await getWarehouseBalance(db, warehouse, ingredient);
  // A partially priced positive balance can carry an average for ledger arithmetic.
  // The ingredient contributes no confirmed recipe cost until the whole balance is valued.
  if (balance.stock.gt(0) && !balance.valuationKnown) return { ...balance, avgCost: new Prisma.Decimal(0) };
  if (!balance.stock.isZero() || balance.valuationKnown) return balance;
  const key = !warehouse || warehouse.isDefault ? 'default' : warehouse.id;
  const prices = await recipePricesAtZeroStock(db, [{ id: ingredient.id, balance }], [key]);
  const price = prices.get(ingredient.id);
  return { ...balance, avgCost: price ?? new Prisma.Decimal(0), valuationKnown: price != null };
}
