import { Prisma } from '@prisma/client';

type LegacyReturn = { id: string; orderItemId: string | null };

// Earlier movements only recorded stock amounts. Recover the number of portions
// from the cancelled order line or the approved refund that generated the row.
export async function legacyReturnPortions(tx: Prisma.TransactionClient, orderId: string, rows: LegacyReturn[]) {
  const portions = new Map<string, number>();
  if (!rows.length) return portions;
  const keys = [...new Set(rows.flatMap(({ orderItemId }) => orderItemId?.split(':')[0] ?? []))];
  const [items, refunds] = await Promise.all([
    tx.orderItem.findMany({ where: { orderId, id: { in: keys }, status: { in: ['cancelled', 'rejected'] } }, select: { id: true, quantity: true } }),
    tx.orderRefund.findMany({ where: { orderId, id: { in: keys }, status: 'approved' }, select: { id: true, items: true } }),
  ]);
  const byItem = new Map(items.map((item) => [item.id, item.quantity]));
  const byRefund = new Map(refunds.map((refund) => [refund.id, refund.items]));
  for (const row of rows) {
    const [sourceId, itemId] = row.orderItemId?.split(':') ?? [];
    const entries = byRefund.get(sourceId);
    const item = Array.isArray(entries) ? entries.find((entry) => entry && typeof entry === 'object' && !Array.isArray(entry)
      && entry.itemId === itemId) as Prisma.JsonObject | undefined : undefined;
    const quantity = item?.quantity ?? byItem.get(sourceId);
    if (typeof quantity === 'number' && Number.isSafeInteger(quantity) && quantity > 0) portions.set(row.id, quantity);
  }
  return portions;
}
