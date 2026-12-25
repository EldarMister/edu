import { OrderItemStatus, type Prisma } from '@prisma/client';
import { QR_ORDER_COMMENT } from '../tts/kitchen-voice';
import { ticketDetails, ticketPlace, ticketWords, type TicketWords } from './kitchen-ticket-document';

export const orderForTicket = {
  table: { select: { number: true, hall: { select: { name: true } } } },
  waiter: { select: { name: true } },
  items: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], include: { ticketLine: true, setComponents: { orderBy: { sortOrder: 'asc' } } } },
} satisfies Prisma.OrderInclude;
export type TicketOrder = Prisma.OrderGetPayload<{ include: typeof orderForTicket }>;

export function aliveDish(status: OrderItemStatus) {
  return status !== OrderItemStatus.cancelled && status !== OrderItemStatus.rejected;
}

export function ticketComment(order: { comment: string | null }) {
  const comment = order.comment?.trim() ?? '';
  return comment === QR_ORDER_COMMENT ? '' : comment;
}

export async function cafeTicketWords(tx: Prisma.TransactionClient, cafeId: string | null) {
  return ticketWords((await tx.settings.findFirst({ where: { cafeId }, select: { receiptLanguage: true } }))?.receiptLanguage);
}

/** The cook knows about the dish what the ticket has just said. */
export function tellTicketLine(tx: Prisma.TransactionClient, order: TicketOrder, item: TicketOrder['items'][number], t: TicketWords) {
  const data = {
    quantity: aliveDish(item.status) ? item.quantity : 0, details: ticketDetails(item, order, t),
    place: ticketPlace(order, t), orderComment: ticketComment(order),
  };
  return tx.kitchenTicketLine.upsert({ where: { orderItemId: item.id }, create: { orderItemId: item.id, cafeId: order.cafeId, ...data }, update: data });
}

/** The till has printed the tickets itself, without the internet, or the dishes are on the table already: none comes out about them. */
export async function tellTicketLines(tx: Prisma.TransactionClient, orderId: string, itemIds?: ReadonlySet<string>) {
  if (itemIds && !itemIds.size) return;
  const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: orderForTicket });
  const t = await cafeTicketWords(tx, order.cafeId);
  for (const item of order.items) if (aliveDish(item.status) && (!itemIds || itemIds.has(item.id))) await tellTicketLine(tx, order, item, t);
}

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
