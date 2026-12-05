/**
 * The approved EDU POS launch animation as numbers: the same steps and math as the PWA
 * (frontend/src/features/splash/edu-splash.js, renderFrame), played faster: 1.5 s instead of 2.2 s.
 * Runs on the UI thread as a worklet.
 */

/** Length of the animation; its last frame is held until the app is ready. */
export const SPLASH_ANIMATION_MS = 1500;
/** The PWA timeline below is written for 2.2 s; the app plays it in SPLASH_ANIMATION_MS. */
const PWA_ANIMATION_MS = 2200;
/** Fade of the whole overlay once the app is ready. */
export const SPLASH_EXIT_MS = 180;

export const SPLASH_BLUE = '#0073fe';
export const SPLASH_BACKGROUND = '#ffffff';
/** Dark mode: the app's dark background (theme/palette darkPalette.background). */
export const SPLASH_BACKGROUND_DARK = '#101010';

/** Composition 278 × 72: tile 72, gap 18, wordmark 188. */
export const LOCKUP = { width: 278, height: 72, tile: 72, gap: 18, radius: 22 } as const;
/** ep-mark.png (684 × 414) drawn at this size in the middle of the tile. */
export const MARK = { width: 49.8, height: 30.142 } as const;
/** edu-pos-wordmark.webp (966 × 162) drawn at this size, 20.236 from the top of the lockup. */
export const WORDMARK = { width: 188, height: 31.528, top: 20.236 } as const;
/** E is the left 51% of the mark, P the right 49%. */
export const E_SHARE = 0.51;

export type SplashFrame = {
  /** Side of the tile: a 6 px dot growing to 72. */
  size: number;
  /** Tile corner radius: a circle turning into 22. */
  radius: number;
  /** Shift of the tile's 72 px slot from the left edge of the lockup: 103 → 0. */
  slotLeft: number;
  /** Offset of the tile inside its slot while it is smaller than 72. */
  inset: number;
  /** Share of E shown, from its top edge down (0..1). */
  e: number;
  /** Share of P shown, from its bottom edge up (0..1). */
  p: number;
  /** Left edge of the wordmark window. */
  wordLeft: number;
  /** Horizontal shift of the wordmark inside its window: -188 → 0. */
  wordShift: number;
};

/** Cubic ease-out over [start, end], clamped. */
function segment(time: number, start: number, end: number): number {
  'worklet';
  const x = Math.max(0, Math.min(1, (time - start) / (end - start)));
  return 1 - Math.pow(1 - x, 3);
}

/**
 * The frame at `milliseconds` since the dot appeared (clamped to 0..1500). Segment times are the PWA's;
 * in app time: grow 102–375 ms, E 273–491, P 443–682, slide 648–1091, hold to 1500.
 */
export function splashFrame(milliseconds: number): SplashFrame {
  'worklet';
  const time = Math.max(0, Math.min(SPLASH_ANIMATION_MS, milliseconds)) * (PWA_ANIMATION_MS / SPLASH_ANIMATION_MS);
  const grow = segment(time, 150, 550);
  const expand = segment(time, 950, 1600);
  const size = 6 + 66 * grow;
  const slotLeft = 103 * (1 - expand);
  return {
    size,
    radius: size / 2 * (1 - grow) + 22 * grow,
    slotLeft,
    inset: (72 - size) / 2,
    e: segment(time, 400, 720),
    p: segment(time, 650, 1000),
    wordLeft: slotLeft + 72 + 18 * expand,
    wordShift: -188 * (1 - expand),
  };
}
