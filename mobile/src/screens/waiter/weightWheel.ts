/**
 * Numbers of the weight picker — порт PWA features/waiter/WeightPickerSheet. Pure, shared with the tests.
 */

export const DEFAULT_WEIGHT = 500;
export const WEIGHT_STEP = 10;
/** Grams in a kilogram, millilitres in a litre. */
export const LARGE = 1000;
/** The left wheel stops at 99 kilograms or litres: two digits, like the hours of a clock. */
export const MAX_LARGE = 99;
export const MAX_WEIGHT = MAX_LARGE * LARGE + LARGE - WEIGHT_STEP;
/** Height of a wheel row; five rows are visible. */
export const WHEEL_ROW = 44;
export const WEIGHT_STEPS = [-100, -50, 50, 100, 200];

export function clampWeight(value: number) {
  return Math.min(MAX_WEIGHT, Math.max(0, Math.round(value / WEIGHT_STEP) * WEIGHT_STEP));
}

/** The row standing in the middle of a wheel scrolled to `offset`. */
export function wheelRow(offset: number, count: number) {
  return Math.max(0, Math.min(count - 1, Math.round(offset / WHEEL_ROW)));
}

/**
 * How much of a row shows by its distance from the middle. The PWA fades the wheel with a mask
 * (0.18 at the edge, full from 36% to 64%); these are the values of that mask at the centres of the five rows.
 */
export function wheelRowOpacity(distance: number) {
  return distance === 0 ? 1 : distance === 1 ? 0.86 : distance === 2 ? 0.41 : 0.18;
}

/** The number typed into a wheel, or null while the field is empty or holds no amount. */
export function typedAmount(text: string) {
  const typed = Number(text.replace(',', '.'));
  return text.trim() && Number.isFinite(typed) && typed >= 0 ? typed : null;
}

/** Kilograms or litres typed into the left wheel; the right wheel keeps its part of `weight`. */
export function weightWithLarge(weight: number, typed: number) {
  return clampWeight(Math.min(MAX_LARGE, typed) * LARGE + weight % LARGE);
}

/**
 * Grams or millilitres typed into the right wheel. A thousand or more is the whole weight, as read from
 * the scales: it sets the left wheel too.
 */
export function weightWithSmall(weight: number, typed: number) {
  return clampWeight(typed >= LARGE ? typed : Math.floor(weight / LARGE) * LARGE + typed);
}
