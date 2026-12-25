import * as QRCode from 'qrcode';
import type { PaymentsService } from '../payments/payments.service';
import type { FiscalResult } from '../fiscal/fiscal.interface';

/**
 * The receipt as the print program for Windows draws it: ready texts from top to bottom, so a change of the receipt
 * needs no new version of the program. The till prints the same receipt from `frontend/src/features/waiter/printReceipt.ts`;
 * `tests/receipt-document.test.cjs` keeps the two alike. Sizes are CSS pixels (1/96 inch).
 */
export type PrintBlock =
  | { kind: 'image'; data: string; maxWidth: number; maxHeight: number; after: number }
  | { kind: 'text'; text: string; size: number; bold?: boolean; align?: 'left' | 'center'; after?: number }
  | { kind: 'line'; style: 'dash' | 'solid' }
  | { kind: 'pair'; left: string; right: string; size: number; bold?: boolean }
  | { kind: 'items'; head: [string, string, string, string]; rows: PrintItemRow[] }
  /** `rows` — the modules of the code, a string of 0 and 1 for every line: the program draws them dot by dot. */
  | { kind: 'qr'; rows: string[]; size: number };

/** A dish, or a guest of the table with the sum of their dishes. */
export type PrintItemRow = { cells: [string, string, string, string]; guest?: false } | { guest: true; name: string; sum: string };

export interface PrintDocumentDto {
  title: string;
  blocks: PrintBlock[];
}

type ReceiptData = Awaited<ReturnType<PaymentsService['receipt']>>;
type Amount = { toString(): string } | string | number;
type Translate = (text: string) => string;

const DEFAULT_RECEIPT_TEXT = 'Спасибо за покупку!';

/** The receipt's own words in Kyrgyz, as in the interface's dictionary. */
const KY: Record<string, string> = {
  'Счёт': 'Эсеп',
  'Тестовый чек': 'Сыноо чеги',
  'Фискальный чек': 'Фискалдык чек',
  'Товарный чек': 'Товардык чек',
  'Самовывоз': 'Өзү алып кетүү',
  'Доставка': 'Жеткирүү',
  'Стол': 'Үстөл',
  'Онлайн-заказ': 'Онлайн заказ',
  'Сайт': 'Сайт',
  'Наименование': 'Аталышы',
  'Кол-во': 'Саны',
  'Цена': 'Баасы',
  'Сумма': 'Сумма',
  'Скидка': 'Арзандатуу',
  'Скидка клиента': 'Кардардын арзандатуусу',
  'Бонусами': 'Бонус менен',
  'Обслуживание': 'Тейлөө',
  'Упаковка': 'Таңгак',
  'Округление': 'Тегеректөө',
  'Итого': 'Жыйынтык',
  'Продажи по налогу': 'Салык боюнча сатуу суммасы',
  'В т. ч.': 'Анын ичинде',
  'Оплата': 'Төлөм',
  'QR-код': 'QR-код',
  'Наличные': 'Нак акча',
  'Карта': 'Карта',
  'Смешанная': 'Аралаш',
  'Клиент': 'Кардар',
  'Начислено бонусов': 'Кошулган бонус',
  'Комментарий': 'Комментарий',
  'Тестовый чек №': 'Сыноо чеги №',
  'Фискальный чек №': 'Фискалдык чек №',
  'ФП': 'Фискалдык белги',
  'Счёт. Не является фискальным документом.': 'Эсеп. Фискалдык документ болуп саналбайт.',
  [DEFAULT_RECEIPT_TEXT]: 'Сатып алганыңыз үчүн рахмат!',
};

const som = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const clock = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Asia/Bishkek', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const PAYMENT_LABELS: Record<string, string> = { qr: 'QR-код', cash: 'Наличные', card: 'Карта', mixed: 'Смешанная' };

function money(value: Amount) {
  const amount = som.format(Number(value)).replace(/,00$/, '');
  return `${amount === '-0' ? '0' : amount} с`;
}

/** №000006 → №6. */
export function shortNumber(value: string) {
  return value.replace(/^(\D*)0+(\d+)$/, (_, prefix: string, digits: string) => `${prefix}${digits.replace(/^0+/, '') || '0'}`);
}

function phoneText(phone?: string | null) {
  const text = phone?.trim() ?? '';
  const digits = text.replace(/\D/g, '');
  return digits.length === 12 && digits.startsWith('996')
    ? `+996\u00a0${digits.slice(3, 6)}\u00a0${digits.slice(6, 9)}\u00a0${digits.slice(9, 12)}` : text;
}

export function buildReceiptDocument(
  r: ReceiptData, { preliminary = false, fiscal: issued }: { preliminary?: boolean; fiscal?: FiscalResult | null } = {},
): PrintDocumentDto {
  const fiscal = !preliminary && issued?.success ? issued : null;
  const t: Translate = (text) => (r.receiptLanguage === 'ky' ? KY[text] ?? text : text);
  const blocks: PrintBlock[] = [];
  const centered = (text: string | null | undefined, size = 12, extra: { bold?: boolean; after?: number } = {}) => {
    if (text?.trim()) blocks.push({ kind: 'text', text: text.trim(), size, align: 'center', ...extra });
  };
  const pair = (left: string, right: string, size = 13, bold?: boolean) => blocks.push({ kind: 'pair', left, right, size, ...(bold && { bold }) });
  const line = (style: 'dash' | 'solid') => blocks.push({ kind: 'line', style });

  const kind = t(preliminary ? 'Счёт' : fiscal?.simulated ? 'Тестовый чек' : fiscal ? 'Фискальный чек' : 'Товарный чек');
  const number = shortNumber(r.orderNumber);
  // The tax service requires the venue's details on a fiscal receipt whatever the settings say.
  const required = !!fiscal && !fiscal.simulated;

  if (r.receiptLogoData) blocks.push({ kind: 'image', data: r.receiptLogoData, maxWidth: 170, maxHeight: 75, after: 7 });
  if (required || r.receiptPrintCafeName) centered(r.cafeName, 21, { bold: true, after: 5 });
  centered(kind, 15, { bold: true, after: 5 });
  if (required || r.receiptPrintAddress) centered(r.address);
  if (required || r.receiptPrintPhone) centered([r.phone, r.phone2].map(phoneText).filter(Boolean).join(' · '));
  if (r.instagram) centered(`Instagram: ${r.instagram}`);
  if (r.website) centered(`${t('Сайт')}: ${r.website}`);
  centered(clock.format(new Date(r.date)));
  line('dash');

  const place = r.source === 'delivery' || r.source === 'pickup'
    ? t(r.source === 'pickup' ? 'Самовывоз' : 'Доставка') : `${t('Стол')} ${r.tableNumber}`;
  const waiter = r.source === 'delivery' && r.waiter === 'Онлайн-заказ' ? t(r.waiter) : r.waiter;
  centered(`${number} · ${place} · ${waiter}`, 13);
  line('dash');

  blocks.push({ kind: 'items', head: [t('Наименование'), t('Кол-во'), t('Цена'), t('Сумма')], rows: itemRows(r) });
  line('solid');

  if (Number(r.discountAmount) > 0) pair(t('Сумма'), money(r.totalAmount));
  for (const discount of discounts(r)) pair(discount.name ?? t(discount.label), `−${money(discount.amount)}`);
  if (Number(r.serviceChargeAmount) > 0) pair(t('Обслуживание'), money(r.serviceChargeAmount));
  if (Number(r.deliveryFee) > 0) pair(t('Доставка'), money(r.deliveryFee));
  for (const charge of (r.packagingCharges ?? []) as { name: string; quantity: Amount; amount: Amount }[]) {
    pair(`${t('Упаковка')}: ${charge.name}\u00a0×\u00a0${Number(charge.quantity)}`, money(charge.amount));
  }
  if (Number(r.roundingAmount) > 0) pair(t('Округление'), `−${money(r.roundingAmount)}`);
  pair(t('Итого'), money(r.finalAmount), 20, true);

  if (!preliminary && !fiscal) {
    const rate = (value: Amount) => `${Number(value).toLocaleString('ru-RU', { maximumFractionDigits: 2 })}%`;
    if (r.receiptPrintTaxTotals) {
      for (const tax of r.taxes) pair(`${t('Продажи по налогу')} · ${tax.name} (${rate(tax.rate)})`, money(tax.salesAmount));
    }
    for (const tax of r.taxes) pair(`${t('В т. ч.')} ${tax.name} (${rate(tax.rate)})`, money(tax.amount));
  }
  line('solid');

  if (!preliminary) {
    const payments = r.payments.length ? r.payments : r.paymentMethod ? [{ method: r.paymentMethod, amount: r.finalAmount }] : [];
    if (payments.length) {
      blocks.push({ kind: 'text', text: t('Оплата'), size: 12 });
      for (const payment of payments) pair(t(PAYMENT_LABELS[payment.method] ?? '—'), money(payment.amount), 11);
    } else {
      pair(t('Оплата'), '—', 11);
    }
    if (r.loyalty) {
      pair(t('Клиент'), r.loyalty.client);
      if (Number(r.loyalty.earned) > 0) pair(t('Начислено бонусов'), `+${money(r.loyalty.earned)}`);
    }
  }

  if (fiscal) {
    line('dash');
    if (fiscal.fiscalReceiptNumber) pair(t(fiscal.simulated ? 'Тестовый чек №' : 'Фискальный чек №'), fiscal.fiscalReceiptNumber);
    if (fiscal.fiscalSign) pair(t('ФП'), fiscal.fiscalSign);
    const code = fiscal.simulated ? null : fiscalQr(fiscal.qrCode);
    if (code) blocks.push(code);
  }
  if (!preliminary && !fiscal && r.receiptPrintComment && r.comment?.trim()) {
    blocks.push({ kind: 'text', text: `${t('Комментарий')}: ${r.comment.trim()}`, size: 13 });
  }
  line('dash');
  centered(preliminary ? t('Счёт. Не является фискальным документом.') : r.thanks === DEFAULT_RECEIPT_TEXT ? t(r.thanks) : r.thanks, 13);

  return { title: `${kind} ${number}`, blocks };
}

/** With the guest system every guest's dishes stand under the guest and the sum they pay. */
function itemRows(r: ReceiptData): PrintItemRow[] {
  const t: Translate = (text) => (r.receiptLanguage === 'ky' ? KY[text] ?? text : text);
  const row = (item: ReceiptData['items'][number]): PrintItemRow => ({
    cells: [[item.dishVariantNameSnapshot ? `${item.dishNameSnapshot} · ${item.dishVariantNameSnapshot}` : item.dishNameSnapshot,
      ...(item.modifiers ?? []).map(({ name, quantity, amount }) => `+ ${name}${quantity > 1 ? `\u00a0×${quantity}` : ''} ${money(amount)}`)].join('\n'),
      String(item.quantity), money(item.priceSnapshot), money(item.finalPrice)],
  });
  const guests = [...new Set(r.items.map((item) => item.guestNumber ?? 1))].sort((left, right) => left - right);
  if (guests.length < 2 || !r.items.some((item) => item.guestNumber)) return r.items.map(row);
  return guests.flatMap((guest) => {
    const own = r.items.filter((item) => (item.guestNumber ?? 1) === guest);
    const sum = own.reduce((total, item) => total + Number(item.finalPrice), 0);
    return [{ guest: true as const, name: `${t('Гость')} ${guest}`, sum: money(sum) }, ...own.map(row)];
  });
}

/** Dish discounts from the menu, the promotion by its name, then what the guest of ordo + got off or paid with bonuses. */
function discounts(r: ReceiptData) {
  const promotion = Number(r.promotionAmount ?? 0), client = Number(r.loyaltyDiscount ?? 0), bonuses = Number(r.loyaltySpent ?? 0);
  const menu = Math.round((Number(r.discountAmount) - promotion - client - bonuses) * 100) / 100;
  return [
    { name: null, label: 'Скидка', amount: menu },
    { name: r.promotionName || null, label: 'Скидка', amount: promotion },
    { name: null, label: 'Скидка клиента', amount: client },
    { name: null, label: 'Бонусами', amount: bonuses },
  ].filter(({ amount }) => amount > 0);
}

/** The tax service's check code: the register gives either a ready picture or the link to draw. */
function fiscalQr(value?: string): PrintBlock | null {
  if (!value) return null;
  if (value.startsWith('data:image')) return { kind: 'image', data: value, maxWidth: 142, maxHeight: 142, after: 2 };
  try {
    const { size, data } = QRCode.create(value, {}).modules;
    return { kind: 'qr', size: 142, rows: Array.from({ length: size }, (_, y) => Array.from(data.slice(y * size, (y + 1) * size), (dot) => (dot ? '1' : '0')).join('')) };
  } catch {
    return null;
  }
}
