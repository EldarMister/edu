export type SplashFinishReason =
  /** The 2 s ran out with the app ready, or a reduced-motion splash saw the app ready. */
  | "ready"
  /** The 2 s ran out before the app was ready: its own loading state is on screen now. */
  | "elapsed"
  | "failed"
  | "disposed"
  | "replaced"
  | "skipped";

export interface EduSplashController {
  /** Call only after a usable initial screen has committed to the DOM. Ends a reduced-motion splash at once. */
  ready(): void;
  /** Call only after the application's own error/offline fallback has committed. */
  fail(): void;
  /** Remove this instance and release timers, listeners, inert and aria-busy. */
  dispose(): void;
  /** Resolves when the overlay is removed; never rejects. */
  finished: Promise<{ reason: SplashFinishReason }>;
}

export interface EduSplashOptions {
  /** A dedicated host outside appContainer. Defaults to document.body. */
  container?: HTMLElement;
  /** The covered app root, made inert and aria-busy for the overlay's lifetime. */
  appContainer?: HTMLElement;
}

/** From the first brand frame to the overlay's removal, in animation time. */
export const SPLASH_MS: number;
/** The most one frame moves the animation clock. */
export const MAX_FRAME_STEP_MS: number;
/** However slowly the frames come, the overlay goes this long after the first one. */
export const SPLASH_MAX_MS: number;
/** The animation clock after one more frame, `sincePreviousFrame` ms after the previous one. */
export function advanceClock(time: number, sincePreviousFrame: number | null): number;

export function mountEduSplash(options?: EduSplashOptions): EduSplashController;
