/**
 * The pill of SlidingTabs is two round caps and a strip between them that stretches by `scaleX`.
 *
 * Yoga snaps every layout size to whole device pixels, so a view is rarely exactly as wide as asked. The strip
 * used to be 1 point wide: on a tablet with 1.33 pixels per point it came out 0.75 or 1.5 points, and the scale
 * multiplied that error by the width of the tab. The pill then grew square shoulders past its caps (a long tab
 * turned into a plain rectangle half as wide again) or fell apart into three pieces. Phones with 2 or 3 pixels
 * per point never showed it. So the strip is wide, and its scale is counted from the width it really got.
 */
export const PILL_STRIP = 64;

/** Half a point of overlap in all, so no seam shows between the strip and the caps. */
const SEAM = 0.5;

/**
 * Where the strip goes for a pill `painted` wide with caps of radius `cap`; `strip` is the strip's real layout
 * width. `offset` is added to the pill's left edge: the strip is laid out at the left of the row and scales
 * about its own centre.
 */
export function pillStrip(painted: number, cap: number, strip: number) {
  'worklet';
  const base = strip > 0 ? strip : PILL_STRIP;
  const span = Math.max(0, painted - 2 * cap) + (cap > 0 ? SEAM : 0);
  return { scaleX: span / base, offset: (painted - base) / 2 };
}
