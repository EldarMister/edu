import { displayOrderNumber } from '@/lib/format';
import type { Order } from '@/types';

/** Откуда пришла заявка: поля приходят в событии сервера (на старом сервере их нет). */
export type RequestOrigin = {
  orderNumber: string;
  source?: Order['source'] | null;
  tableNumber?: number | null;
  requestedByName?: string | null;
};

/** Сколько держать уведомление о новой заявке: администратор должен успеть прочитать. */
export const REQUEST_TOAST_MS = 8_000;

/** «Новая заявка на возврат · Стол 5 · №12 · Азамат». */
export function requestToastMessage(title: string, origin: RequestOrigin, t: (text: string) => string) {
  const place = origin.source === 'delivery' ? t('Доставка')
    : origin.source === 'pickup' ? t('Самовывоз')
      : origin.tableNumber != null ? `${t('Стол')} ${origin.tableNumber}` : null;
  return [title, place, displayOrderNumber(origin.orderNumber), origin.requestedByName].filter(Boolean).join(' · ');
}
