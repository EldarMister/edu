import type { Prisma } from '@prisma/client';

/**
 * Part of a dish became a line of its own (another check or table, a part cooked or refused by the kitchen). The cook has
 * read about both parts already, so what the tickets told him is divided too: otherwise a «cancelled» ticket would come out.
 * Without `childId` the part has left the kitchen by the cook's own word.
 */
export async function shareTicketLine(tx: Prisma.TransactionClient, itemId: string, quantity: number, childId?: string) {
  const line = await tx.kitchenTicketLine.findUnique({ where: { orderItemId: itemId } });
  if (!line) return;
  const share = Math.min(quantity, line.quantity);
  await tx.kitchenTicketLine.update({ where: { orderItemId: itemId }, data: { quantity: line.quantity - share } });
  if (childId) await tx.kitchenTicketLine.create({ data: { ...line, orderItemId: childId, quantity: share } });
}
