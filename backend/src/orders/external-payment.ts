import { BadRequestException, ConflictException } from '@nestjs/common';

/**
 * Заказы Atlas (приложение доставки): Atlas сам ведёт доставку и оплату заказа. Курьер отмечает, что забрал
 * и доставил заказ; клиент платит онлайн (перевод по QR кафе, проверен при приёме) или курьеру.
 * Касса такой заказ не доставляет и не оплачивает: он закрывается сам, когда Atlas сообщает, что заказ выполнен.
 */
export const ATLAS_ORDER_PREFIX = 'atlas:';

/** online — клиент уже перевёл деньги кафе; courier — платит курьеру при получении. */
export type ExternalPayment = 'online' | 'courier';

export function isAtlasOrder(order: { externalOrderId?: string | null }) {
  return !!order.externalOrderId?.startsWith(ATLAS_ORDER_PREFIX);
}

/**
 * Кто берёт деньги за заказ Atlas. Онлайн — клиент уже перевёл кафе; доставка наличными — платит курьеру.
 * Самовывоз наличными клиент оплачивает в кафе при получении — это обычная оплата на кассе (null).
 */
export function atlasExternalPayment(paymentMethod: string, fulfillment: string): ExternalPayment | null {
  if (paymentMethod === 'ONLINE') return 'online';
  return fulfillment === 'DELIVERY' ? 'courier' : null;
}

/** «Забрал» и «Доставлен» (и «Выдан» самовывоза) для заказа Atlas приходят из Atlas, вручную их не ставят. */
export function assertNoManualHandover(order: { externalOrderId?: string | null; source: string }) {
  if (!isAtlasOrder(order)) return;
  throw new BadRequestException(order.source === 'pickup'
    ? 'Заказ Atlas выдаётся через Atlas: нажмите «Выдан клиенту»'
    : 'Доставку заказа Atlas отмечает курьер в Atlas');
}

/** Заказ оплачен в Atlas (онлайн или курьеру): касса не принимает за него оплату. */
export function assertPaidOutside(order: { externalPayment?: string | null }) {
  if (!order.externalPayment) return;
  throw new ConflictException(order.externalPayment === 'online'
    ? 'Заказ Atlas уже оплачен онлайн: касса его не оплачивает, он закроется сам, когда Atlas сообщит, что заказ выполнен'
    : 'Заказ Atlas оплачивается курьеру: касса его не оплачивает, он закроется сам, когда курьер отметит доставку в Atlas');
}

/**
 * Состав заказа Atlas оформил клиент в Atlas и заплатил за него там: касса блюда не добавляет, не меняет и не
 * отменяет — Atlas об этом не узнал бы. Отказаться от заказа можно только целиком: отмена уходит в Atlas.
 */
export function assertFixedComposition(order: { externalOrderId?: string | null }) {
  if (!isAtlasOrder(order)) return;
  throw new BadRequestException('Состав заказа Atlas меняют в Atlas: клиент оформил и оплатил его там. Отказаться можно только от всего заказа');
}
