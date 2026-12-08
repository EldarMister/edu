import type { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import type { AuditActor } from '../audit/audit.service';

export const HISTORY_ITEM_CHANGE = 'history_item_change';

export type OrderItemHistoryDetails = {
  action: 'added' | 'removed' | 'quantity_changed';
  name: string;
  itemId?: string;
  quantity?: number;
  previousQuantity?: number;
  actorName?: string | null;
};

export async function recordOrderItemChanges(
  tx: Pick<Prisma.TransactionClient, 'orderAction' | 'user'>,
  orderId: string,
  actor: Pick<AuditActor, 'id' | 'name'> | null,
  changes: readonly Omit<OrderItemHistoryDetails, 'actorName'>[],
  createdAt?: Date,
) {
  if (!changes.length) return;
  const actorName = actor && (actor.name ?? (await tx.user.findUnique({ where: { id: actor.id }, select: { name: true } }))?.name ?? null);
  await tx.orderAction.createMany({ data: changes.map((change) => ({
    orderId,
    type: HISTORY_ITEM_CHANGE,
    idempotencyKey: randomUUID(),
    userId: actor?.id ?? null,
    details: { ...change, actorName },
    createdAt,
  })) });
}
