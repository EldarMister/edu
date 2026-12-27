import type { Order, OrderItem } from '@/types';
import type { RefundApproval, RefundQuote } from './api';

export function refundableQuantity(item: OrderItem): number {
  if (item.status === 'cancelled' || item.status === 'rejected') return 0;
  return Math.max(0, item.quantity - (item.refundedQuantity ?? 0));
}

export function canRefundOrder(order: Order): boolean {
  return order.status === 'paid' && order.paymentStatus !== 'refunded' && order.paymentStatus !== 'cancelled';
}

export function refundStatusLabel(order: Pick<Order, 'paymentStatus' | 'refundedAmount'>): string | undefined {
  if (order.paymentStatus === 'refunded') return 'Возвращён';
  if (Number(order.refundedAmount ?? 0) > 0) return 'Частичный возврат';
}

export function canConfirmRefund(
  refund: Pick<RefundQuote, 'paymentParts' | 'requireFiscalReference'>,
  approval: RefundApproval,
): boolean {
  return (!refund.paymentParts.length || approval.fundsReturned === true)
    && (!refund.requireFiscalReference || !!approval.fiscalRefundReference?.trim());
}

/** Money of a refund by the way it was paid. */
export function refundByMethod(refund: Pick<RefundQuote, 'paymentParts'>): [RefundQuote['paymentParts'][number]['method'], number][] {
  const perMethod = new Map<RefundQuote['paymentParts'][number]['method'], number>();
  for (const part of refund.paymentParts) perMethod.set(part.method, (perMethod.get(part.method) ?? 0) + Number(part.amount));
  return [...perMethod];
}

export const REFUND_STATUS_LABELS = {
  pending: 'Ожидает подтверждения',
  approved: 'Возврат оформлен',
  rejected: 'Заявка на возврат отклонена',
} as const;

export function confirmedRefundApproval(approval: RefundApproval): RefundApproval {
  return {
    ...approval,
    fiscalRefundReference: approval.fiscalRefundReference?.trim() || undefined,
  };
}

/** The Bishkek calendar day of a moment (YYYY-MM-DD), as the server counts it. */
export function bishkekDay(value: string | Date): string {
  return new Date(new Date(value).getTime() + 6 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** A waiter asks for a refund only for an order of today, by when it was closed (the server checks it too). */
export function isWaiterRefundDay(order: { closedAt?: string | null; createdAt: string }, now: Date = new Date()): boolean {
  return bishkekDay(order.closedAt ?? order.createdAt) === bishkekDay(now);
}
