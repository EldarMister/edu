import { Prisma } from '@prisma/client';

/**
 * У блюда одна живая заявка: когда её больше нечем выполнить (заказ оплачен — отменить нельзя, только вернуть;
 * блюдо отменено или возвращено), ожидающие заявки закрываются со статусом «Закрыта». Возвращает их число.
 */
export async function closeItemRequests(tx: Prisma.TransactionClient, where: { orderId: string; itemId?: string; itemIds?: string[]; kind?: 'cancel' | 'status' }) {
  const { count } = await tx.orderItemCancellationRequest.updateMany({
    where: {
      orderId: where.orderId, status: 'pending', ...(where.kind ? { kind: where.kind } : {}),
      ...(where.itemId ? { itemId: where.itemId } : where.itemIds ? { itemId: { in: where.itemIds } } : {}),
    },
    data: { status: 'closed', decidedAt: new Date() },
  });
  return count;
}
