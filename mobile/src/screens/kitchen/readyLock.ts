import { useEffect, useState } from 'react';

/**
 * PWA KitchenOrderCard readyLocks: «Готово» stays locked for a few seconds after dishes are started («Начать»,
 * «Готовить все», «Принять»), so a second tap meant for «Начать» does not mark them ready by mistake. Kept by order
 * outside the card: an accepted order moves to the other tab, into another card.
 */
export const READY_LOCK_MS = 5000;
const readyLocks = new Map<string, number>();

export function lockReady(orderId: string, now = Date.now()) {
  for (const [id, until] of readyLocks) if (until <= now) readyLocks.delete(id);
  readyLocks.set(orderId, now + READY_LOCK_MS);
}

/** Whole seconds left before «Готово» of this order may be pressed; 0 when it is free. */
export function readyLockLeft(orderId: string, now = Date.now()) {
  return Math.max(0, Math.ceil(((readyLocks.get(orderId) ?? 0) - now) / 1000));
}

/** Seconds left for the card, and the start of a new lock. The board's clock ticks too; this one also unlocks on time. */
export function useReadyLock(orderId: string): [number, () => void] {
  const [tick, setTick] = useState(0);
  const left = readyLockLeft(orderId);
  useEffect(() => {
    if (left <= 0) return undefined;
    // To the next whole second of the lock, a little later so the count has already changed.
    const rest = Math.max(0, (readyLocks.get(orderId) ?? 0) - Date.now());
    const timer = setTimeout(() => setTick((value) => value + 1), (rest % 1000 || Math.min(rest, 1000)) + 30);
    return () => clearTimeout(timer);
  }, [left, orderId, tick]);
  return [left, () => { lockReady(orderId); setTick((value) => value + 1); }];
}
