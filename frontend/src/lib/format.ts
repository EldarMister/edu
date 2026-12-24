import type { Order } from '@/types';

type Discounted = Pick<Order, 'promotionName' | 'promotionAmount' | 'discountAmount' | 'loyaltyDiscount' | 'loyaltySpent'>;

/**
 * The check's discount as receipt lines: dish discounts from the menu, the promotion by its name, then what the guest of
 * ordo + got off as a discount or paid with bonuses. They are all parts of discountAmount and add up to it.
 */
export function discountLines(order: Discounted) {
  const promotion = Number(order.promotionAmount ?? 0), client = Number(order.loyaltyDiscount ?? 0), bonuses = Number(order.loyaltySpent ?? 0);
  const menu = Math.round((Number(order.discountAmount) - promotion - client - bonuses) * 100) / 100;
  return [
    { name: null, label: 'Скидка', amount: menu },
    { name: order.promotionName || null, label: 'Скидка', amount: promotion },
    { name: null, label: 'Скидка клиента', amount: client },
    { name: null, label: 'Бонусами', amount: bonuses },
  ].filter(({ amount }) => amount > 0);
}

export function roundOrderAmount(amount: number) {
  return Math.floor(Math.round(amount * 100) / 100);
}

export function taxRateLabel(rate: string | number) {
  return `${Number(rate).toLocaleString('ru-RU', { maximumFractionDigits: 2 })}%`;
}

/** Человекочитаемое название способа оплаты. */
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

export function isSplitPayment(order: {
  payments?: { source?: string | null }[];
}): boolean {
  return (order.payments ?? []).some((p) => p.source === 'split');
}

export function splitPaymentSummary(order: {
  payments?: { amount: string }[];
}): string {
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

export function mixedPaymentBreakdown(payments: readonly { method: string; amount: string }[] = []) {
  return ['cash', 'card', 'qr'].flatMap((method) => {
    const parts = payments.filter((payment) => payment.method === method);
    return parts.length ? [{ method, amount: parts.reduce((sum, part) => sum + Number(part.amount), 0) }] : [];
  });
}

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

const somFormatter = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Форматирование суммы: 1063 → «1 063 с» (сом). */
export function money(value: string | number): string {
  const amount = somFormatter.format(Number(value)).replace(/,00$/, '');
  return (amount === '-0' ? '0' : amount) + ' с';
}

/** Номер заказа без ведущих нулей: №000006 -> №6. */
export function displayOrderNumber(value: string): string {
  return value.replace(/^(\D*)0+(\d+)$/, (_, prefix: string, digits: string) => {
    const withoutLeadingZeros = digits.replace(/^0+/, '');
    return `${prefix}${withoutLeadingZeros || '0'}`;
  });
}

/** Суффикс с названием зала рядом со столом: « · Большой зал». Пусто, если зал неизвестен. */
export function hallSuffix(table: { hall?: { name?: string } | null } | null | undefined): string {
  const name = table?.hall?.name;
  return name ? ` · ${name}` : '';
}

export function orderPlaceLabel(order: Pick<Order, 'source' | 'table'>, t: (text: string) => string) {
  return order.source === 'delivery' || order.source === 'pickup' ? t(order.source === 'pickup' ? 'Самовывоз' : 'Доставка') : `${tableLabel(order.table, t('Стол'))}${hallSuffix(order.table)}`;
}

export function tableLabel(table: { name?: string | null; number: number }, prefix = 'Стол') {
  return table.name || `${prefix} ${table.number}`;
}

/** Время HH:MM из ISO. */
export function timeHM(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

/** Дата DD.MM из ISO (для завершённых/отказанных заказов на кухне). */
export function dateDM(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' });
}

/** Прошедшее время mm:ss с момента iso (для таймера кухни). */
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

/** Что гость доплатил за одну порцию, строками чека: «+ Сироп ×2 80 с». */
export function receiptModifierLines(item: { modifiers?: { name: string; quantity: number; amount: string }[] }): string[] {
  return (item.modifiers ?? []).map(({ name, quantity, amount }) => `+ ${name}${quantity > 1 ? `\u00a0×${quantity}` : ''} ${money(amount)}`);
}
