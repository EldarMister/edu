import { create } from 'zustand';
import type { CartLine, CartSetComponent, Dish, DishVariant } from '@/types';
import { dishUnitPrice, roundOrderAmount } from '@/lib/format';

interface CartDraft {
  orderSourceId: string | null;
  lines: CartLine[];
  comment: string;
  // Открыто ли поле комментария. Закрытое поле НЕ отправляется с заказом,
  // но текст сохраняется (снова покажется при открытии).
  commentOpen: boolean;
  /** Гостевая система: гость, которому идут новые блюда, и гости, добавленные кнопкой, пока без блюд. */
  guest?: number;
  guests?: number[];
}

export type CartModifiers = Pick<CartLine, 'modifierSelections' | 'excludedIngredientIds' | 'excludedIngredientNames'>;

type CartTarget = { kind: 'table'; tableId: string } | { kind: 'delivery'; orderId?: string };

interface CartState {
  editingOrderId: string | null;
  endEditing: () => void;
  target: CartTarget | null;
  orderSourceId: string | null;
  setOrderSource: (id: string | null) => void;
  // Зеркало активной корзины для меню и панели заказа.
  lines: CartLine[];
  comment: string;
  commentOpen: boolean;
  carts: Record<string, CartDraft>;
  /** Гостевая система (касса и телефон официанта): блюда стола записываются на выбранного гостя. */
  guestMode: boolean;
  setGuestMode: (on: boolean) => void;
  guest?: number;
  guests?: number[];
  setGuest: (guest: number) => void;
  /** Новый гость стола: сразу выбран, блюда меню пойдут ему. */
  /** A new guest. `shown` — the guests on screen now: they are kept, so «Гость 1» with no dishes yet does not vanish. */
  addGuest: (guest: number, shown?: readonly number[]) => void;
  /** Убирает гостя и его неотправленные блюда (кроме тех, что нельзя отменить). */
  removeGuest: (guest: number) => void;
  select: (target: CartTarget | null) => void;
  selectTable: (tableId: string) => void;
  // Переносит текущий черновик корзины на другой стол (смена стола на экране меню).
  moveDraftTo: (targetTableId: string) => void;
  moveNewOrderDraft: (target: CartTarget) => boolean;
  add: (dish: Dish, variant?: DishVariant, weightGrams?: number, modifiers?: CartModifiers, quantity?: number) => void;
  /** Добавляет сет отдельной линией (сеты не сливаются — у каждого свой состав). */
  addSet: (dish: Dish, components: CartSetComponent[], modifiers?: CartModifiers) => void;
  replaceLines: (lines: CartLine[], comment: string, orderSourceId?: string | null, editingOrderId?: string) => void;
  inc: (lineKey: string) => void;
  dec: (lineKey: string) => void;
  /** Sets the number of portions typed on the terminal's number pad; zero removes the line. */
  setQuantity: (lineKey: string, quantity: number) => void;
  remove: (lineKey: string) => void;
  setLineModifiers: (lineKey: string, modifiers: CartModifiers, variant?: DishVariant) => void;
  setLineComment: (lineKey: string, comment: string) => void;
  setLineTakeaway: (lineKey: string, takeaway: boolean) => void;
  /** Пометить «с собой» все позиции (тумблер на весь заказ). */
  setAllTakeaway: (takeaway: boolean) => void;
  setComment: (comment: string) => void;
  /** Показать/скрыть поле комментария (закрытое не уходит с заказом). */
  setCommentOpen: (open: boolean) => void;
  clear: () => void;
  /** «Вернуть»: the lines taken away stand where they stood, next to whatever has been added since. */
  putBack: (target: CartTarget, removed: { line: CartLine; index: number }[], comment: string, editingOrderId: string | null) => void;
}

/**
 * The guests of a table: those with dishes sent or picked and those just added, «Гость 1» at the least. Any guest
 * can go, the first one too; with no guest left the order starts again from «Гость 1».
 */
export function tableGuestNumbers(sent: readonly { guestNumber?: number | null }[], lines: readonly CartLine[], guests: readonly number[] = []) {
  const numbers = [...new Set([...sent.map((item) => item.guestNumber ?? 1), ...lines.map((line) => line.guestNumber ?? 1), ...guests])];
  return numbers.length ? numbers.sort((left, right) => left - right) : [1];
}

/** The guest the menu adds to: the one picked while still at the table, otherwise the last one. */
export function currentTableGuest(guestList: readonly number[], guest?: number) {
  return guest && guestList.includes(guest) ? guest : guestList[guestList.length - 1];
}

const EMPTY: CartDraft = { lines: [], comment: '', commentOpen: false, orderSourceId: null, guest: undefined, guests: [] };

function draftKey(target: CartTarget) {
  return target.kind === 'table' ? `table:${target.tableId}` : `delivery:${target.orderId ?? ''}`;
}

/** The table has dishes picked and not sent yet. */
export function hasTableDraft(state: { carts: Record<string, CartDraft> }, tableId: string) {
  return !!state.carts[draftKey({ kind: 'table', tableId })]?.lines.length;
}

export function cartLineKeyFromParts(dishId: string, variantId?: string | null, weightGrams?: number | null, modifiers?: CartModifiers) {
  const selected = (modifiers?.modifierSelections ?? []).map((option) => `${option.optionId}:${option.quantity}`).sort().join(',');
  const excluded = (modifiers?.excludedIngredientIds ?? []).slice().sort().join(',');
  return `${dishId}:${variantId ?? 'base'}:${weightGrams ?? 'fixed'}:${selected}:${excluded}`;
}

/** Одно и то же блюдо у разных гостей — разные строки. */
const guestKey = (guest?: number) => guest ? `:g${guest}` : '';

export function cartLineKey(line: CartLine) {
  return line.lineId ?? cartLineKeyFromParts(line.dish.id, line.variant?.id, line.weightGrams, line) + guestKey(line.guestNumber);
}

export function cartLineName(line: CartLine) {
  if (line.set) return line.dish.name;
  if (line.variant) return `${line.dish.name} · ${line.variant.name}`;
  if (line.weightGrams) {
    const volume = line.dish.weightedMeasure === 'volume';
    const amount = line.weightGrams;
    const value = amount < 1000 ? amount : Number((amount / 1000).toFixed(2));
    const unit = amount < 1000 ? (volume ? 'мл' : 'г') : (volume ? 'л' : 'кг');
    return `${line.dish.name} · ${value} ${unit}`;
  }
  return line.dish.name;
}

/** У сета изменён состав, если есть убранные/заменённые позиции. */
export function cartSetChanged(line: CartLine) {
  return !!line.set?.components.some((c) => c.action !== 'default');
}

export function cartUnitAmounts(line: Pick<CartLine, 'dish' | 'variant' | 'weightGrams' | 'modifierSelections' | 'set'>) {
  const extra = (line.modifierSelections ?? []).reduce((sum, option) => sum + Number(option.price) * option.quantity, 0);
  const base = line.dish.isWeighted && line.weightGrams
    ? Number(line.dish.price) * line.weightGrams / (line.dish.weightedPriceBase ?? 100) : Number(line.variant?.price ?? line.dish.price);
  const total = base + extra;
  const final = dishUnitPrice(String(total), line.dish.discountType, line.dish.discountValue);
  if (!line.set) return { total, final };
  let delta = 0;
  for (const part of line.set.components) {
    if (part.action === 'removed') delta -= Number(part.originalPrice) * part.quantity;
    else if (part.action === 'replaced' && part.finalPrice != null) delta += (Number(part.finalPrice) - Number(part.originalPrice)) * part.quantity;
  }
  const adjusted = (price: number) => Math.max(0, Math.round((price + delta) * 100) / 100);
  return { total: adjusted(total), final: adjusted(final) };
}

/** Portions of the size left in stock; undefined — the size is not counted in stock. */
export function portionsLeft(dish: Dish, variant: DishVariant) {
  return dish.trackInventory && typeof variant.stock === 'number' ? Math.max(0, Math.floor(variant.stock)) : undefined;
}

export function canIncreaseCartLine(line: CartLine) {
  return line.editAllowed !== false && (!line.repeatUnavailable || line.quantity < (line.recordedPrice?.quantity ?? 0));
}

const roundMoney = (amount: number) => Math.round(amount * 100) / 100;

export function cartLineAmounts(line: CartLine) {
  const unit = cartUnitAmounts(line);
  const saved = line.recordedPrice;
  const same = saved?.configuration === cartLineKeyFromParts(line.dish.id, line.variant?.id, line.weightGrams, line);
  const kept = saved && same ? Math.min(line.quantity, saved.quantity) : 0;
  const added = line.quantity - kept;
  const addedTotal = roundMoney(unit.total * added);
  const addedFinal = roundMoney(unit.final * added);
  const addedDiscount = Math.max(0, roundMoney(addedTotal - addedFinal));
  if (!saved || !kept) return { total: addedTotal, discount: addedDiscount, final: addedFinal };
  const keptDiscount = saved.discountAmount ?? roundMoney(saved.baseUnit * saved.quantity - saved.finalAmount);
  const discount = roundMoney(keptDiscount * kept / saved.quantity) + addedDiscount;
  const final = roundMoney(saved.finalAmount * kept / saved.quantity) + addedFinal;
  return { total: roundMoney(final + discount), discount, final };
}

function mutate(s: CartState, fn: (cart: CartDraft) => CartDraft): Partial<CartState> {
  if (!s.target) return s;
  const key = draftKey(s.target);
  const current = s.carts[key] ?? EMPTY;
  const next = fn(current);
  return {
    ...next,
    carts: { ...s.carts, [key]: next },
  };
}

export const useCart = create<CartState>((set, get) => ({
  target: null,
  editingOrderId: null,
  endEditing: () => set({ editingOrderId: null }),
  ...EMPTY,
  carts: {},
  guestMode: false,
  setGuestMode: (guestMode) => set({ guestMode }),
  setGuest: (guest) => set((s) => mutate(s, (c) => ({ ...c, guest, guests: [...new Set([...(c.guests ?? []), guest])] }))),
  addGuest: (guest, shown = []) => set((s) => mutate(s, (c) => ({ ...c, guest, guests: [...new Set([...(c.guests ?? []), ...shown, guest])] }))),
  removeGuest: (guest) => set((s) => mutate(s, (c) => {
    const lines = c.lines.filter((l) => (l.guestNumber ?? 1) !== guest || l.editAllowed === false || l.cancelAllowed === false);
    return { ...c, lines, guests: (c.guests ?? []).filter((n) => n !== guest), guest: c.guest === guest ? undefined : c.guest };
  })),
  setOrderSource: (orderSourceId) => set((state) => mutate(state, (draft) =>
    draft.lines.length ? draft : { ...draft, orderSourceId })),

  select: (target) => set((s) => ({ target, ...(target ? s.carts[draftKey(target)] ?? EMPTY : EMPTY) })),
  selectTable: (tableId) => get().select({ kind: 'table', tableId }),

  // Переносит черновик текущего стола на целевой (перезаписывает его черновик) и переключается.
  moveDraftTo: (targetTableId) =>
    set((s) => {
      if (s.target?.kind !== 'table' || s.target.tableId === targetTableId) return s;
      const from = draftKey(s.target);
      const target = { kind: 'table', tableId: targetTableId } as const;
      const current = s.carts[from] ?? EMPTY;
      const carts = { ...s.carts };
      delete carts[from];
      carts[draftKey(target)] = current;
      return {
        target,
        ...current,
        carts,
      };
    }),

  moveNewOrderDraft: (target) => {
    const { target: current, carts } = get();
    const from = current && draftKey(current);
    const to = draftKey(target);
    if (from === to) return true;
    const draft = from ? carts[from] : undefined;
    const destination = carts[to];
    const hasDraft = draft && (draft.lines.length || draft.comment || draft.orderSourceId);
    if (destination?.lines.length && hasDraft) return false;
    const next = hasDraft ? draft : destination ?? EMPTY;
    const nextCarts = { ...carts, [to]: next };
    if (from) delete nextCarts[from];
    set({ target, ...next, carts: nextCarts });
    return true;
  },

  add: (dish, variant, weightGrams, modifiers, quantity = 1) =>
    set((s) =>
      mutate(s, (c) => {
        const guestNumber = s.guestMode && s.target?.kind === 'table' ? c.guest ?? 1 : undefined;
        const key = cartLineKeyFromParts(dish.id, variant?.id, weightGrams, modifiers) + guestKey(guestNumber);
        const existing = c.lines.find((l) => cartLineKey(l) === key);
        const lines = existing
          ? c.lines.map((l) => (cartLineKey(l) === key ? { ...l, quantity: l.quantity + quantity } : l))
          : [...c.lines, { dish, variant, weightGrams, quantity, ...modifiers, ...(guestNumber ? { guestNumber } : {}) }];
        return { ...c, lines };
      }),
    ),

  addSet: (dish, components, modifiers) =>
    set((s) =>
      mutate(s, (c) => ({
        ...c,
        lines: [
          ...c.lines,
          {
            dish,
            quantity: 1,
            lineId: `set-${Date.now()}-${Math.random().toString(36).slice(2)}`,
            set: { components },
            ...modifiers,
            ...(s.guestMode && s.target?.kind === 'table' ? { guestNumber: c.guest ?? 1 } : {}),
          },
        ],
      })),
    ),

  // Загружает позиции существующего заказа в корзину активного стола (режим редактирования).
  // Если у заказа уже есть комментарий — поле сразу открыто.
  replaceLines: (lines, comment, orderSourceId, editingOrderId) =>
    set((s) => s.target ? { ...mutate(s, (draft) => ({ lines, comment, commentOpen: comment.trim().length > 0, guest: undefined, guests: [],
      orderSourceId: orderSourceId === undefined ? draft.orderSourceId : orderSourceId })),
      editingOrderId: editingOrderId ?? s.editingOrderId } : s),

  inc: (lineKey) =>
    set((s) =>
      mutate(s, (c) => ({
        ...c,
        lines: c.lines.map((l) => (cartLineKey(l) === lineKey && canIncreaseCartLine(l) ? { ...l, quantity: l.quantity + 1 } : l)),
      })),
    ),

  dec: (lineKey) =>
    set((s) =>
      mutate(s, (c) => ({
        ...c,
        lines: c.lines
          .map((l) => (cartLineKey(l) === lineKey && l.editAllowed !== false && l.cancelAllowed !== false ? { ...l, quantity: l.quantity - 1 } : l))
          .filter((l) => l.quantity > 0),
      })),
    ),

  setQuantity: (lineKey, quantity) =>
    set((s) => mutate(s, (c) => ({
      ...c,
      lines: c.lines.map((l) => {
        if (cartLineKey(l) !== lineKey || quantity === l.quantity) return l;
        const allowed = quantity > l.quantity
          ? l.editAllowed !== false && (!l.repeatUnavailable || quantity <= (l.recordedPrice?.quantity ?? 0))
          : l.editAllowed !== false && l.cancelAllowed !== false;
        return allowed ? { ...l, quantity } : l;
      }).filter((l) => l.quantity > 0),
    }))),

  remove: (lineKey) =>
    set((s) => mutate(s, (c) => ({ ...c, lines: c.lines.filter((l) => cartLineKey(l) !== lineKey || l.editAllowed === false || l.cancelAllowed === false) }))),

  setLineModifiers: (lineKey, modifiers, variant) => set((s) => mutate(s, (c) => ({ ...c, lines: c.lines.map((line) => {
    if (cartLineKey(line) !== lineKey || line.editAllowed === false || line.cancelAllowed === false) return line;
    return { ...line, ...modifiers, variant: !line.orderItemId && variant ? variant : line.variant, repeatUnavailable: false,
      lineId: line.lineId ?? `configured-${Date.now()}-${Math.random().toString(36).slice(2)}` };
  }) }))),

  setLineComment: (lineKey, comment) =>
    set((s) =>
      mutate(s, (c) => ({
        ...c,
        lines: c.lines.map((l) => (cartLineKey(l) === lineKey && l.editAllowed !== false ? { ...l, comment } : l)),
      })),
    ),

  setLineTakeaway: (lineKey, takeaway) =>
    set((s) =>
      mutate(s, (c) => ({
        ...c,
        lines: c.lines.map((l) => (cartLineKey(l) === lineKey && l.editAllowed !== false ? { ...l, takeaway } : l)),
      })),
    ),

  setAllTakeaway: (takeaway) =>
    set((s) => mutate(s, (c) => ({ ...c, lines: c.lines.map((l) => l.editAllowed === false ? l : ({ ...l, takeaway })) }))),

  setComment: (comment) => set((s) => mutate(s, (c) => ({ ...c, comment }))),

  setCommentOpen: (open) => set((s) => mutate(s, (c) => ({ ...c, commentOpen: open }))),

  // Очищает корзину активного стола (после отправки заказа).
  clear: () =>
    set((s) => {
      if (!s.target) return EMPTY;
      const carts = { ...s.carts };
      delete carts[draftKey(s.target)];
      return { ...EMPTY, carts };
    }),

  putBack: (target, removed, comment, editingOrderId) =>
    set((s) => {
      // An edit that has been saved or left is over: its dishes belong to the order, not to a new draft.
      if (editingOrderId !== s.editingOrderId) return s;
      const key = draftKey(target);
      const draft = s.carts[key] ?? EMPTY;
      const lines = [...draft.lines];
      const present = new Set(lines.map(cartLineKey));
      for (const { line, index } of removed) if (!present.has(cartLineKey(line))) lines.splice(index, 0, line);
      const next = { ...draft, lines, comment: draft.comment || comment, commentOpen: draft.commentOpen || (!draft.comment && !!comment) };
      return { ...(s.target && draftKey(s.target) === key ? next : {}), carts: { ...s.carts, [key]: next } };
    }),
}));

export function cartTotals(lines: CartLine[], roundTotal = false) {
  let total = 0;
  let discount = 0;
  let roundedLineSum = 0;
  let count = 0;
  for (const l of lines) {
    const amounts = cartLineAmounts(l);
    total += amounts.total;
    discount += amounts.discount;
    roundedLineSum += amounts.final;
    count += l.quantity;
  }
  const beforeRounding = roundMoney(roundedLineSum);
  const final = roundTotal ? roundOrderAmount(beforeRounding) : beforeRounding;
  return { total: roundMoney(total), discount: roundMoney(discount), final, count, roundingAmount: roundMoney(beforeRounding - final) };
}
