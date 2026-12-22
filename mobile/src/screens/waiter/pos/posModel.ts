import type { Hall, Order, OrderItem, TableItem } from '@/types';
import { ORDER_TONE, TABLE_TONE, isForeignTable, waiterTableStatus, type StatusTone } from '@/theme/status';
import { displayOrderNumber } from '@/utils/format';
import { ORDER_TYPES, orderType, type OrderType } from '../orderRules';

/** The rules of the wide cash desk without its drawing (PWA features/waiter/pos). */

export type Gap = 2 | 10;

/** Splits `count` cells into pages; a page that is not the only one gives its last cells to the arrows. */
export function gridPages(count: number, capacity: number, pairedArrows: boolean): [number, number][] {
  if (count <= capacity) return [[0, count]];
  const pages: [number, number][] = [];
  for (let start = 0; start < count;) {
    const up = pairedArrows || pages.length > 0 ? 1 : 0;
    const last = !pairedArrows && count - start <= capacity - up;
    const size = Math.max(1, capacity - up - (last ? 0 : 1));
    pages.push([start, Math.min(count, start + size)]);
    start += size;
  }
  return pages;
}

/**
 * How many columns and rows of tiles the area holds. With `fit` and everything on one page there are fewer of both,
 * so the tiles grow to fill the screen (the tables of a hall).
 */
export function gridShape({ count, width, height, columns, minRow, gap, fit = false }: {
  count: number; width: number; height: number; columns: number; minRow: number; gap: number; fit?: boolean;
}) {
  const rows = Math.max(1, Math.floor((height + gap) / (minRow + gap)));
  if (!fit || count === 0 || count > rows * columns || width <= 0) return { columns, rows, scale: 1 };
  // The largest tile that still looks like a tile: a wide strip or a tall column counts by its short side.
  let best = 0;
  let shape = { columns, rows };
  // Never fewer than three columns and two rows: a hall with one table must not turn it into the whole screen.
  for (let c = Math.min(3, columns); c <= columns; c++) {
    const r = Math.max(Math.min(2, rows), Math.ceil(count / c));
    if (r > rows) continue;
    const size = Math.min((width - gap * (c - 1)) / c / 1.5, (height - gap * (r - 1)) / r);
    if (size > best) { best = size; shape = { columns: c, rows: r }; }
  }
  return { ...shape, scale: Math.min(2.4, Math.max(1, best / minRow)) };
}

/** CSS clamp(min, min(width share, height share), max) of a tile's type. */
export const tileType = (min: number, max: number, width: number, height: number, widthShare: number, heightShare: number) =>
  Math.max(min, Math.min(max, Math.min(width * widthShare, height * heightShare)));

// --- The board ---------------------------------------------------------------------------------------------------

export type BoardView = 'orders' | 'tables';
export const SORTS = [
  { key: 'time', label: 'По времени' },
  { key: 'table', label: 'По столам' },
  { key: 'waiter', label: 'По официантам' },
] as const;
export type BoardSort = (typeof SORTS)[number]['key'];
/** The sections of the orders board: every open order, or the orders of one kind. */
export const SECTIONS = [{ value: 'all', label: 'Все заказы' }, ...ORDER_TYPES] as const;
export type BoardSection = 'all' | OrderType;

export const nextSort = (sort: BoardSort): BoardSort => SORTS[(SORTS.findIndex(({ key }) => key === sort) + 1) % SORTS.length].key;

export const needsAttention = (order: Pick<Order, 'requiresWaiterDecision' | 'status'>) =>
  !!order.requiresWaiterDecision || ['ready', 'rejected'].includes(order.status);
/** A guest sent it from the table's QR menu and no waiter took it yet. */
export const unclaimedQr = (order: Pick<Order, 'source' | 'waiter'>) => order.source === 'qr' && !order.waiter;
/** PWA attentionCount: what the bell counts. */
export const attentionCount = (orders: readonly Order[]) => orders.filter((order) => needsAttention(order) || unclaimedQr(order)).length;

/** Why an order carries «!»: the hint shown on tapping the mark. */
export const attentionHint = (order: Pick<Order, 'requiresWaiterDecision' | 'status'>) => order.requiresWaiterDecision
  ? 'Кухня отказала в блюде: решите, убрать его или заменить'
  : order.status === 'ready' ? 'Заказ готов: отнесите гостям' : 'Кухня отказала в заказе';

/** The big number of an order tile: the table in the hall, the order number elsewhere. */
export const placeNumber = (order: Order) => orderType(order.source) === 'dine_in'
  ? order.table.name || String(order.table.number) : displayOrderNumber(order.orderNumber);

/** Whose the order is: its waiter, else where it came from (Atlas, a delivery service, the QR menu of a table). */
export const orderOwner = (order: Order, t: (text: string) => string) => order.waiter?.name
  ?? order.orderSourceNameSnapshot ?? t(order.source === 'qr' ? 'QR-заказ' : 'Онлайн-заказ');

export type TileTone = StatusTone | 'dim' | undefined;
export const orderTone = (order: Order, closed = false): TileTone => closed ? 'dim'
  : order.requiresWaiterDecision ? 'red' : unclaimedQr(order) ? 'green' : ORDER_TONE[order.status];

/** Every waiter with an open order, for the stepper above the tiles. */
export function boardWaiters(orders: readonly Order[]) {
  const names = new Map<string, string>();
  for (const order of orders) if (order.waiter) names.set(order.waiter.id, order.waiter.name);
  return [...names].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
}

/** The next waiter round the ring that includes «Все официанты» (null). */
export function stepWaiter(waiters: readonly { id: string }[], current: string | null, direction: 1 | -1): string | null {
  const ids = [null, ...waiters.map(({ id }) => id)];
  return ids[(Math.max(0, ids.indexOf(current)) + direction + ids.length) % ids.length];
}

export function sectionCounts(orders: readonly Order[]): Record<BoardSection, number> {
  const counts: Record<BoardSection, number> = { all: orders.length, dine_in: 0, delivery: 0, pickup: 0 };
  for (const order of orders) counts[orderType(order.source)]++;
  return counts;
}

const inSection = (order: Order, section: BoardSection) => section === 'all' || orderType(order.source) === section;

export function boardOrders(orders: readonly Order[], { section, waiterId, attentionOnly, query, sort }: {
  section: BoardSection; waiterId: string | null; attentionOnly: boolean; query: string; sort: BoardSort;
}): Order[] {
  const text = query.trim().toLowerCase();
  return orders.filter((order) => inSection(order, section)
    && (!waiterId || order.waiter?.id === waiterId)
    && (!attentionOnly || needsAttention(order) || unclaimedQr(order))
    && (!text || [placeNumber(order), displayOrderNumber(order.orderNumber), order.waiter?.name ?? '', order.table.hall?.name ?? '']
      .some((value) => value.toLowerCase().includes(text)))).sort((a, b) => {
    if (sort === 'table') return orderType(a.source).localeCompare(orderType(b.source)) || a.table.number - b.table.number;
    if (sort === 'waiter') return (a.waiter?.name ?? '').localeCompare(b.waiter?.name ?? '', 'ru') || a.table.number - b.table.number;
    return Number(needsAttention(b)) - Number(needsAttention(a)) || new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });
}

/** The last closed order stands at the end of the board while nothing narrows it down to something else. */
export const showsLastClosed = (order: Order | null | undefined, { section, waiterId, attentionOnly, query }: {
  section: BoardSection; waiterId: string | null; attentionOnly: boolean; query: string;
}) => !!order && !query.trim() && !attentionOnly && inSection(order, section) && (!waiterId || order.waiter?.id === waiterId);

/** The green tiles in front of the orders: a table order is not started from delivery, nor a check without a table in the hall. */
export function newTiles(view: BoardView, section: BoardSection, query: string, quickCheck: boolean): ('new' | 'quick')[] {
  if (view !== 'orders' || query.trim()) return [];
  return [
    ...(section === 'all' || section === 'dine_in' ? ['new' as const] : []),
    ...(quickCheck && section !== 'dine_in' ? ['quick' as const] : []),
  ];
}

/** The newest open order of every hall table (the active list comes newest first). */
export function ordersByTable(orders: readonly Order[]): Map<string, Order> {
  const map = new Map<string, Order>();
  for (const order of orders) if (orderType(order.source) === 'dine_in' && !map.has(order.table.id)) map.set(order.table.id, order);
  return map;
}

export const boardTables = (hall: Hall | undefined, query: string) => {
  const text = query.trim().toLowerCase();
  return (hall?.tables ?? []).filter((table) => !text || (table.name ?? '').toLowerCase().includes(text) || String(table.number).includes(text));
};

/** What a table tile shows; someone else's table shows only that it is taken: no order, sum or time. */
export function tableTile(table: TableItem, orders: Map<string, Order>, viewerId: string | null) {
  const status = waiterTableStatus(table, viewerId);
  const foreign = isForeignTable(table, viewerId);
  return { status, foreign, tone: TABLE_TONE[status] as TileTone, order: foreign ? undefined : orders.get(table.id) };
}

// --- The order ---------------------------------------------------------------------------------------------------

export type PosAction = { key: string; label: string; onPress: () => void; disabled?: boolean; active?: boolean };

/** Up to two actions stand on the row; more of them leave the first one and the rest behind «Ещё». */
export const shownActions = (actions: readonly PosAction[]) => actions.length > 2
  ? { shown: actions.slice(0, 1), more: actions.slice(1) } : { shown: [...actions], more: [] };

/** A dish that no longer counts in the order's sum and quantity. */
export const inactiveItem = (item: Pick<OrderItem, 'status'>) => item.status === 'cancelled' || item.status === 'rejected';

/** PWA roundOrderAmount: whole soms, down. */
export const roundOrderAmount = (amount: number) => Math.floor(Math.round(amount * 100) / 100);

/** «Итого» / «Оплата»: the sent order with the dishes picked on top of it, rounded the way the order is. */
export function orderTotal(order: Pick<Order, 'finalAmount' | 'roundOrderTotal' | 'roundingAmount'> | undefined, draft: { count: number; final: number }) {
  if (!order) return draft.final;
  const amount = Number(order.finalAmount);
  if (!draft.count) return amount;
  return order.roundOrderTotal ? roundOrderAmount(amount + Number(order.roundingAmount ?? 0) + draft.final) : amount + draft.final;
}

/** Every dish went to the guests (or was cancelled): the order can be paid without passing «Подан» by hand. */
export const allItemsServed = (order: Pick<Order, 'items'>) =>
  order.items.every((item) => item.status === 'served' || inactiveItem(item));

/** The green «Оплата» tile: only for the one who takes the money, never for an order paid in its delivery app. */
export function orderPayable(order: Order | undefined, { canTakePayment, paidOutside, owned }: {
  canTakePayment: boolean; paidOutside: boolean; owned: boolean;
}) {
  return !!order && canTakePayment && !paidOutside && owned
    && (order.status === 'waiting_payment' || (order.status === 'served' && allItemsServed(order)));
}

/** The neighbour in the row of checks an order was split into. */
export const stepCheck = <T,>(checks: readonly T[], index: number, direction: 1 | -1): T => checks[(index + direction + checks.length) % checks.length];

/**
 * A key of the number pad. The number shown on opening is the current one: the first key replaces it, as on a cash
 * register. An answer of null leaves the number as it is.
 */
export function pressDigit(value: string, digit: string, { untouched, maxLength = 4 }: { untouched: boolean; maxLength?: number }): string | null {
  const current = untouched ? '' : value;
  if (digit === ',' ? current.includes(',') : current.replace(',', '').length >= maxLength) return null;
  return current === '0' && digit !== ',' ? digit : (current || (digit === ',' ? '0' : '')) + digit;
}

/** Fills a side up to whole rows with empty tiles, so the block keeps its size: at least `least`, a multiple of `columns`. */
export const paddedCells = (count: number, least: number, columns: number) =>
  Math.max(least, Math.ceil(count / columns) * columns) - count;
