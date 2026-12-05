/**
 * Lifecycle of the EDU POS launch animation, without React Native: the same rules as the PWA controller
 * (frontend/src/features/splash/edu-splash.js). The overlay component draws it; this module decides when it goes.
 *
 * - Shown once per JS context (one app process). A disposed, unfinished splash may be mounted again.
 * - The overlay goes when the animation reaches 2000 ms (elapsed(), from its frame clock), whatever the app's
 *   state: a screen that is not ready yet shows its own loading state. No extra pause. If the frames come too
 *   slowly, it goes SPLASH_MAX_MS after the first frame anyway.
 * - Reduced motion: the finished logo, still, gone as soon as the app is ready (at most 2000 ms).
 * - Ready means: a screen has committed with no placeholder (hold) on it and stayed so for 120 ms.
 * - fail(): the app's own error screen is up underneath; the overlay goes at once.
 */
import { SPLASH_MAX_MS, SPLASH_MS } from './timeline';

export type SplashPhase =
  /** Overlay drawn, lifecycle not started yet. */
  | 'idle'
  /** Mounted; the overlay waits for its size and the reduced-motion setting, then plays. */
  | 'animating'
  /** Reduced motion: the finished logo until the app is ready. */
  | 'still'
  /** Gone. */
  | 'done';

export type SplashSnapshot = Readonly<{ phase: SplashPhase }>;

export type SplashTimers = {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
};

export type LaunchSplashOptions = {
  timers: SplashTimers;
  /** A redirect or a loader may commit right after the first screen: it has to stay put this long. */
  settleMs?: number;
  /** begin() never came (the overlay could not lay out): start the clock anyway after this long. */
  beginFallbackMs?: number;
};

export type LaunchSplash = ReturnType<typeof createLaunchSplash>;

export function createLaunchSplash(options: LaunchSplashOptions) {
  const { timers, settleMs = 120, beginFallbackMs = 1500 } = options;

  let snapshot: SplashSnapshot = { phase: 'idle' };
  const listeners = new Set<() => void>();
  let completed = false;
  let pending = 0;
  let appReady = false;
  let begun = false;
  const live = new Set<unknown>();
  let settleTimer: unknown;
  let endTimer: unknown;

  const active = () => snapshot.phase !== 'idle' && snapshot.phase !== 'done';

  function set(phase: SplashPhase) {
    if (phase === snapshot.phase) return;
    snapshot = { phase };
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

  function clearAll() {
    for (const id of live) timers.clearTimeout(id);
    live.clear();
    settleTimer = endTimer = undefined;
  }

  function finish() {
    if (snapshot.phase === 'done') return;
    clearAll();
    completed = true;
    set('done');
  }

  /** Re-run after every hold change: ready once nothing holds the first screen for settleMs. */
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
    /** The overlay committed: start the readiness watch. False once the splash has been shown. */
    start(): boolean {
      if (completed) return false;
      if (snapshot.phase !== 'idle') return true;
      set('animating');
      // No first frame, so no frame clock either: the plain 2 s from here.
      later(() => {
        if (begun) return;
        begun = true;
        endTimer = later(finish, SPLASH_MS);
      }, beginFallbackMs);
      check();
      return true;
    },
    /** The first frame is on screen (the system splash is handing over): the animation clock starts now. */
    begin() {
      if (!active() || begun) return;
      begun = true;
      endTimer = later(finish, snapshot.phase === 'still' ? SPLASH_MS : SPLASH_MAX_MS);
    },
    /** The animation clock reached SPLASH_MS: the last frame has been drawn. */
    elapsed() {
      if (snapshot.phase === 'animating' && begun) finish();
    },
    /** Reduced motion is on (at start or switched on later): the still logo, gone when the app is ready. */
    setReducedMotion(value: boolean) {
      if (!value || snapshot.phase !== 'animating') return;
      set('still');
      if (appReady) finish();
      else if (begun) {
        cancel(endTimer);
        endTimer = later(finish, SPLASH_MS);
      }
    },
    /** A usable screen has committed. Normally called by the readiness watch. */
    ready() {
      if (!active() || appReady) return;
      appReady = true;
      cancel(settleTimer);
      if (snapshot.phase === 'still') finish();
    },
    /** The app's own error screen has committed underneath: remove the overlay now. */
    fail() {
      completed = true;
      finish();
    },
    /** The overlay unmounted before it finished (the activity went away): the next mount starts over. */
    dispose() {
      if (!active()) return;
      clearAll();
      appReady = begun = false;
      set('idle');
    },
    /** A full-screen placeholder is on screen: the first screen is not ready. Returns the release function. */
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
