/**
 * Lifecycle of the EDU POS launch animation, without React Native: the same rules as the PWA controller
 * (frontend/src/features/splash/edu-splash.js). The overlay component draws it; this module decides when it goes.
 *
 * - Shown once per JS context (one app process). A disposed, unfinished splash may be mounted again.
 * - The overlay leaves only when both the animation has reached its last frame and the app is ready,
 *   then fades for 180 ms (at once with reduced motion or after the timeout screen).
 * - Ready means: a screen has committed with no placeholder (hold) on it and stayed so for 120 ms.
 * - After 6 s a status line appears; after 12 s a message with a retry button. A late ready() still ends it.
 */
import { SPLASH_EXIT_MS } from './timeline';

export type SplashPhase =
  /** Overlay drawn, lifecycle not started yet. */
  | 'idle'
  /** Animation running. */
  | 'animating'
  /** Last frame shown, waiting for the app. */
  | 'waiting'
  /** Fading out. */
  | 'exiting'
  /** Took longer than maxWaitMs: message and retry button. */
  | 'timeout'
  /** Gone. */
  | 'done';

export type SplashFinish = 'ready' | 'failed' | 'disposed';

export type SplashSnapshot = Readonly<{ phase: SplashPhase; slow: boolean }>;

export type SplashTimers = {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
};

export type LaunchSplashOptions = {
  timers: SplashTimers;
  slowAfterMs?: number;
  maxWaitMs?: number;
  /** A redirect or a loader may commit right after the first screen: it has to stay put this long. */
  settleMs?: number;
  exitMs?: number;
  /** Notification only; it never removes the overlay. */
  onTimeout?: () => void;
};

export type LaunchSplash = ReturnType<typeof createLaunchSplash>;

export function createLaunchSplash(options: LaunchSplashOptions) {
  const { timers, slowAfterMs = 6000, maxWaitMs = 12000, settleMs = 120, exitMs = SPLASH_EXIT_MS, onTimeout } = options;
  if (!(slowAfterMs >= 0 && maxWaitMs > slowAfterMs)) throw new RangeError('Use 0 <= slowAfterMs < maxWaitMs.');

  let snapshot: SplashSnapshot = { phase: 'idle', slow: false };
  const listeners = new Set<() => void>();
  let completed = false;
  let pending = 0;
  let appReady = false;
  let visualDone = false;
  let reducedMotion = false;
  let timedOut = false;
  let retryHandler: (() => void) | undefined;
  const live = new Set<unknown>();
  let slowTimer: unknown;
  let maxTimer: unknown;
  let settleTimer: unknown;

  const active = () => snapshot.phase !== 'idle' && snapshot.phase !== 'done';

  function set(next: Partial<SplashSnapshot>) {
    const merged = { ...snapshot, ...next };
    if (merged.phase === snapshot.phase && merged.slow === snapshot.slow) return;
    snapshot = merged;
    listeners.forEach((listener) => listener());
  }

  function later(callback: () => void, ms: number) {
    const id = timers.setTimeout(() => {
      live.delete(id);
      if (active()) callback();
    }, ms);
    live.add(id);
    return id;
  }

  function cancel(id: unknown) {
    if (id === undefined || !live.has(id)) return;
    timers.clearTimeout(id);
    live.delete(id);
  }

  function finish(reason: SplashFinish) {
    if (snapshot.phase === 'done' || (snapshot.phase === 'idle' && reason === 'disposed')) return;
    for (const id of live) timers.clearTimeout(id);
    live.clear();
    slowTimer = maxTimer = settleTimer = undefined;
    if (reason === 'disposed') {
      // Unmounted before it finished (the activity went away): the next mount starts over.
      appReady = visualDone = timedOut = false;
      set({ phase: 'idle', slow: false });
      return;
    }
    completed = true;
    set({ phase: 'done', slow: false });
  }

  function reveal() {
    if (!active() || !appReady || !visualDone || snapshot.phase === 'exiting') return;
    if (reducedMotion || timedOut) {
      finish('ready');
      return;
    }
    set({ phase: 'exiting', slow: false });
    later(() => finish('ready'), exitMs);
  }

  function armTimers() {
    slowTimer = later(() => {
      if (!appReady && !timedOut) set({ slow: true });
    }, slowAfterMs);
    maxTimer = later(showTimeout, maxWaitMs);
  }

  function showTimeout() {
    if (appReady) return;
    timedOut = true;
    visualDone = true;
    cancel(slowTimer);
    set({ phase: 'timeout', slow: false });
    try {
      onTimeout?.();
    } catch {
      // The built-in retry screen stays available if the notification fails.
    }
  }

  /** Re-run after every hold change: ready once nothing holds the splash for settleMs. */
  function check() {
    cancel(settleTimer);
    settleTimer = undefined;
    if (!active() || appReady || pending > 0) return;
    settleTimer = later(() => {
      if (pending === 0) controller.ready();
    }, settleMs);
  }

  const controller = {
    getSnapshot: (): SplashSnapshot => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    /** The overlay committed: start the clock and the readiness watch. False once the splash has been shown. */
    start(): boolean {
      if (completed) return false;
      if (snapshot.phase !== 'idle') return true;
      set({ phase: 'animating', slow: false });
      armTimers();
      check();
      return true;
    },
    /** The animation reached its last frame (or was skipped: reduced motion, missing images). */
    visualDone() {
      if (!active() || visualDone) return;
      visualDone = true;
      if (snapshot.phase === 'animating') set({ phase: 'waiting' });
      reveal();
    },
    /** Reduced motion switched on or off. Switching it on while fading out ends the splash at once. */
    setReducedMotion(value: boolean) {
      reducedMotion = value;
      if (!value || !active()) return;
      if (snapshot.phase === 'exiting') finish('ready');
    },
    /** A usable screen has committed. Normally called by the readiness watch. */
    ready() {
      if (!active() || appReady) return;
      appReady = true;
      cancel(slowTimer);
      cancel(maxTimer);
      cancel(settleTimer);
      if (snapshot.slow) set({ slow: false });
      reveal();
    },
    /** The app's own error screen has committed underneath: remove the overlay now. */
    fail() {
      if (snapshot.phase === 'idle' && !completed) {
        completed = true;
        set({ phase: 'done', slow: false });
        return;
      }
      finish('failed');
    },
    /** The overlay unmounted before it finished. */
    dispose() { finish('disposed'); },
    /** Retry button on the timeout screen: wait again, from the last frame, and ask the app to load again. */
    retry() {
      if (snapshot.phase !== 'timeout') return;
      timedOut = false;
      set({ phase: 'waiting', slow: false });
      armTimers();
      try {
        retryHandler?.();
      } catch {
        // The timeout screen comes back after maxWaitMs if loading still does not finish.
      }
      check();
    },
    setRetryHandler(handler: (() => void) | undefined) { retryHandler = handler; },
    /** A full-screen placeholder is on screen: the splash waits. Returns the release function. */
    hold(): () => void {
      if (completed) return () => undefined;
      pending += 1;
      cancel(settleTimer);
      settleTimer = undefined;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        pending -= 1;
        check();
      };
    },
    /** For tests. */
    pendingTimers: () => live.size,
  };
  return controller;
}

/** The app's splash: one per JS context. */
export const launchSplash = createLaunchSplash({
  timers: {
    setTimeout: (callback, ms) => setTimeout(callback, ms),
    clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
  },
});
