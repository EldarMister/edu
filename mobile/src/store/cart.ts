import { create } from 'zustand';
import type { CartLine, Dish, DishVariant, Order } from '@/types';
import { dishUnitPrice, makeIdempotencyKey } from '@/utils/format';
import { calcSetPrice } from '@/utils/set';

export type CartModifiers = Pick<CartLine, 'modifierSelections' | 'excludedIngredientIds' | 'excludedIngredientNames'>;

/** Цена линии с учётом варианта и количества. */
export function linePrice(line: CartLine): number {
  return cartLineUnitPrice(line) * line.quantity;
}

export function cartLineKey(line: CartLine): string {
  return line.lineId ?? cartLineIdentity(line);
}

/** PWA cartLineKeyFromParts: dish, variant, weight and modifiers, ignoring a replacement lineId. */
export function cartLineIdentity(line: CartLine): string {
  const selected = (line.modifierSelections ?? []).map(({ optionId, quantity }) => `${optionId}:${quantity}`).sort().join(',');
  const excluded = (line.excludedIngredientIds ?? []).slice().sort().join(',');
  return `${line.dish.id}:${line.variant?.id ?? 'base'}:${line.weightGrams ?? 'fixed'}:${selected}:${excluded}`;
}

export function cartLineName(line: CartLine): string {
  if (line.set) return line.dish.name;
  if (line.variant) return `${line.dish.name} · ${line.variant.name}`;
  if (line.weightGrams) return `${line.dish.name} · ${formatWeightedAmount(line.weightGrams, line.dish.weightedMeasure)}`;
  return line.dish.name;
}

export function formatWeightedAmount(amount: number, measure: Dish['weightedMeasure'] = 'weight') {
  const volume = measure === 'volume';
  if (amount < 1000) return `${amount} ${volume ? 'мл' : 'г'}`;
  const scaled = amount / 1000;
  const value = Number.isInteger(scaled) ? String(scaled) : scaled.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  return `${value} ${volume ? 'л' : 'кг'}`;
}

export function cartLineUnitPrice(line: CartLine): number {
  const weightedBase = line.dish.isWeighted && line.weightGrams
    ? Number(line.dish.price) * line.weightGrams / (line.dish.weightedPriceBase ?? 100)
    : undefined;
  const extra = (line.modifierSelections ?? []).reduce((sum, option) => sum + Number(option.price) * option.quantity, 0);
  const base = dishUnitPrice(
    String((weightedBase ?? Number(line.variant?.price ?? line.dish.price)) + extra),
    line.dish.discountType,
    line.dish.discountValue,
  );
  return line.set ? calcSetPrice(String(base), line.set.components) : base;
}

export function cartTotal(lines: CartLine[]): number {
  return lines.reduce((sum, line) => sum + linePrice(line), 0);
}

export function cartTotals(lines: CartLine[], round: boolean = false) {
  const subtotal = Math.round(cartTotal(lines) * 100) / 100;
  const total = round ? Math.floor(subtotal) : subtotal;
  const rounding = Math.round((subtotal - total) * 100) / 100;
  return { total, rounding };
}

/**
 * PWA tableGuestNumbers: the guests of a table, those with dishes sent or picked and those just added, «Гость 1» at
 * the least. Any guest can go, the first one too; with no guest left the order starts again from «Гость 1».
 */
export function tableGuestNumbers(sent: readonly { guestNumber?: number | null }[], lines: readonly CartLine[], guests: readonly number[] = []) {
  const numbers = [...new Set([...sent.map((item) => item.guestNumber ?? 1), ...lines.map((line) => line.guestNumber ?? 1), ...guests])];
  return numbers.length ? numbers.sort((left, right) => left - right) : [1];
}

/** The guest the menu adds to: the one picked while still at the table, otherwise the last one. */
export function currentTableGuest(guestList: readonly number[], guest?: number | null) {
  return guest && guestList.includes(guest) ? guest : guestList[guestList.length - 1];
}

export type CartTable = { id: string; number: number; name?: string | null; hallName?: string };

const DELIVERY_CART_PREFIX = 'delivery-cart:';
export const NEW_DELIVERY_CART = { id: `${DELIVERY_CART_PREFIX}new`, number: 0 };

export function orderCartDestination(order: Order) {
  return {
    id: (order.source === 'delivery' || order.source === 'pickup') ? `${DELIVERY_CART_PREFIX}${order.id}` : order.table.id,
    number: order.table.number,
    name: order.table.name,
    hallName: order.table.hall?.name,
  };
}

export function isDeliveryCart(id: string | null) {
  return !!id?.startsWith(DELIVERY_CART_PREFIX);
}

interface CartState {
  pendingTables: Record<string, CartLine[]>;
  beginSubmission: (tableId: string) => boolean;
  endSubmission: (tableId: string, submittedLines: CartLine[]) => void;
  completeSubmission: (tableId: string, submittedLines: CartLine[], orderId: string) => boolean;
  lines: CartLine[];
  comment: string;
  /** Открыто ли поле комментария. Закрытое поле не уходит с заказом,
   *  но текст сохраняется (снова покажется при открытии). */
  commentOpen: boolean;
  carts: Record<string, TableCart>;
  /** Гостевая система (Настройки → Заказы): новые блюда стола записываются на выбранного гостя. */
  guestMode: boolean;
  setGuestMode: (on: boolean) => void;
  /** Выбранный гость стола и гости, добавленные в этом черновике. */
  guest: number | null;
  guests: number[];
  setGuest: (guest: number) => void;
  /** Новый гость стола: сразу выбран, блюда меню пойдут ему. */
  addGuest: (guest: number) => void;
  /** Убирает гостя и его неотправленные блюда (кроме тех, что нельзя отменить). */
  removeGuest: (guest: number) => void;
  /** Выбранный стол (контекст меню/корзины), как в PWA. */
  tableId: string | null;
  tableNumber: number | null;
  /** Собственное имя стола (PWA tableLabel: имя или «Стол N»). */
  tableName: string | null;
  hallName: string | null;
  /** Активный заказ стола — режим «добавить к заказу» вместо «создать». */
  activeOrderId: string | null;
  /** Редактирование существующего заказа через PATCH /orders/:id. */
  editingOrderId: string | null;
  editingOrderNumber: string | null;
  selectTable: (table: CartTable, activeOrderId?: string | null) => void;
  moveDraftTo: (table: CartTable, activeOrderId?: string | null) => void;
  clearTable: () => void;
  startEditing: (
    table: CartTable,
    order: { id: string; orderNumber: string; comment?: string | null },
    lines: CartLine[],
  ) => void;
  cancelEditing: () => void;
  replaceLines: (lines: CartLine[], comment?: string | null) => void;
  setOrderComment: (comment: string) => void;
  /** Показать/скрыть поле комментария (закрытое не уходит с заказом). */
  setCommentOpen: (open: boolean) => void;
  add: (dish: Dish, variant?: DishVariant, weightGrams?: number, modifiers?: CartModifiers) => void;
  addLine: (line: CartLine) => void;
  setQuantity: (index: number, quantity: number) => void;
  setComment: (index: number, comment: string) => void;
  /** Новая позиция (без orderItemId) берёт и размер, выбранный в окне модификаторов. */
  setLineModifiers: (key: string, modifiers: CartModifiers, variant?: DishVariant) => void;
  setTakeaway: (index: number, takeaway: boolean) => void;
  setAllTakeaway: (takeaway: boolean) => void;
  remove: (index: number) => void;
  clear: () => void;
  resetAll: () => void;
  total: () => number;
  count: () => number;
}

/** Ключ слияния обычных позиций (сеты не сливаются — у них lineId). */
interface TableCart {
  lines: CartLine[];
  comment: string;
  commentOpen?: boolean;
  editingOrderId?: string | null;
  editingOrderNumber?: string | null;
  guest?: number | null;
  guests?: number[];
}

const EMPTY_CART: TableCart = { lines: [], comment: '' };

function syncActiveCart(
  tableId: string | null,
  carts: Record<string, TableCart>,
  lines: CartLine[],
  comment: string,
  context: Pick<CartState, 'commentOpen' | 'editingOrderId' | 'editingOrderNumber'> & Partial<Pick<CartState, 'guest' | 'guests'>>,
) {
  if (!tableId) return { carts };
  return { carts: { ...carts, [tableId]: { lines, comment, commentOpen: context.commentOpen, editingOrderId: context.editingOrderId,
    editingOrderNumber: context.editingOrderNumber, guest: context.guest ?? null, guests: context.guests ?? [] } } };
}

/** The guest a new dish is written to: only at a table, while the guest system is on. */
function lineGuest(s: CartState) {
  return s.guestMode && s.tableId && !isDeliveryCart(s.tableId) ? s.guest ?? 1 : undefined;
}

export const useCart = create<CartState>((set, get) => ({
  pendingTables: {},
  beginSubmission: (tableId) => {
    const current = get();
    if (current.tableId !== tableId || current.pendingTables[tableId]) return false;
    set((s) => ({ pendingTables: { ...s.pendingTables, [tableId]: current.lines } }));
    return true;
  },
  endSubmission: (tableId, submittedLines) => set((s) => {
    if (s.pendingTables[tableId] !== submittedLines) return s;
    const pendingTables = { ...s.pendingTables };
    delete pendingTables[tableId];
    return { pendingTables };
  }),
  completeSubmission: (tableId, submittedLines, orderId) => {
    let cleared = false;
    set((s) => {
      const active = s.tableId === tableId;
      const current = active ? s.lines : s.carts[tableId]?.lines;
      // A late response owns only the submitted draft version, never another table.
      if (s.pendingTables[tableId] !== submittedLines || current !== submittedLines) return s;
      cleared = true;
      const carts = { ...s.carts };
      delete carts[tableId];
      if (active && tableId === NEW_DELIVERY_CART.id) {
        return {
          carts, tableId: null, tableNumber: null, tableName: null, hallName: null, activeOrderId: null,
          lines: [], comment: '', commentOpen: false, editingOrderId: null, editingOrderNumber: null, guest: null, guests: [],
        };
      }
      return active
        ? { carts, lines: [], comment: '', commentOpen: false, editingOrderId: null, editingOrderNumber: null, activeOrderId: orderId, guest: null, guests: [] }
        : { carts };
    });
    return cleared;
  },
  lines: [],
  comment: '',
  commentOpen: false,
  carts: {},
  guestMode: false,
  setGuestMode: (guestMode) => set({ guestMode }),
  guest: null,
  guests: [],
  setGuest: (guest) => set((s) => s.tableId && s.pendingTables[s.tableId] ? s
    : ({ guest, ...syncActiveCart(s.tableId, s.carts, s.lines, s.comment, { ...s, guest }) })),
  addGuest: (guest) => set((s) => {
    if (s.tableId && s.pendingTables[s.tableId]) return s;
    const guests = [...new Set([...s.guests, guest])];
    return { guest, guests, ...syncActiveCart(s.tableId, s.carts, s.lines, s.comment, { ...s, guest, guests }) };
  }),
  removeGuest: (guest) => set((s) => {
    if (s.tableId && s.pendingTables[s.tableId]) return s;
    const lines = s.lines.filter((line) => (line.guestNumber ?? 1) !== guest || line.editAllowed === false || line.cancelAllowed === false);
    const guests = s.guests.filter((number) => number !== guest);
    const next = s.guest === guest ? null : s.guest;
    return { lines, guests, guest: next, ...syncActiveCart(s.tableId, s.carts, lines, s.comment, { ...s, guest: next, guests }) };
  }),
  tableId: null,
  tableNumber: null,
  tableName: null,
  hallName: null,
  activeOrderId: null,
  editingOrderId: null,
  editingOrderNumber: null,
  selectTable: (table, activeOrderId = null) =>
    set((s) => {
      const saved = s.carts[table.id] ?? EMPTY_CART;
      // An edit must never be reinterpreted as new items after switching tables.
      const stale = !s.pendingTables[table.id] && saved.editingOrderId && saved.editingOrderId !== activeOrderId;
      const restored = stale ? EMPTY_CART : saved;
      // Sent order items (orderItemId) belong to an edit only; outside one they are never offered again.
      const cart = restored.editingOrderId || !restored.lines.some((line) => line.orderItemId) ? restored
        : { ...restored, lines: restored.lines.filter((line) => !line.orderItemId) };
      return {
        tableId: table.id,
        tableNumber: table.number,
        tableName: table.name ?? null,
        hallName: table.hallName ?? null,
        activeOrderId,
        editingOrderId: cart.editingOrderId ?? null,
        editingOrderNumber: cart.editingOrderNumber ?? null,
        lines: cart.lines,
        comment: cart.comment,
        commentOpen: cart.commentOpen ?? (cart.comment ?? '').trim().length > 0,
        guest: cart.guest ?? null,
        guests: cart.guests ?? [],
      };
    }),
  moveDraftTo: (table, activeOrderId = null) =>
    set((s) => {
      if (s.tableId && s.pendingTables[s.tableId]) return s;
      if (s.editingOrderId || s.pendingTables[table.id]) return s;
      // Guests are a table's own: a draft moved to a delivery keeps its dishes, not its guests.
      const delivery = isDeliveryCart(table.id);
      const lines = delivery && s.lines.some((line) => line.guestNumber) ? s.lines.map(({ guestNumber: _guest, ...line }) => line) : s.lines;
      const draft = { lines, comment: s.comment, commentOpen: s.commentOpen, guest: delivery ? null : s.guest, guests: delivery ? [] : s.guests };
      const carts = { ...s.carts };
      if (s.tableId) delete carts[s.tableId];
      carts[table.id] = draft;
      return {
        tableId: table.id,
        tableNumber: table.number,
        tableName: table.name ?? null,
        hallName: table.hallName ?? null,
        activeOrderId,
        editingOrderId: null,
        editingOrderNumber: null,
        lines: draft.lines,
        comment: draft.comment,
        commentOpen: draft.commentOpen,
        guest: draft.guest,
        guests: draft.guests,
        carts,
      };
    }),
  clearTable: () =>
    set((s) => s.tableId && s.pendingTables[s.tableId] ? s : ({
      tableId: null,
      tableNumber: null,
      tableName: null,
      hallName: null,
      activeOrderId: null,
      editingOrderId: null,
      editingOrderNumber: null,
      lines: [],
      comment: '',
      commentOpen: false,
      guest: null,
      guests: [],
      ...syncActiveCart(s.tableId, s.carts, [], '', { commentOpen: false, editingOrderId: null, editingOrderNumber: null }),
    })),
  startEditing: (table, order, lines) =>
    set((s) => s.pendingTables[table.id] ? s : ({
      tableId: table.id,
      tableNumber: table.number,
      tableName: table.name ?? null,
      hallName: table.hallName ?? null,
      activeOrderId: order.id,
      editingOrderId: order.id,
      editingOrderNumber: order.orderNumber,
      lines,
      comment: order.comment ?? '',
      commentOpen: (order.comment ?? '').trim().length > 0,
      guest: null,
      guests: [],
      ...syncActiveCart(table.id, s.carts, lines, order.comment ?? '', { commentOpen: (order.comment ?? '').trim().length > 0, editingOrderId: order.id, editingOrderNumber: order.orderNumber }),
    })),
  cancelEditing: () =>
    set((s) => s.tableId && s.pendingTables[s.tableId] ? s : ({
      editingOrderId: null,
      editingOrderNumber: null,
      lines: [],
      comment: '',
      commentOpen: false,
      guest: null,
      guests: [],
      ...syncActiveCart(s.tableId, s.carts, [], '', { commentOpen: false, editingOrderId: null, editingOrderNumber: null }),
    })),
  replaceLines: (lines, comment = '') =>
    set((s) => s.tableId && s.pendingTables[s.tableId] ? s : ({
      lines,
      comment: comment ?? '',
      commentOpen: (comment ?? '').trim().length > 0,
      ...syncActiveCart(s.tableId, s.carts, lines, comment ?? '', { ...s, commentOpen: (comment ?? '').trim().length > 0 }),
    })),
  setOrderComment: (comment) =>
    set((s) => s.tableId && s.pendingTables[s.tableId] ? s : ({
      comment,
      ...syncActiveCart(s.tableId, s.carts, s.lines, comment, s),
    })),
  setCommentOpen: (open) => set((s) => s.tableId && s.pendingTables[s.tableId] ? s : ({ commentOpen: open, ...syncActiveCart(s.tableId, s.carts, s.lines, s.comment, { ...s, commentOpen: open }) })),
  add: (dish, variant, weightGrams, modifiers) =>
    set((s) => {
      if (s.tableId && s.pendingTables[s.tableId]) return s;
      const guestNumber = lineGuest(s);
      const newLine: CartLine = { dish, variant, weightGrams, quantity: 1, ...modifiers, ...(guestNumber ? { guestNumber } : {}) };
      const key = cartLineIdentity(newLine);
      // A guest's dish never merges with the same dish of another guest.
      const idx = s.lines.findIndex((line) => !line.set && !line.orderItemId && cartLineKey(line) === key && line.guestNumber === guestNumber);
      let lines: CartLine[];
      if (idx >= 0) {
        lines = [...s.lines];
        lines[idx] = { ...lines[idx], quantity: lines[idx].quantity + 1 };
      } else {
        lines = [...s.lines, newLine];
      }
      return { lines, ...syncActiveCart(s.tableId, s.carts, lines, s.comment, s) };
    }),
  addLine: (line) =>
    set((s) => {
      if (s.tableId && s.pendingTables[s.tableId]) return s;
      const guestNumber = line.guestNumber ?? lineGuest(s);
      const lines = [...s.lines, guestNumber ? { ...line, guestNumber } : line];
      return { lines, ...syncActiveCart(s.tableId, s.carts, lines, s.comment, s) };
    }),
  setQuantity: (index, quantity) =>
    set((s) => {
      if (s.tableId && s.pendingTables[s.tableId]) return s;
      const current = s.lines[index];
      if (!current || !Number.isFinite(quantity) || current.editAllowed === false || (quantity < current.quantity && current.cancelAllowed === false)) return s;
      if (quantity <= 0) {
        const lines = s.lines.filter((_, i) => i !== index);
        return { lines, ...syncActiveCart(s.tableId, s.carts, lines, s.comment, s) };
      }
      const lines = [...s.lines];
      lines[index] = { ...lines[index], quantity };
      return { lines, ...syncActiveCart(s.tableId, s.carts, lines, s.comment, s) };
    }),
  setComment: (index, comment) =>
    set((s) => {
      if (s.tableId && s.pendingTables[s.tableId]) return s;
      if (!s.lines[index] || s.lines[index].editAllowed === false) return s;
      const lines = [...s.lines];
      lines[index] = { ...lines[index], comment };
      return { lines, ...syncActiveCart(s.tableId, s.carts, lines, s.comment, s) };
    }),
  setLineModifiers: (key, modifiers, variant) =>
    set((s) => {
      if (s.tableId && s.pendingTables[s.tableId]) return s;
      const index = s.lines.findIndex((line) => cartLineKey(line) === key);
      const current = s.lines[index];
      if (!current || current.editAllowed === false || current.cancelAllowed === false) return s;
      const lines = [...s.lines];
      lines[index] = { ...current, ...modifiers, variant: !current.orderItemId && variant ? variant : current.variant,
        lineId: current.lineId ?? makeIdempotencyKey() };
      return { lines, ...syncActiveCart(s.tableId, s.carts, lines, s.comment, s) };
    }),
  setTakeaway: (index, takeaway) =>
    set((s) => {
      if (s.tableId && s.pendingTables[s.tableId]) return s;
      if (!s.lines[index] || s.lines[index].editAllowed === false) return s;
      const lines = [...s.lines];
      lines[index] = { ...lines[index], takeaway };
      return { lines, ...syncActiveCart(s.tableId, s.carts, lines, s.comment, s) };
    }),
  setAllTakeaway: (takeaway) =>
    set((s) => {
      if (s.tableId && s.pendingTables[s.tableId]) return s;
      const lines = s.lines.map((line) => line.editAllowed === false ? line : ({ ...line, takeaway }));
      return { lines, ...syncActiveCart(s.tableId, s.carts, lines, s.comment, s) };
    }),
  remove: (index) =>
    set((s) => {
      if (s.tableId && s.pendingTables[s.tableId]) return s;
      if (!s.lines[index] || s.lines[index].editAllowed === false || s.lines[index].cancelAllowed === false) return s;
      const lines = s.lines.filter((_, i) => i !== index);
      return { lines, ...syncActiveCart(s.tableId, s.carts, lines, s.comment, s) };
    }),
  clear: () =>
    set((s) => {
      if (s.tableId && s.pendingTables[s.tableId]) return s;
      const carts = { ...s.carts };
      if (s.tableId) delete carts[s.tableId];
      return { lines: [], comment: '', commentOpen: false, carts, editingOrderId: null, editingOrderNumber: null, guest: null, guests: [] };
    }),
  resetAll: () => set({ guest: null, guests: [], pendingTables: {}, lines: [], comment: '', commentOpen: false, carts: {}, tableId: null, tableNumber: null, hallName: null, activeOrderId: null, editingOrderId: null, editingOrderNumber: null }),
  total: () => cartTotal(get().lines),
  count: () => get().lines.reduce((sum, l) => sum + l.quantity, 0),
}));
