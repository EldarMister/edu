export type SplashFinishReason =
  | "ready"
  | "failed"
  | "disposed"
  | "replaced"
  | "skipped";

export interface EduSplashController {
  /** Call only after a usable initial screen has committed to the DOM. */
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
  /** Directory containing ep-mark.png and edu-pos-wordmark.webp. */
  assetsBase?: string;
  /** Show a loading status after this time. Default: 6000 ms. */
  slowAfterMs?: number;
  /** Show a retry screen after this time. Default: 12000 ms. */
  maxWaitMs?: number;
  /** Notification only. Does not imply app readiness or remove the overlay. */
  onTimeout?: () => void;
}

export function mountEduSplash(options?: EduSplashOptions): EduSplashController;
