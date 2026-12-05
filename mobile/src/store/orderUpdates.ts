import { create } from 'zustand';

/**
 * Changes to the waiter's orders that the waiter has not looked at yet: a kitchen or bar marked something ready,
 * an admin accepted or rejected, a table was handed over, a receipt was printed. Counted on the «Заказы» tab;
 * opening that tab (or the order itself) marks them as seen. Kept in memory for the running app only: the
 * orders that still need the waiter (ready, rejected, waiting for a decision) come from the server and are
 * counted on their own.
 */
type OrderUpdatesState = {
  /** orderId → keys of the unseen changes (a key stops a push and its realtime twin from counting twice). */
  unread: Record<string, string[]>;
  /** The «Заказы» tab is open: changes arriving now are seen at once. */
  watching: boolean;
  changed: (orderId: string | undefined, key?: string) => void;
  seen: (orderId?: string) => void;
  setWatching: (watching: boolean) => void;
  reset: () => void;
};

const MAX_KEYS = 20;
let sequence = 0;

export const useOrderUpdates = create<OrderUpdatesState>((set) => ({
  unread: {},
  watching: false,
  changed: (orderId, key) => set((state) => {
    if (!orderId || state.watching) return state;
    const keys = state.unread[orderId] ?? [];
    const id = key ?? `change-${++sequence}`;
    if (keys.includes(id)) return state;
    return { unread: { ...state.unread, [orderId]: [...keys, id].slice(-MAX_KEYS) } };
  }),
  seen: (orderId) => set((state) => {
    if (orderId === undefined) return Object.keys(state.unread).length ? { unread: {} } : state;
    if (!state.unread[orderId]) return state;
    const { [orderId]: _removed, ...rest } = state.unread;
    return { unread: rest };
  }),
  setWatching: (watching) => set((state) => ({
    watching,
    unread: watching && Object.keys(state.unread).length ? {} : state.unread,
  })),
  reset: () => set({ unread: {} }),
}));

/**
 * The number on the «Заказы» tab: active orders with unseen changes, together with the orders that wait for the
 * waiter anyway. An order counts once, whatever happened to it.
 */
export function waiterOrdersBadge(
  orders: readonly { id: string; status: string; requiresWaiterDecision?: boolean | null }[],
  unread: Readonly<Record<string, readonly string[]>>,
): number {
  return orders.filter((order) => order.requiresWaiterDecision || order.status === 'ready' || order.status === 'rejected'
    || (unread[order.id]?.length ?? 0) > 0).length;
}
