import type { Order } from '@/types';

/**
 * Заказ Atlas (приложение доставки): доставку отмечает курьер в Atlas, оплату ведёт Atlas — клиент платит
 * онлайн или курьеру. Касса такой заказ не доставляет и не оплачивает: он закрывается сам, когда Atlas
 * сообщает, что заказ выполнен.
 */
export const isAtlasOrder = (order: Pick<Order, 'externalOrderId'>) => !!order.externalOrderId?.startsWith('atlas:');

/** Как оплачен заказ, который касса не оплачивает; null — заказ оплачивают на кассе (и самовывоз Atlas наличными). */
export function externalPaymentLabel(order: Pick<Order, 'externalPayment'>) {
  if (order.externalPayment === 'online') return 'Оплачен онлайн';
  if (order.externalPayment === 'courier') return 'Оплата курьеру';
  return null;
}
