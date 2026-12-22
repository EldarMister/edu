// The arithmetic of PWA qr/useRowDrag.ts: where a dragged row stands and how its neighbours make room for it.

/** A row in its list: the distance from the list's top and the height. */
export interface RowSlot { top: number; height: number }

/** The dragged row stays inside its list and takes a neighbour's place once its leading edge passes the neighbour's middle:
 *  so a tall row (an open category) also reaches the first and the last place. */
export function dragPlace(slots: readonly RowSlot[], index: number, delta: number): { dy: number; target: number } {
  const own = slots[index];
  const first = slots[0];
  const last = slots[slots.length - 1];
  const dy = Math.min(last.top + last.height - own.top - own.height, Math.max(first.top - own.top, delta));
  let target = index;
  slots.forEach((slot, position) => {
    const middle = slot.top + slot.height / 2;
    if (position > index && own.top + own.height + dy > middle) target += 1;
    if (position < index && own.top + dy < middle) target -= 1;
  });
  return { dy, target };
}

/** How far a neighbour moves aside while the row `index` stands at `target`. */
export function neighbourShift(slots: readonly RowSlot[], index: number, target: number, position: number) {
  const { height } = slots[index];
  if (position > index && position <= target) return -height;
  if (position < index && position >= target) return height;
  return 0;
}

/** The dragged row's way to the place where it was let go. */
export function settledShift(slots: readonly RowSlot[], index: number, target: number) {
  const own = slots[index];
  const slot = slots[target];
  return target > index ? slot.top + slot.height - own.top - own.height : slot.top - own.top;
}

export function reordered(ids: readonly string[], index: number, target: number) {
  const next = [...ids];
  const [moved] = next.splice(index, 1);
  next.splice(target, 0, moved);
  return next;
}

/** The list in the order of `ids`; rows the order does not name keep to the end. */
export function inOrder<T extends { id: string }>(list: readonly T[], ids: readonly string[] | null): T[] {
  if (!ids) return [...list];
  const place = new Map(ids.map((id, index) => [id, index]));
  return [...list].sort((left, right) => (place.get(left.id) ?? ids.length) - (place.get(right.id) ?? ids.length));
}
