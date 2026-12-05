/**
 * A long horizontal swipe across a screen's content switches its section: the halls on the waiter's tables, the
 * kitchen's order tabs, the menu categories (the same rules as the mobile app, mobile/src/lib/swipe.ts). Short or
 * slow drags, and anything mostly vertical, do nothing: the content scrolls and its buttons stay pressable.
 */

/** How far the finger has to travel: a quarter of the area, but at least 90 and at most 180 px. */
export function swipeThreshold(width: number): number {
  return Math.min(180, Math.max(90, width * 0.25));
}

/**
 * 1 when the finger went left to right, -1 right to left, 0 when it was not a long swipe.
 * A quick flick counts from 60% of the distance, if it was still moving that way when the finger lifted.
 */
export function swipeDirection(translationX: number, velocityX: number, width: number): 1 | -1 | 0 {
  const threshold = swipeThreshold(width);
  const distance = Math.abs(translationX);
  const sameWay = Math.sign(velocityX) === Math.sign(translationX);
  const long = distance >= threshold && (sameWay || Math.abs(velocityX) < 300);
  const flick = distance >= threshold * 0.6 && sameWay && Math.abs(velocityX) >= 900;
  if (!long && !flick) return 0;
  return translationX > 0 ? 1 : -1;
}

/**
 * The section after a swipe, or null at either end (no wrap-around). As asked for the waiter's halls and the
 * kitchen: left to right goes to the next section, right to left to the previous one.
 */
export function swipeTarget<T>(items: readonly T[], current: T | null | undefined, direction: 1 | -1 | 0): T | null {
  if (!direction) return null;
  const index = current == null ? -1 : items.indexOf(current);
  if (index < 0) return null;
  const next = index + direction;
  return next >= 0 && next < items.length ? items[next] : null;
}
