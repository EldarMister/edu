import { mountEduSplash, type EduSplashController } from './edu-splash.js';
import './edu-splash.css';

declare global {
  interface Window {
    /** The launch overlay's controller (spec: window.eduposSplash?.ready() / fail()). */
    eduposSplash?: EduSplashController;
  }
}

/** The status bar over the launch overlay; index.html and the manifest start with it too. */
const SPLASH_THEME_COLOR = '#090A0C';

let controller: EduSplashController | null = null;
let covering = false;
let appThemeColor: string | null = null;

function applyThemeColor(color: string) {
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color);
}

/**
 * The app's status bar colour. While the launch overlay is up the bar stays dark like the overlay;
 * the app's colour takes over when it goes.
 */
export function setThemeColor(color: string) {
  appThemeColor = color;
  if (!covering) applyThemeColor(color);
}

/**
 * The launch animation, mounted once per document over the app root (#root).
 * Its host #splash-root is a sibling of #root, so the app stays mounted, inert and aria-busy underneath.
 * Always dark: the app's own theme applies once it is gone. Repeated calls return the same controller.
 */
export function startSplash(): EduSplashController {
  if (controller) return controller;
  const appContainer = document.getElementById('root') ?? undefined;
  let container = document.getElementById('splash-root');
  if (!container) {
    container = document.createElement('div');
    container.id = 'splash-root';
    document.body.append(container);
  }
  covering = true;
  applyThemeColor(SPLASH_THEME_COLOR);
  const splash = mountEduSplash({ container, appContainer });
  void splash.finished.then(() => {
    covering = false;
    if (appThemeColor) applyThemeColor(appThemeColor);
  });
  controller = splash;
  window.eduposSplash = splash;
  return splash;
}

/**
 * Placeholders that are not a usable first screen yet (a full-screen spinner while the waiter's halls and menu
 * load, the shift check). While any of them is mounted the app is not ready: a reduced-motion splash keeps
 * its still logo up (the animated one leaves after 2 s regardless, uncovering the placeholder).
 */
let pending = 0;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

export function holdSplash(): () => void {
  pending += 1;
  notify();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    pending -= 1;
    notify();
  };
}

/** A redirect or a loader may commit right after the first screen: the screen has to stay put this long. */
const SETTLE_MS = 120;

/**
 * Calls ready() once the routed screen has committed with no placeholder on it and stayed so for SETTLE_MS.
 * `check` is re-run by the caller after every route change.
 */
export function watchFirstScreen(): () => void {
  let timer: number | undefined;
  const check = () => {
    window.clearTimeout(timer);
    if (pending > 0) return;
    timer = window.setTimeout(() => {
      if (pending === 0) startSplash().ready();
    }, SETTLE_MS);
  };
  listeners.add(check);
  check();
  return () => {
    listeners.delete(check);
    window.clearTimeout(timer);
  };
}
