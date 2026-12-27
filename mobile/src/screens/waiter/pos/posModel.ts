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

/** The screens of the till's bottom bar. */
export type BoardView = 'orders' | 'tables' | 'archive';
export const VIEWS: readonly { key: BoardView; label: string }[] = [
  { key: 'orders', label: 'Заказы' },
  { key: 'tables', label: 'Столы' },
  { key: 'archive', label: 'Архив чеков' },
];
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
/** PWA ordersAttentionCount: what the bell counts. Touching it shows the unclaimed QR orders as well. */
export const attentionCount = (orders: readonly Order[]) => orders.filter(needsAttention).length;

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

/** The dishes of the tiles on the right: of the picked category with those inside it, or found by name; the ones out of the menu go last. */
export function menuDishes<T extends { name: string; categoryId: string; isAvailable: boolean }>(dishes: readonly T[], scope: ReadonlySet<string> | null, query: string): T[] {
  const text = query.trim().toLowerCase();
  const matching = dishes.filter((dish) => (!scope || scope.has(dish.categoryId)) && (!text || dish.name.toLowerCase().includes(text)));
  return [...matching.filter((dish) => dish.isAvailable), ...matching.filter((dish) => !dish.isAvailable)];
}

/** A dish with nothing left in stock: with sizes, when every size has run out. */
export function dishOutOfStock(dish: { trackInventory?: boolean; stock?: number | null; variants: readonly { stock?: number | null }[] }) {
  const gone = (stock?: number | null) => typeof stock === 'number' && stock <= 0;
  return !!dish.trackInventory && (dish.variants.length ? dish.variants.every(({ stock }) => gone(stock)) : gone(dish.stock));
}

/** Which side works beside the order: the menu, unless nothing can be added; the tiles of a dish go with the dish. */
export type PosSide = 'menu' | 'details' | 'line';
export const orderSide = (chosen: PosSide, { line, hasDetails, menuEnabled }: { line: boolean; hasDetails: boolean; menuEnabled: boolean }): PosSide =>
  chosen === 'line' ? line ? 'line' : 'menu'
    : chosen === 'details' ? hasDetails ? 'details' : 'menu'
    : menuEnabled || !hasDetails ? 'menu' : 'details';

/** A touch on a sent dish: the first one opens the actions with this dish alone, the next ones add and take dishes away. */
export const toggleSentItem = (ids: readonly string[], id: string, open: boolean) =>
  !open ? [id] : ids.includes(id) ? ids.filter((value) => value !== id) : [...ids, id];

export type DetailTile = { key: 'takeaway' | 'pack' | 'refund' | 'cancel' | 'move' | 'all' | 'none'; label: string; disabled: boolean; kind?: 'accent' | 'red' };

/** The tiles for the dishes picked in the list. `chosen` are the picked ones something can still be done with. */
export function detailTiles({ chosen, actionable, closed, offsite, canPack, canMove, fixedComposition, cancelPending }: {
  chosen: readonly Pick<OrderItem, 'takeaway' | 'packed'>[]; actionable: number; closed: boolean; offsite: boolean;
  canPack: boolean; canMove: boolean; fixedComposition: boolean; cancelPending: boolean;
}): DetailTile[] {
  const none = !chosen.length;
  const allTakeaway = !none && chosen.every((item) => item.takeaway);
  const allPacked = !none && chosen.every((item) => item.packed);
  return [
    // In a delivery or pickup order every dish is takeaway already: there is nothing to switch.
    ...(offsite ? [] : [{ key: 'takeaway' as const, label: 'С собой', disabled: none, kind: allTakeaway ? 'accent' as const : undefined }]),
    ...(canPack ? [{ key: 'pack' as const, label: allPacked ? 'Упаковано' : 'Упаковать', disabled: none || allPacked }] : []),
    // A refund goes for one dish or for all of them; an Atlas order is cancelled only as a whole.
    ...(closed ? [{ key: 'refund' as const, label: 'Возврат', disabled: chosen.length !== 1 && chosen.length !== actionable }]
      : fixedComposition ? []
      : [{ key: 'cancel' as const, label: chosen.length > 1 ? 'Отменить блюда' : 'Отменить блюдо', disabled: none || cancelPending, kind: 'red' as const }]),
    ...(canMove ? [{ key: 'move' as const, label: 'Перенести на стол', disabled: none }] : []),
    { key: 'all', label: 'Выбрать все блюда', disabled: chosen.length === actionable },
    { key: 'none', label: 'Снять выбор', disabled: false },
  ];
}

/** The bill can be printed while the order is in work and taken by a waiter. */
export const billPrintable = (order: Pick<Order, 'status' | 'requiresWaiterDecision' | 'source' | 'waiter'>) =>
  ['sent_to_kitchen', 'accepted_by_kitchen', 'cooking', 'ready', 'picked_up', 'partially_rejected', 'served', 'waiting_payment'].includes(order.status)
  && !order.requiresWaiterDecision && !unclaimedQr(order);

/** What can be done with an order as a whole, in the order of the tiles (PWA posOrderScreen). */
export function orderActions(state: {
  order?: Pick<Order, 'status'>; editing: boolean; closed: boolean; ownsDraft: boolean; menuEnabled: boolean; dineIn: boolean; atlas: boolean;
  /** A table of the hall is being served. */
  table: boolean;
  printable: boolean; canPrint: boolean;
  /** The bill of a paid order: whoever prints alone or sees every order; a plain waiter asks only for its check. */
  canPrintBill: boolean; printing: boolean; sources: boolean;
  /** The order went to a station that works by tickets. */
  tickets?: { busy: boolean };
  lines: number; allTakeaway: boolean; submitting: boolean; draftLocked: boolean;
}): Omit<PosAction, 'onPress'>[] {
  const { order, editing, closed, ownsDraft, menuEnabled, lines, printing } = state;
  const open = !!order && !editing && !closed && ownsDraft;
  return [
    ...(editing ? [{ key: 'cancel-edit', label: 'Отменить изменения' }] : []),
    ...(open && state.printable && state.canPrint ? [{ key: 'precheck', label: 'Счёт', disabled: printing }] : []),
    ...(open && !state.atlas ? [{ key: 'edit', label: 'Изменить заказ' }] : []),
    ...(open && state.tickets ? [{ key: 'tickets', label: 'Повторить бегунок', disabled: state.tickets.busy }] : []),
    ...(order?.status === 'paid' && !editing && state.canPrint ? [
      ...(state.canPrintBill ? [{ key: 'print-bill', label: 'Печать счёта', disabled: printing }] : []),
      { key: 'print-receipt', label: 'Печать чека', disabled: printing },
    ] : []),
    ...(menuEnabled && !order && state.sources ? [{ key: 'source', label: 'Источник заказа', disabled: lines > 0 || state.submitting }] : []),
    ...(menuEnabled && state.dineIn && lines > 0 ? [{ key: 'takeaway', label: 'Всё с собой', active: state.allTakeaway }] : []),
    ...(state.table && ownsDraft && !editing ? [
      { key: 'move', label: 'Пересадить' }, { key: 'transfer', label: 'Передать стол' }, { key: 'close', label: 'Закрыть стол' },
    ] : []),
    ...(open ? [{ key: 'cancel', label: 'Отменить заказ' }] : []),
    ...(lines > 0 && !editing && ownsDraft ? [{ key: 'clear', label: 'Очистить черновик', disabled: state.draftLocked }] : []),
  ];
}

/** PWA lib/menu-category-scope: a category shows its own dishes and those of the categories inside it. */
export const menuCategoryScope = (categories: readonly { id: string; ancestorIds?: string[] }[], selected: string) =>
  new Set([selected, ...categories.filter(({ ancestorIds }) => ancestorIds?.includes(selected)).map(({ id }) => id)]);

/** The arrows over the tables go round the halls. */
export const stepHall = (halls: readonly { id: string }[], current: string | undefined, direction: 1 | -1) =>
  halls[(Math.max(0, halls.findIndex(({ id }) => id === current)) + direction + halls.length) % halls.length].id;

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
