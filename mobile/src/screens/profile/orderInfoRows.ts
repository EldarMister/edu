import { hallSuffix, isSplitPayment, mixedPaymentBreakdown, money, paymentDisplayLabel, paymentMethodLabel, timeHM } from '@/utils/format';
import type { Order } from '@/types';

/** `value` is absent for the status: the cell shows the order's badges. */
export interface OrderInfoCell { label: string; value?: string }

/** The «Информация» table of an order in the waiter's cabinet: PWA OrderDetailsModal infoRows with waiterLayout. */
export function orderInfoRows(order: Order, t: (value: string) => string): OrderInfoCell[][] {
  const pickup = order.source === 'pickup';
  const delivery = pickup || order.source === 'delivery';
  const place = !delivery
    ? { label: 'Стол', value: `${order.table.name || `${t('Стол')} ${order.table.number}`}${hallSuffix(order.table)}` }
    : order.externalOrderId ? { label: 'Внешний заказ', value: order.externalOrderId }
      : { label: 'Тип заказа', value: t(pickup ? 'Самовывоз' : 'Доставка') };
  const rows: OrderInfoCell[][] = [
    [
      { label: 'Статус' },
      { label: delivery ? 'Оформил' : 'Официант', value: order.waiter?.name ?? (delivery ? t('Онлайн-заказ') : 'QR menu') },
    ],
    [{ label: 'Дата', value: `${new Date(order.createdAt).toLocaleDateString('ru-RU')} ${timeHM(order.createdAt)}` }, place],
    [
      { label: 'Сумма', value: money(order.finalAmount) },
      { label: 'Оплата', value: order.paymentMethod ? t(paymentDisplayLabel(order)) : '—' },
    ],
  ];
  if (order.orderSourceNameSnapshot) rows.push([{ label: 'Название источника', value: order.orderSourceNameSnapshot }]);
  if (order.paymentMethod === 'mixed' && !isSplitPayment(order)) {
    const parts = mixedPaymentBreakdown(order.payments).map(({ method, amount }) => ({ label: paymentMethodLabel(method), value: money(amount) }));
    if (parts.length) rows.push(parts.slice(0, 2));
    if (parts.length > 2) rows.push(parts.slice(2));
  }
  if (delivery) {
    rows.push(
      [{ label: 'Клиент', value: order.deliveryCustomerName ?? '—' }, { label: 'Телефон', value: order.deliveryCustomerPhone ?? '—' }],
      [{ label: pickup ? 'Время самовывоза' : 'Адрес доставки', value: (pickup ? order.pickupTime : order.deliveryAddress) ?? '—' }],
    );
  }
  return rows;
}
