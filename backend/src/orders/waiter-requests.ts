import { BadRequestException } from '@nestjs/common';
import { OrderStatus, type PrismaClient, type Prisma } from '@prisma/client';
import { warehouseDay } from '../warehouse/report-range';

/** A waiter may print the receipt again only for this many of their latest paid orders. */
export const WAITER_REPRINT_LIMIT = 5;
/** «Заявки» in the waiter's profile cover this many days. */
export const WAITER_REQUESTS_DAYS = 30;

type Db = Pick<PrismaClient, 'order'> | Prisma.TransactionClient;

/** The waiter's latest paid orders, newest first, in the order of their history list. */
export async function waiterReprintableOrderIds(db: Db, waiterId: string): Promise<string[]> {
  const orders = await db.order.findMany({
    where: { waiterId, status: OrderStatus.paid },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: WAITER_REPRINT_LIMIT,
    select: { id: true },
  });
  return orders.map(({ id }) => id);
}

export async function assertWaiterCanReprint(db: Db, waiterId: string, orderId: string) {
  const ids = await waiterReprintableOrderIds(db, waiterId);
  if (!ids.includes(orderId)) {
    throw new BadRequestException(`Чек снова можно напечатать только для ${WAITER_REPRINT_LIMIT} последних заказов`);
  }
}

/** A waiter asks for a refund only for an order of today (Bishkek time), by when it was closed. */
export function isWaiterRefundDay(order: { closedAt: Date | null; createdAt: Date }, now = new Date()) {
  return warehouseDay(order.closedAt ?? order.createdAt) === warehouseDay(now);
}

export function assertWaiterRefundDay(order: { closedAt: Date | null; createdAt: Date }, now = new Date()) {
  if (!isWaiterRefundDay(order, now)) {
    throw new BadRequestException('Возврат можно запросить только по заказам за сегодня');
  }
}

export type WaiterRequestKind = 'receipt' | 'preliminary' | 'refund' | 'cancellation' | 'status';
export type WaiterRequestStatus = 'pending' | 'approved' | 'rejected' | 'printed' | 'closed';

export interface WaiterRequest {
  id: string;
  kind: WaiterRequestKind;
  status: WaiterRequestStatus;
  orderId: string;
  orderNumber: string;
  source: string;
  tableNumber: number | null;
  amount: string | null;
  itemName: string | null;
  quantity: number | null;
  reason: string | null;
  createdAt: string;
  decidedAt: string | null;
}

type OrderRef = { orderNumber: string; source: string; table: { number: number } | null };

export function waiterRequestFromPrint(row: {
  id: string; orderId: string; orderNumber: string; tableNumber: number; amount: Prisma.Decimal; type: string; status: string;
  createdAt: Date; decidedAt: Date | null; order: { source: string };
}): WaiterRequest {
  return {
    id: `print:${row.id}`,
    kind: row.type === 'preliminary' ? 'preliminary' : 'receipt',
    status: row.status as WaiterRequestStatus,
    orderId: row.orderId,
    orderNumber: row.orderNumber,
    source: row.order.source,
    tableNumber: row.tableNumber,
    amount: String(row.amount),
    itemName: null,
    quantity: null,
    reason: null,
    createdAt: row.createdAt.toISOString(),
    decidedAt: row.decidedAt?.toISOString() ?? null,
  };
}

export function waiterRequestFromRefund(row: {
  id: string; orderId: string; amount: Prisma.Decimal; status: string; reason: string; quantity: number | null;
  items: Prisma.JsonValue; createdAt: Date; decidedAt: Date | null; order: OrderRef;
}): WaiterRequest {
  const items = Array.isArray(row.items) ? row.items as { name?: unknown }[] : [];
  const names = items.map((item) => (typeof item?.name === 'string' ? item.name : '')).filter(Boolean);
  return {
    id: `refund:${row.id}`,
    kind: 'refund',
    status: row.status as WaiterRequestStatus,
    orderId: row.orderId,
    orderNumber: row.order.orderNumber,
    source: row.order.source,
    tableNumber: row.order.table?.number ?? null,
    amount: String(row.amount),
    itemName: names.length === 1 ? names[0] : null,
    quantity: row.quantity,
    reason: row.reason,
    createdAt: row.createdAt.toISOString(),
    decidedAt: row.decidedAt?.toISOString() ?? null,
  };
}

export function waiterRequestFromCancellation(row: {
  id: string; orderId: string; itemName: string; quantity: number; reason: string; status: string; kind?: string;
  createdAt: Date; decidedAt: Date | null; order: OrderRef;
}): WaiterRequest {
  return {
    id: `cancellation:${row.id}`,
    kind: row.kind === 'status' ? 'status' : 'cancellation',
    status: row.status as WaiterRequestStatus,
    orderId: row.orderId,
    orderNumber: row.order.orderNumber,
    source: row.order.source,
    tableNumber: row.order.table?.number ?? null,
    amount: null,
    itemName: row.itemName,
    quantity: row.quantity,
    reason: row.reason,
    createdAt: row.createdAt.toISOString(),
    decidedAt: row.decidedAt?.toISOString() ?? null,
  };
}

/** Newest first; pending ones on top so the waiter sees what is still waiting. */
export function sortWaiterRequests(requests: WaiterRequest[]) {
  return [...requests].sort((a, b) =>
    Number(b.status === 'pending') - Number(a.status === 'pending') || b.createdAt.localeCompare(a.createdAt));
}
