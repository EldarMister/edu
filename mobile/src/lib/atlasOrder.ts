import type { Order } from '@/types';

/**
 * Заказ Atlas (приложение доставки), порт PWA lib/atlas-order.ts: доставку отмечает курьер в Atlas. Оплаченный онлайн
 * заказ закрывается сам, когда Atlas сообщает, что заказ выполнен. Курьер забирает заказ по коду выдачи, который называет
 * кассиру; с оплатой курьеру он в том же шаге выкупает заказ — отдаёт кассиру наличные.
 */
export const isAtlasOrder = (order: Pick<Order, 'externalOrderId'>) => !!order.externalOrderId?.startsWith('atlas:');

/** Как оплачен заказ, который касса не оплачивает обычной оплатой; null — заказ оплачивают на кассе (и самовывоз Atlas наличными). */
export function externalPaymentLabel(order: Pick<Order, 'externalPayment'>) {
  if (order.externalPayment === 'online') return 'Оплачен онлайн';
  if (order.externalPayment === 'courier') return 'Оплата курьеру';
  return null;
}

/**
 * Выдача по коду выключена, пока Atlas не выпустит свою часть (коды курьеров и POST /pos/v1/orders/handover):
 * без неё любой код отклоняется. До тех пор готовый заказ с оплатой курьеру закрывает «Курьер оплатил».
 */
const ATLAS_HANDOVER: boolean = false;

/** Заказ Atlas с доставкой ждёт курьера: курьер заберёт его, назвав кассиру код выдачи. */
export const awaitsAtlasCourier = (order: Pick<Order, 'externalOrderId' | 'source' | 'status'>) =>
  ATLAS_HANDOVER && isAtlasOrder(order) && order.source === 'delivery'
  && ['sent_to_kitchen', 'accepted_by_kitchen', 'cooking', 'ready', 'partially_rejected'].includes(order.status);

/**
 * Курьер уже забрал заказ с оплатой курьеру, а деньги не приняты (например, смена была закрыта): кассир принимает
 * их отдельно. Обычно наличные проходят вместе с выдачей по коду.
 */
export const courierMayPay = (order: Pick<Order, 'externalPayment' | 'status'>) =>
  order.externalPayment === 'courier' && [...(ATLAS_HANDOVER ? [] : ['ready']), 'picked_up', 'served', 'waiting_payment'].includes(order.status);
