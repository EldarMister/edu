import type { Order } from '@/types';

/**
 * Заказ Atlas (приложение доставки), порт PWA lib/atlas-order.ts: доставку отмечает курьер в Atlas. Оплаченный онлайн
 * заказ закрывается сам, когда Atlas сообщает, что заказ выполнен. С оплатой курьеру курьер выкупает заказ: забирая его,
 * отдаёт кассиру наличные — «Курьер оплатил».
 */
export const isAtlasOrder = (order: Pick<Order, 'externalOrderId'>) => !!order.externalOrderId?.startsWith('atlas:');

/** Как оплачен заказ, который касса не оплачивает обычной оплатой; null — заказ оплачивают на кассе (и самовывоз Atlas наличными). */
export function externalPaymentLabel(order: Pick<Order, 'externalPayment'>) {
  if (order.externalPayment === 'online') return 'Оплачен онлайн';
  if (order.externalPayment === 'courier') return 'Оплата курьеру';
  return null;
}

/** Курьер может отдать кассиру деньги за заказ с оплатой курьеру: кухня его приготовила, заказ не закрыт. */
export const courierMayPay = (order: Pick<Order, 'externalPayment' | 'status'>) =>
  order.externalPayment === 'courier' && ['ready', 'picked_up', 'served', 'waiting_payment'].includes(order.status);
