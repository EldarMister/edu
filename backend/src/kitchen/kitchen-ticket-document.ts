import { isOffsiteOrder, offsiteLabel } from '../orders/order-fulfillment';
import { clock, shortNumber, type PrintBlock, type PrintDocumentDto } from '../receipt-prints/receipt-document';

/** A dish as the cook reads it. */
export interface TicketDish {
  name: string;
  quantity: number;
  /** Extras, exclusions, the set's dishes and the comment, one per line. */
  details: string;
}

export interface TicketContent {
  station: string;
  orderNumber: string;
  place: string;
  waiter?: string | null;
  comment: string;
  /** The cook already has a ticket of this order. */
  more: boolean;
  repeat?: boolean;
  added: TicketDish[];
  removed: TicketDish[];
  changed: TicketDish[];
  /** Dishes that went to another table, and where they stood. */
  moved: { from: string; dishes: TicketDish[] } | null;
  /** The comment of the whole order was changed after the first ticket. */
  commentChanged: boolean;
}

const KY: Record<string, string> = {
  'ПОВТОР': 'КАЙТАЛОО',
  'ДОЗАКАЗ': 'КОШУМЧА ЗАКАЗ',
  'ОТМЕНА': 'ЖОККО ЧЫГАРУУ',
  'ИЗМЕНЕНИЕ': 'ӨЗГӨРТҮҮ',
  'ПЕРЕНОС': 'КӨЧҮРҮҮ',
  'Было': 'Мурда',
  'Теперь': 'Азыр',
  'Комментарий к заказу': 'Заказга комментарий',
  'Комментарий к заказу убран': 'Заказдын комментарийи алынды',
  'С собой': 'Алып кетүүгө',
  'Без': 'Кошпогула:',
  'Стол': 'Үстөл',
  'Доставка': 'Жеткирүү',
  'Самовывоз': 'Өзү алып кетүү',
};

export type TicketWords = (text: string) => string;
export const ticketWords = (language?: string | null): TicketWords => (text) => (language === 'ky' ? KY[text] ?? text : text);

export function ticketPlace(order: { source: string; table: { number: number; hall?: { name: string } | null } }, t: TicketWords) {
  if (isOffsiteOrder(order.source)) return t(offsiteLabel(order.source));
  const hall = order.table.hall?.name.trim();
  return `${t('Стол')} ${order.table.number}${hall ? ` · ${hall}` : ''}`;
}

interface TicketItem {
  dishNameSnapshot: string;
  dishVariantNameSnapshot: string | null;
  comment: string | null;
  takeaway: boolean;
  modifierSelections: unknown;
  excludedIngredientNames: unknown;
  setComponents: { action: string; finalNameSnapshot: string | null; finalVariantNameSnapshot: string | null; originalNameSnapshot: string; originalVariantNameSnapshot: string | null; quantity: number }[];
}

export function ticketDishName(item: Pick<TicketItem, 'dishNameSnapshot' | 'dishVariantNameSnapshot'>) {
  return item.dishVariantNameSnapshot ? `${item.dishNameSnapshot} · ${item.dishVariantNameSnapshot}` : item.dishNameSnapshot;
}

export function ticketDetails(item: TicketItem, order: { source: string }, t: TicketWords) {
  const options = Array.isArray(item.modifierSelections)
    ? item.modifierSelections as { name?: string; quantity?: number; replacesIngredientName?: string | null }[] : [];
  const without = Array.isArray(item.excludedIngredientNames) ? item.excludedIngredientNames as string[] : [];
  // A guest of the QR menu is written before the comment: the cook does not need it.
  const comment = (order.source === 'qr' ? item.comment?.replace(/^\s*Гость\s+\d+\s*(·\s*|$)/, '') : item.comment)?.trim();
  return [
    ...item.setComponents.filter(({ action }) => action !== 'removed').map((part) => {
      const [name, size] = part.finalNameSnapshot
        ? [part.finalNameSnapshot, part.finalVariantNameSnapshot] : [part.originalNameSnapshot, part.originalVariantNameSnapshot];
      return `– ${name}${size ? ` · ${size}` : ''}${part.quantity > 1 ? ` ×${part.quantity}` : ''}`;
    }),
    ...options.map(({ name, quantity = 1, replacesIngredientName }) =>
      (replacesIngredientName ? `${replacesIngredientName} → ${name}` : `+ ${name}${quantity > 1 ? ` ×${quantity}` : ''}`)),
    ...without.map((name) => `${t('Без')} ${name}`),
    ...(item.takeaway && !isOffsiteOrder(order.source) ? [t('С собой')] : []),
    ...(comment ? [`« ${comment} »`] : []),
  ].join('\n');
}

/** Large letters: the cook reads the ticket from a rail above the stove. */
export function buildKitchenTicket(ticket: TicketContent, t: TicketWords, now = new Date()): PrintDocumentDto {
  const blocks: PrintBlock[] = [];
  const centered = (text: string, size: number, bold = false, after = 0) => blocks.push({ kind: 'text', text, size, align: 'center', bold, after });
  const line = (style: 'dash' | 'solid' = 'dash') => blocks.push({ kind: 'line', style });
  const list = (dishes: TicketDish[], sign = '') => dishes.forEach(({ name, quantity, details }) => {
    blocks.push({ kind: 'text', text: `${sign}${quantity} × ${name}`, size: 19, bold: true, after: details ? 0 : 7 });
    if (details) blocks.push({ kind: 'text', text: details, size: 16, after: 7 });
  });
  const part = (title: string) => { line('solid'); centered(t(title), 21, true, 5); };
  const number = shortNumber(ticket.orderNumber);

  if (ticket.repeat) centered(t('ПОВТОР'), 21, true, 3);
  centered(ticket.station, 14, true, 2);
  centered(number, 32, true);
  centered(ticket.place, 21, true, 3);
  centered([clock.format(now), ticket.waiter?.trim()].filter(Boolean).join(' · '), 12);

  if (ticket.added.length) {
    if (ticket.more) part('ДОЗАКАЗ'); else line();
    list(ticket.added);
  }
  if (ticket.removed.length) { part('ОТМЕНА'); list(ticket.removed, '−'); }
  if (ticket.changed.length) { part('ИЗМЕНЕНИЕ'); list(ticket.changed); }
  if (ticket.moved) {
    part('ПЕРЕНОС');
    blocks.push({ kind: 'text', text: `${t('Было')}: ${ticket.moved.from}`, size: 16 });
    blocks.push({ kind: 'text', text: `${t('Теперь')}: ${ticket.place}`, size: 16, bold: true, after: 7 });
    list(ticket.moved.dishes);
  }
  if (ticket.commentChanged) part('ИЗМЕНЕНИЕ');
  if (ticket.comment ? ticket.added.length || ticket.commentChanged : ticket.commentChanged) {
    if (!ticket.commentChanged) line();
    blocks.push({ kind: 'text', text: ticket.comment ? `${t('Комментарий к заказу')}: ${ticket.comment}` : t('Комментарий к заказу убран'), size: 16, bold: true });
  }
  return { title: `${ticket.station} ${number}`, blocks };
}

/** The first copy may have come out of the printer after all: the cook must not cook the dishes twice. */
export function repeatedTicket(document: PrintDocumentDto, t: TicketWords): PrintDocumentDto {
  const first = document.blocks[0];
  if (first?.kind === 'text' && first.text === t('ПОВТОР')) return document;
  return { ...document, blocks: [{ kind: 'text', text: t('ПОВТОР'), size: 21, bold: true, align: 'center', after: 3 }, ...document.blocks] };
}
