// What the guest sees of the order's status (PWA features/qr/SubmittedScreen.tsx).
import type { QrOrderItemStatus } from '@/services/api/qr';

export const ORDER_STEPS = ['Принят', 'Готовится', 'Готов', 'Подан', 'Оплачен'] as const;

/** Индекс текущего шага по статусу заказа из POS. */
export function orderStep(status: string): number {
  switch (status) {
    case 'cooking': return 1;
    case 'ready': return 2;
    case 'served':
    case 'picked_up': return 3;
    case 'waiting_payment': return 4;
    // Оплаченный заказ завершён: отмечены все шаги, пульсирующей точки нет.
    case 'paid': return ORDER_STEPS.length;
    default: return 0;
  }
}

export type BadgeTone = 'plain' | 'cooking' | 'ready' | 'muted' | 'danger';
const ITEM_BADGES: Record<QrOrderItemStatus, { label: string; tone: BadgeTone }> = {
  new: { label: 'Отправлен на кухню', tone: 'plain' },
  accepted: { label: 'Готовится', tone: 'cooking' },
  cooking: { label: 'Готовится', tone: 'cooking' },
  ready: { label: 'Готов', tone: 'ready' },
  served: { label: 'Подан', tone: 'muted' },
  rejected: { label: 'Отказано', tone: 'danger' },
  cancelled: { label: 'Отменено', tone: 'danger' },
};
export function itemBadge(status?: QrOrderItemStatus) {
  return status ? ITEM_BADGES[status] ?? null : null;
}
