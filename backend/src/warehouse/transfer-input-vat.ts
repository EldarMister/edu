import { Prisma } from '@prisma/client';
import { loadInputVatLedger } from './input-vat-ledger';

type Transfer = { id: string; kind: string; status: string; items: { ingredientId: string }[] };
export type TransferAmounts = { amountWithVat: number | null; amountWithoutVat: number | null };
const unknown: TransferAmounts = { amountWithVat: null, amountWithoutVat: null };

export async function transferInputVat(db: Prisma.TransactionClient, cafeId: string, documents: Transfer[]) {
  const posted = documents.filter((d) => d.kind === 'transfer' && (d.status === 'posted' || d.status === 'reversed'));
  const ids = new Set(posted.map((d) => d.id));
  const result = new Map<string, { totals: TransferAmounts; items: Map<string, TransferAmounts> }>();
  if (!ids.size) return result;
  const { journal } = await loadInputVatLedger(db, cafeId, posted.flatMap((d) => d.items.map((i) => i.ingredientId)), true);
  const amounts = new Map<string, { net: Prisma.Decimal; gross: Prisma.Decimal }>();
  for (const { row, delta } of journal) {
    if (row.sourceType !== 'transfer' || row.type !== 'transfer' || !row.change.lt(0) || !row.sourceId || !ids.has(row.sourceId)) continue;
    if (row.change.sub(delta.quantity).abs().gt('0.0000001')) continue;
    amounts.set(JSON.stringify([row.sourceId, row.ingredientId]), { net: delta.net.neg(), gross: delta.net.add(delta.vat).neg() });
  }
  for (const document of posted) {
    let net = new Prisma.Decimal(0), gross = new Prisma.Decimal(0), complete = document.items.length > 0;
    const items = new Map<string, TransferAmounts>();
    for (const { ingredientId } of document.items) {
      const amount = amounts.get(JSON.stringify([document.id,ingredientId]));
      if (!amount) { complete = false; items.set(ingredientId, unknown); continue; }
      items.set(ingredientId,{ amountWithoutVat: amount.net.toDecimalPlaces(2).toNumber(), amountWithVat: amount.gross.toDecimalPlaces(2).toNumber() });
      net = net.add(amount.net);
      gross = gross.add(amount.gross);
    }
    result.set(document.id,{items, totals: complete ? { amountWithoutVat: net.toDecimalPlaces(2).toNumber(), amountWithVat: gross.toDecimalPlaces(2).toNumber() } : unknown});
  }
  return result;
}
