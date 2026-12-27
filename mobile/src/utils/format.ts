/** Форматирование — зеркало frontend/src/lib/format.ts. */
import type { Order } from '@/types';

/**
 * The check's discount as receipt lines: dish discounts from the menu, the promotion by its name, then what the guest of
 * ordo + got off as a discount or paid with bonuses. They are all parts of discountAmount and add up to it.
 */
export function discountLines(order: {
  promotionName?: string | null; promotionAmount?: string; discountAmount?: string; loyaltyDiscount?: string; loyaltySpent?: string;
}) {
  const promotion = Number(order.promotionAmount ?? 0), client = Number(order.loyaltyDiscount ?? 0), bonuses = Number(order.loyaltySpent ?? 0);
  const menu = Math.round((Number(order.discountAmount ?? 0) - promotion - client - bonuses) * 100) / 100;
  return [
    { name: null, label: 'Скидка', amount: menu },
    { name: order.promotionName || null, label: 'Скидка', amount: promotion },
    { name: null, label: 'Скидка клиента', amount: client },
    { name: null, label: 'Бонусами', amount: bonuses },
  ].filter(({ amount }) => amount > 0);
}

/** PWA lib/format taxRateLabel: «12%», «12,5%». */
export function taxRateLabel(rate: string | number) {
  return `${Number(rate).toLocaleString('ru-RU', { maximumFractionDigits: 2 })}%`;
}

export function paymentMethodLabel(method: string | null | undefined): string {
  switch (method) {
    case 'qr':
      return 'QR-код';
    case 'cash':
      return 'Наличные';
    case 'card':
      return 'Карта';
    case 'mixed':
      return 'Смешанная';
    default:
      return '—';
  }
}

export function isSplitPayment(order: {
  payments?: { source?: string | null }[];
}): boolean {
  return (order.payments ?? []).some((payment) => payment.source === 'split');
}

/** Короткое название способа оплаты для таблицы заказов: qr → «QR». */
export function paymentMethodShort(method: string | null | undefined): string {
  switch (method) {
    case 'qr':
      return 'QR';
    case 'cash':
      return 'Наличные';
    case 'card':
      return 'Карта';
    case 'mixed':
      return 'Смешанная';
    default:
      return '—';
  }
}

export function splitPaymentSummary(order: { payments?: { amount: string }[] }): string {
  const parts = (order.payments ?? []).map((p) => money(p.amount));
  return parts.length ? `Раздельная оплата: ${parts.join(' / ')}` : 'Раздельная оплата';
}

export function paymentDisplayLabel(order: {
  paymentMethod: string | null;
  payments?: { method: string; amount: string; source?: string | null }[];
}): string {
  if (isSplitPayment(order)) return 'Раздельная оплата';
  return paymentMethodLabel(order.paymentMethod);
}

/** Наличная, карточная и QR-части смешанной оплаты (PWA lib/format mixedPaymentBreakdown). */
export function mixedPaymentBreakdown(payments: readonly { method: string; amount: string }[] = []) {
  return ['cash', 'card', 'qr'].flatMap((method) => {
    const parts = payments.filter((payment) => payment.method === method);
    return parts.length ? [{ method, amount: parts.reduce((sum, part) => sum + Number(part.amount), 0) }] : [];
  });
}

/** Ячейка способа оплаты: для смешанной — «Смешанная (Наличные 100 с · Карта 50 с)». */
export function paymentCell(order: {
  paymentMethod: string | null;
  payments?: { method: string; amount: string; source?: string | null }[];
}, translate: (label: string) => string = (label) => label): string {
  if (!order.paymentMethod) return '—';
  if (isSplitPayment(order)) return splitPaymentSummary(order);
  const label = translate(paymentMethodShort(order.paymentMethod));
  if (order.paymentMethod !== 'mixed') return label;
  const parts = mixedPaymentBreakdown(order.payments).map(({ method, amount }) => `${translate(paymentMethodShort(method))} ${money(amount)}`);
  return parts.length ? `${label} (${parts.join(' · ')})` : label;
}

/** Сумма: «1 250 с» или «1 250,50 с». */
export function money(value: string | number): string {
  const n = typeof value === 'string' ? Number(value) : value;
  const rounded = Math.round(n * 100) / 100;
  const intPart = Math.trunc(rounded);
  const formatted = intPart.toLocaleString('ru-RU');
  const frac = Math.round((rounded - intPart) * 100);
  return frac > 0 ? `${formatted},${String(frac).padStart(2, '0')} с` : `${formatted} с`;
}

/** Что гость доплатил за одну порцию, строками чека: «+ Сироп ×2 80 с». */
export function receiptModifierLines(item: { modifiers?: { name: string; quantity: number; amount: string }[] }): string[] {
  return (item.modifiers ?? []).map(({ name, quantity, amount }) => `+ ${name}${quantity > 1 ? `\u00a0×${quantity}` : ''} ${money(amount)}`);
}

/** Номер заказа без ведущих нулей: №000006 → №6. */
export function displayOrderNumber(value: string): string {
  return value.replace(/^(\D*)0+(\d+)$/, (_, prefix: string, digits: string) => {
    const withoutLeadingZeros = digits.replace(/^0+/, '');
    return `${prefix}${withoutLeadingZeros || '0'}`;
  });
}

/** Суффикс с названием зала: « · Большой зал». */
export function hallSuffix(table: { hall?: { name?: string } | null } | null | undefined): string {
  const name = table?.hall?.name;
  return name ? ` · ${name}` : '';
}

/** Where an order is: «Терраса 4 · Зал», «Доставка» or «Самовывоз». */
export function orderPlaceLabel(order: Pick<Order, 'source' | 'table'>, t: (text: string) => string) {
  return order.source === 'delivery' || order.source === 'pickup' ? t(order.source === 'pickup' ? 'Самовывоз' : 'Доставка')
    : `${order.table.name || `${t('Стол')} ${order.table.number}`}${hallSuffix(order.table)}`;
}

/** Время HH:MM. */
export function timeHM(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

/** Дата DD.MM. */
export function dateDM(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' });
}

/** Прошедшее время mm:ss (таймер кухни). */
export function elapsed(iso: string, nowMs: number): string {
  const diff = Math.max(0, Math.floor((nowMs - new Date(iso).getTime()) / 1000));
  const m = Math.floor(diff / 60);
  const s = diff % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** Итоговая цена единицы блюда с учётом скидки. */
export function dishUnitPrice(price: string, discountType: string, discountValue: string): number {
  const p = Number(price);
  const v = Number(discountValue);
  if (discountType === 'percent') return Math.max(0, p - (p * v) / 100);
  if (discountType === 'fixed') return Math.max(0, p - v);
  return p;
}

export function variantNamesLine(variants: { name: string }[]): string {
  return variants.map((variant) => variant.name).join(' / ');
}

export function minDishUnitPrice(dish: {
  price: string;
  discountType: string;
  discountValue: string;
  variants?: { price: string }[];
}): number {
  const prices = dish.variants?.length ? dish.variants.map((variant) => variant.price) : [dish.price];
  return Math.min(...prices.map((price) => dishUnitPrice(price, dish.discountType, dish.discountValue)));
}

export function orderItemDisplayName(item: {
  dishNameSnapshot: string;
  dishVariantNameSnapshot?: string | null;
}): string {
  return item.dishVariantNameSnapshot
    ? `${item.dishNameSnapshot} · ${item.dishVariantNameSnapshot}`
    : item.dishNameSnapshot;
}

/** Уникальный idempotency key для создания заказа (ТЗ §20). */
export function makeIdempotencyKey(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Русское склонение: 1 позиция, 2 позиции, 5 позиций. */
export function pluralPositions(n: number): string {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return 'позиций';
  if (b > 1 && b < 5) return 'позиции';
  if (b === 1) return 'позиция';
  return 'позиций';
}
