/**
 * The EDU POS launch animation as numbers (spec "Иконка и заставка edupos", 5 December 2026): the same timeline
 * and geometry as the PWA (frontend/src/features/splash/edu-splash.js, splashLayout / splashFrame).
 * splashFrame runs on the UI thread as a worklet.
 *
 *   0–125 ms     the blue e fades in (on Android/iOS it is already there: the system splash shows it);
 *   300–800 ms   the e shrinks and moves to its place in the word (cubic in-out);
 *   690–1190 ms  a mask reveals "dupos" left to right, the letters fixed in place (smoothstep);
 *   1190–1460 ms "Касса и учёт" fades in and rises slightly;
 *   1390–1640 ms "Сделано в Кыргызстане" fades in;
 *   1640–2000 ms hold; at 2000 ms the overlay goes.
 *
 * The milliseconds are animation time (advanceClock): wall time, except that a stalled frame counts 50 ms at most.
 */
import { E_BOX, WORD } from './brand';

/** From the first frame of the animation to the overlay's removal. */
export const SPLASH_MS = 2000;

/**
 * The animation clock runs on frame time, and one frame moves it at most this far. Right after the hand-over the
 * UI thread is busy drawing the app underneath for the first time; on a slow phone that frame can take most of a
 * second, and a wall clock would jump the e straight into the word. On a smooth screen it is plain wall time.
 */
export const MAX_FRAME_STEP_MS = 50;
/** However slowly the frames come, the overlay goes this long after the first frame. */
export const SPLASH_MAX_MS = 4000;

/**
 * The e on the system splash (Android SplashScreen, iOS launch screen), in dp: assets/brand/splash-mark.png is
 * the e at 92% of a square drawn `imageWidth: 100` wide (app.json, expo-splash-screen), centred on the screen.
 * The animation starts from exactly there. 92 dp is the spec's 23.5% of a typical 392 dp wide phone.
 */
export const SYSTEM_MARK_WIDTH = 92;
/** How long the system splash takes to fade out over the first frame; done before the e moves at 300 ms. */
export const SYSTEM_SPLASH_FADE_MS = 120;

export type Point = { x: number; y: number };

export type SplashLayout = {
  width: number;
  height: number;
  wordLeft: number;
  wordTop: number;
  wordWidth: number;
  wordHeight: number;
  /** Size the e is drawn at (its start size); it is scaled down from there. */
  markWidth: number;
  markHeight: number;
  eStart: Point & { width: number; opacity: number };
  eEnd: Point & { width: number };
  captionY: number;
  captionSize: number;
  footerSize: number;
  rise: number;
};

/**
 * Where everything goes on a `width` × `height` overlay. In portrait the composition is the screen width
 * (the word takes 67% of it); on tablets and in landscape it is narrower, so the proportions hold.
 * Vertical offsets come from the 720 × 1560 reference: the word's centre at 46% of the height,
 * the e starting at 49% and the caption at 53.2%.
 * `systemMark`: the centre of the system splash's e in overlay coordinates. The e then starts there, at
 * SYSTEM_MARK_WIDTH and fully drawn, so the hand-over from the system splash does not move or blink.
 */
export function splashLayout(width: number, height: number, systemMark?: Point): SplashLayout {
  const cw = Math.min(width, 0.75 * height, 560);
  const wordWidth = 0.67 * cw;
  const unit = wordWidth / WORD.width;
  const wordHeight = WORD.height * unit;
  const wordCenterY = 0.46 * height;
  const wordLeft = (width - wordWidth) / 2;
  const wordTop = wordCenterY - wordHeight / 2;
  const eStart = systemMark
    ? { ...systemMark, width: SYSTEM_MARK_WIDTH, opacity: 1 }
    : { x: width / 2, y: wordCenterY + 0.065 * cw, width: 0.235 * cw, opacity: 0 };
  return {
    width, height, wordLeft, wordTop, wordWidth, wordHeight,
    markWidth: eStart.width,
    markHeight: eStart.width * E_BOX.height / E_BOX.width,
    eStart,
    eEnd: {
      x: wordLeft + (E_BOX.x + E_BOX.width / 2) * unit,
      y: wordTop + (WORD.eTop + E_BOX.y + E_BOX.height / 2) * unit,
      width: E_BOX.width * unit,
    },
    captionY: wordCenterY + 0.156 * cw,
    captionSize: Math.max(12, 0.044 * cw),
    footerSize: Math.max(10, 0.032 * cw),
    rise: 0.02 * cw,
  };
}

function progress(time: number, start: number, end: number): number {
  'worklet';
  return Math.max(0, Math.min(1, (time - start) / (end - start)));
}

function cubicInOut(x: number): number {
  'worklet';
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function smoothstep(x: number): number {
  'worklet';
  return x * x * (3 - 2 * x);
}

function easeOut(x: number): number {
  'worklet';
  return 1 - Math.pow(1 - x, 3);
}

export type SplashFrame = {
  time: number;
  eOpacity: number;
  /** Centre and width of the e. */
  eX: number;
  eY: number;
  eWidth: number;
  /** Right edge of the "dupos" mask, as a share of the word's width. */
  revealEdge: number;
  captionOpacity: number;
  captionShift: number;
  footerOpacity: number;
};

/** The clock after one more frame: `sincePreviousFrame` is null on the first one, which shows 0 ms. */
export function advanceClock(time: number, sincePreviousFrame: number | null): number {
  'worklet';
  const step = Math.max(0, Math.min(MAX_FRAME_STEP_MS, sincePreviousFrame ?? 0));
  return Math.min(SPLASH_MS, time + step);
}

/** Where "dupos" starts on the wordmark canvas, as a share of its width (the mask opens from here). */
const REVEAL_START = WORD.restLeft / WORD.width;

/** The animation state at `milliseconds` after the first frame (clamped to 0..2000). */
export function splashFrame(layout: SplashLayout, milliseconds: number): SplashFrame {
  'worklet';
  const time = Math.max(0, Math.min(SPLASH_MS, milliseconds));
  const move = cubicInOut(progress(time, 300, 800));
  const caption = easeOut(progress(time, 1190, 1460));
  const reveal = smoothstep(progress(time, 690, 1190));
  const { eStart, eEnd } = layout;
  return {
    time,
    eOpacity: eStart.opacity + (1 - eStart.opacity) * progress(time, 0, 125),
    eX: eStart.x + (eEnd.x - eStart.x) * move,
    eY: eStart.y + (eEnd.y - eStart.y) * move,
    eWidth: eStart.width + (eEnd.width - eStart.width) * move,
    revealEdge: REVEAL_START + (1 - REVEAL_START) * reveal,
    captionOpacity: caption,
    captionShift: layout.rise * (1 - caption),
    footerOpacity: smoothstep(progress(time, 1390, 1640)),
  };
}
