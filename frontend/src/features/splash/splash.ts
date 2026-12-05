import { mountEduSplash, type EduSplashController } from './edu-splash.js';
import './edu-splash.css';

/** Folder with ep-mark.png and edu-pos-wordmark.webp (public/splash), under the app's base path. */
const ASSETS_BASE = `${import.meta.env.BASE_URL}splash/`;

let controller: EduSplashController | null = null;

/**
 * The launch animation, mounted once per document over the app root (#root).
 * Its host #splash-root is a sibling of #root, so the app stays mounted, inert and aria-busy underneath.
 * Repeated calls return the same controller.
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
  controller = mountEduSplash({ container, appContainer, assetsBase: ASSETS_BASE });
  return controller;
}

/**
 * Placeholders that are not a usable first screen yet (a full-screen spinner while the waiter's halls and menu
 * load, the shift check). While any of them is mounted the splash keeps waiting.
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
