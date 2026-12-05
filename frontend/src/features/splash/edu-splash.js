/**
 * EDU POS launch animation (spec "Иконка и заставка edupos", 5 December 2026). Import edu-splash.css once in
 * the application's entry. This module has no DOM side effects at import time and is safe to import in SSR.
 *
 * Always dark, 2.00 s from the first brand frame, then the overlay goes whatever the app's state: a screen that
 * is not ready yet shows its own loading state. There is no extra pause after 2000 ms.
 *
 *   0–125 ms     the blue e fades in, centred, 23.5% of the composition width wide;
 *   300–800 ms   the e shrinks and moves to its place in the word (cubic in-out);
 *   690–1190 ms  a mask reveals "dupos" left to right, the letters fixed in place (smoothstep);
 *   1190–1460 ms "Касса и учёт" fades in and rises slightly;
 *   1390–1640 ms "Сделано в Кыргызстане" fades in;
 *   1640–2000 ms hold; at 2000 ms the overlay is removed.
 *
 * The milliseconds are animation time (advanceClock): wall time, except that one frame counts 50 ms at most.
 * While the app mounts underneath, a slow device can block the main thread for most of a second; with a wall
 * clock the e would jump straight into the word. However slowly the frames come, the overlay goes 4 s after
 * the first one.
 *
 * Reduced motion: the finished logo, still, removed as soon as the app is ready (at most 2000 ms).
 */

const documents = new WeakMap();
export const SPLASH_MS = 2000;
/** The most one frame moves the animation clock. */
export const MAX_FRAME_STEP_MS = 50;
/** However slowly the frames come, the overlay goes this long after the first one. */
export const SPLASH_MAX_MS = 4000;

/** The animation clock after one more frame, `sincePreviousFrame` ms after the previous one. */
export function advanceClock(time, sincePreviousFrame) {
  const step = Math.max(0, Math.min(MAX_FRAME_STEP_MS, Number(sincePreviousFrame) || 0));
  return Math.min(SPLASH_MS, time + step);
}

/** Outlines from public/brand: edupos-mark.svg (the e) and edupos-rest.svg ("dupos" on the wordmark canvas). */
const E_PATH = 'M90.5 217.471 C25.4 205.394 -13.681 142.252 5.723 80.5 C24.78 19.849 91.716 -13.565 151.5 7.729 C172.319 15.144 190.99 31.942 201.265 52.5 C207.737 65.45 212.986 86.5 212.996 99.552 L213 104.604 L201.25 107.275 C194.787 108.744 172.85 113.807 152.5 118.527 C132.15 123.246 104.77 129.526 91.656 132.481 C78.541 135.437 67.553 138.114 67.238 138.429 C65.004 140.662 78.693 154.999 87.516 159.666 C112.916 173.103 146.448 166.659 168.276 144.147 L175.478 136.721 L178.564 138.61 C180.262 139.65 188.254 144.497 196.325 149.382 C204.396 154.268 211 158.794 211 159.441 C211 161.283 204.571 171.498 199.031 178.462 C184.567 196.639 163.928 209.807 140.894 215.555 C127.592 218.874 103.088 219.806 90.5 217.471 Z M80.333 94.59 C90.875 92.164 106.925 88.513 116 86.475 C137.69 81.606 151.033 78.3 151.702 77.631 C152.776 76.557 146.927 68.106 142.266 63.996 C120.063 44.422 83.746 51.203 67.54 77.948 C62.922 85.57 58.483 99 60.583 99 C60.903 99 69.79 97.015 80.333 94.59 Z';
const REST_PATH = 'M454.665 259.75 C454.3 217.262 454.001 157.188 454.001 126.25 L454 70 L482 70 L510 70 L510 78 C510 82.4 510.271 86 510.603 86 C510.935 86 513.343 84.088 515.955 81.75 C522.59 75.811 532.101 70.418 541.5 67.265 C552.736 63.496 579.038 63.234 591.289 66.768 C665.708 88.238 688.398 189.055 631.514 245.5 C601.634 275.15 553.795 280.789 521.346 258.488 L513.5 253.095 L513.239 295.048 L512.978 337 L484.154 337 L455.329 337 L454.665 259.75 Z M571.875 215.116 C612.157 202.579 617.544 143.031 580.233 122.723 C543.684 102.831 501.318 136.949 510.102 179.201 C515.809 206.651 544.841 223.53 571.875 215.116 Z M769.5 275.3 C714.202 270.277 673.091 225.903 673.016 171.157 C672.917 100.056 740.487 47.35 809.207 64.925 C846.01 74.338 873.858 102.138 884.233 139.825 C887.362 151.191 887.403 179.803 884.308 192 C871.028 244.323 821.787 280.05 769.5 275.3 Z M786 218.971 C826.197 212.703 843.949 160.76 815.575 132.435 C792.174 109.075 753.336 113.868 736.238 142.226 C713.006 180.76 742.209 225.8 786 218.971 Z M963 275.397 C940.842 272.726 926.229 268.187 911.09 259.272 C903.315 254.694 900.554 252.595 892.732 245.321 L887.965 240.887 L902.154 219.947 L916.343 199.008 L919.421 201.518 C925.154 206.192 936.472 213.704 942 216.503 C970.844 231.11 1005 227.878 1005 210.542 C1005 201.27 999.05 197.933 971.71 191.875 C944.126 185.762 930.103 180.457 918.249 171.648 C891.838 152.022 891.023 110.589 916.554 85.5 C947.53 55.062 1012.21 53.327 1051.947 81.869 C1055.492 84.416 1058.777 86.765 1059.246 87.09 C1059.716 87.414 1056.411 93.489 1051.903 100.59 C1047.395 107.69 1041.274 117.432 1038.3 122.237 L1032.895 130.975 L1025.697 126.103 C1010.225 115.63 998.335 111.634 982.5 111.586 C962.988 111.528 951.234 121.994 959.62 131.96 C963.275 136.304 966.009 137.236 990.706 142.555 C1025.462 150.04 1037.975 155.157 1049.418 166.562 C1074.97 192.031 1066.223 242.149 1032.79 261.833 C1015.413 272.064 984.764 278.021 963 275.397 Z M88.472 273.044 C53.798 269.093 23.36 245.35 10.214 212 C-13.263 152.443 19.019 83.997 78.711 66.767 C91.024 63.213 115.206 63.546 127 67.432 C137.939 71.037 143.264 73.766 151.46 79.97 C155.115 82.736 158.307 85 158.553 85 C158.799 85 159 66.1 159 43 L159 1 L188 1 L217 1 L217 134 L217 267 L188.5 267 L160 267 L160 257.978 L160 248.956 L153.308 254.476 C135.964 268.782 111.8 275.702 88.472 273.044 Z M125 215.086 C158.772 201.642 169.225 158.175 144.774 132.858 C114.961 101.989 64.775 119.899 57.957 163.839 C54.396 186.793 69.395 210.118 91.892 216.609 C99.15 218.704 118.103 217.832 125 215.086 Z M321.431 273 C267.015 267.345 235.771 228.904 238.529 171 C238.726 166.875 238.912 142.238 238.943 116.25 L239 69 L268 69 L297 69 L297.015 125.75 C297.027 172.857 297.286 183.59 298.541 188.913 C301.431 201.172 307.421 209.028 318.214 214.715 C325.458 218.531 344.502 218.835 352.259 215.258 C362.443 210.562 370.363 200.171 372.884 188.201 C373.63 184.658 374 164.03 374 125.951 L374 69 L403.5 69 L433 69 L432.983 125.75 C432.959 203.046 431.597 212.531 417.311 234.863 C399.81 262.222 362.092 277.225 321.431 273 Z';
/** Bounds of the e outline, in its own units. */
const E_BOX = { x: 0.74, y: 1.29, width: 212.26, height: 217.48 };
/**
 * The wordmark canvas (edupos-wordmark-dark.svg): the e is drawn at (0, 58) and "dupos" at (223, 0);
 * the d starts 2.51 units further right.
 */
const WORD = { width: 1288, height: 338, eTop: 58, restLeft: 225.51 };

/**
 * @typedef {'ready'|'elapsed'|'failed'|'disposed'|'replaced'|'skipped'} FinishReason
 * @typedef {{ready():void, fail():void, dispose():void,
 *   finished:Promise<{reason:FinishReason}>}} SplashController
 */

/**
 * Mount one launch overlay. The supplied container must not be inside appContainer.
 * ready(): call after the usable application UI has committed (ends a reduced-motion splash at once).
 * fail(): call only AFTER the application-owned error UI has committed; removes immediately.
 * @param {{container?:HTMLElement, appContainer?:HTMLElement}} [options]
 * @returns {SplashController}
 */
export function mountEduSplash(options = {}) {
  const { appContainer } = options;
  const container = options.container ??
    (typeof document !== 'undefined' ? document.body : null);
  const doc = container?.ownerDocument;
  const win = doc?.defaultView;
  if (!container || !doc || !win) return skippedController();
  if (typeof container.append !== 'function') {
    throw new TypeError('container must be a DOM element.');
  }
  if (appContainer && (appContainer === container || appContainer.contains(container))) {
    throw new TypeError('appContainer must not contain the splash container. Use sibling roots.');
  }
  if (appContainer && appContainer.ownerDocument !== doc) {
    throw new TypeError('container and appContainer must belong to the same Document.');
  }
  let state = documents.get(doc);
  if (!state) {
    state = { completed: false, active: null };
    documents.set(doc, state);
  }
  if (state.completed) return skippedController();
  state.active?.replace();

  const ui = createOverlay(doc);
  const previousFocus = doc.activeElement;
  const previousBusy = appContainer?.getAttribute('aria-busy') ?? null;
  const previousInert = appContainer?.getAttribute('inert') ?? null;
  const timers = new Set();
  const removers = [];
  const reduced = win.matchMedia('(prefers-reduced-motion: reduce)');
  let alive = true;
  let appReady = false;
  let raf = null;
  let previousFrame = null;
  let elapsed = 0;
  let layout = null;
  let resolveFinished;
  const finished = new Promise(resolve => { resolveFinished = resolve; });
  const owner = { replace: () => finish('replaced', false) };

  function later(callback, delay) {
    const id = win.setTimeout(() => {
      timers.delete(id);
      if (alive) callback();
    }, delay);
    timers.add(id);
    return id;
  }

  function listen(target, name, callback) {
    target.addEventListener(name, callback);
    removers.push(() => target.removeEventListener(name, callback));
  }

  function finish(reason, completed) {
    if (!alive) return;
    alive = false;
    if (raf !== null) win.cancelAnimationFrame(raf);
    raf = null;
    for (const id of timers) win.clearTimeout(id);
    timers.clear();
    removers.splice(0).forEach(remove => remove());
    const restoreFocus = ui.root.contains(doc.activeElement);
    if (appContainer) {
      restoreAttribute(appContainer, 'inert', previousInert);
      restoreAttribute(appContainer, 'aria-busy', previousBusy);
    }
    ui.root.remove();
    if (state.active === owner) {
      state.active = null;
      if (completed) state.completed = true;
    }
    if (restoreFocus && previousFocus?.isConnected && typeof previousFocus.focus === 'function') {
      try { previousFocus.focus({ preventScroll: true }); } catch { /* Best-effort focus restoration. */ }
    }
    resolveFinished({ reason });
  }

  const done = () => finish(appReady ? 'ready' : 'elapsed', true);

  function draw(milliseconds) {
    layout ??= splashLayout(ui.root.clientWidth || win.innerWidth || 390,
      ui.root.clientHeight || win.innerHeight || 844);
    renderFrame(ui, layout, milliseconds);
  }

  function tick(now) {
    raf = null;
    if (!alive) return;
    // The clock starts on the first painted frame, so a page opened in the background plays it when shown.
    if (previousFrame === null) later(done, SPLASH_MAX_MS);
    else elapsed = advanceClock(elapsed, now - previousFrame);
    previousFrame = now;
    if (elapsed >= SPLASH_MS) {
      done();
      return;
    }
    draw(elapsed);
    raf = win.requestAnimationFrame(tick);
  }

  /** The finished logo, still; leaves when the app is ready, or when the 2 s are up. */
  function holdStill() {
    if (raf !== null) win.cancelAnimationFrame(raf);
    raf = null;
    draw(SPLASH_MS);
    ui.root.dataset.state = 'still';
    if (appReady) {
      done();
      return;
    }
    later(done, Math.max(0, SPLASH_MS - elapsed));
  }

  state.active = owner;
  if (appContainer) {
    appContainer.setAttribute('inert', '');
    appContainer.setAttribute('aria-busy', 'true');
  }
  container.append(ui.root);
  listen(win, 'resize', () => {
    layout = null;
    draw(reduced.matches ? SPLASH_MS : elapsed);
  });
  listen(reduced, 'change', () => {
    if (reduced.matches && alive && ui.root.dataset.state !== 'still') holdStill();
  });
  if (reduced.matches) holdStill();
  else {
    draw(0);
    ui.root.dataset.state = 'animating';
    raf = win.requestAnimationFrame(tick);
  }

  return Object.freeze({
    ready() {
      if (!alive) return;
      appReady = true;
      if (ui.root.dataset.state === 'still') done();
    },
    fail() {
      // Contract: an application-owned error UI is already mounted underneath.
      finish('failed', true);
    },
    dispose() { finish('disposed', false); },
    finished,
  });
}

/**
 * Where everything goes on a `width` × `height` screen. In portrait the composition is the screen width
 * (the word takes 67% of it); on tablets and in landscape it is narrower, so the proportions hold.
 * Vertical offsets come from the 720 × 1560 reference: the word's centre at 46% of the height,
 * the e starting at 49% and the caption at 53.2%.
 */
export function splashLayout(width, height) {
  const cw = Math.min(width, 0.75 * height, 560);
  const wordWidth = 0.67 * cw;
  const unit = wordWidth / WORD.width;
  const wordHeight = WORD.height * unit;
  const wordCenterY = 0.46 * height;
  const wordLeft = (width - wordWidth) / 2;
  const wordTop = wordCenterY - wordHeight / 2;
  const startWidth = 0.235 * cw;
  return {
    width, height, wordLeft, wordTop, wordWidth, wordHeight,
    markWidth: startWidth,
    markHeight: startWidth * E_BOX.height / E_BOX.width,
    eStart: { x: width / 2, y: wordCenterY + 0.065 * cw, width: startWidth },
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

const clamp01 = x => Math.max(0, Math.min(1, x));
const progress = (time, start, end) => clamp01((time - start) / (end - start));
const cubicInOut = x => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const smoothstep = x => x * x * (3 - 2 * x);
const easeOut = x => 1 - Math.pow(1 - x, 3);
const mix = (a, b, x) => a + (b - a) * x;

/** The animation state at `milliseconds` after the first frame (clamped to 0..2000). */
export function splashFrame(layout, milliseconds) {
  const time = Math.max(0, Math.min(SPLASH_MS, milliseconds));
  const move = cubicInOut(progress(time, 300, 800));
  const caption = easeOut(progress(time, 1190, 1460));
  const reveal = smoothstep(progress(time, 690, 1190));
  const { eStart, eEnd } = layout;
  return {
    time,
    eOpacity: progress(time, 0, 125),
    eX: mix(eStart.x, eEnd.x, move),
    eY: mix(eStart.y, eEnd.y, move),
    eWidth: mix(eStart.width, eEnd.width, move),
    /** Right edge of the "dupos" mask, as a share of the word's width. */
    revealEdge: mix(WORD.restLeft / WORD.width, 1, reveal),
    captionOpacity: caption,
    captionShift: layout.rise * (1 - caption),
    footerOpacity: smoothstep(progress(time, 1390, 1640)),
  };
}

function skippedController() {
  const noop = () => {};
  return Object.freeze({ ready: noop, fail: noop, dispose: noop,
    finished: Promise.resolve({ reason: 'skipped' }) });
}

function restoreAttribute(element, name, value) {
  if (value === null) element.removeAttribute(name);
  else element.setAttribute(name, value);
}

function createOverlay(doc) {
  const root = doc.createElement('div');
  root.className = 'edu-splash';
  root.setAttribute('data-edu-splash', '');
  root.setAttribute('role', 'img');
  root.setAttribute('aria-label', 'edupos. Касса и учёт. Сделано в Кыргызстане');
  // Static markup with no outside data: SVG parsed in place gets the right namespace.
  root.innerHTML =
    `<svg class="edu-splash__rest" viewBox="0 0 ${WORD.width} ${WORD.height}" aria-hidden="true" focusable="false">` +
      `<path fill="#F6F7FB" fill-rule="evenodd" transform="translate(223 0)" d="${REST_PATH}"/></svg>` +
    `<svg class="edu-splash__mark" viewBox="${E_BOX.x} ${E_BOX.y} ${E_BOX.width} ${E_BOX.height}" aria-hidden="true" focusable="false">` +
      `<path fill="#198CFE" fill-rule="evenodd" d="${E_PATH}"/></svg>` +
    '<p class="edu-splash__caption" aria-hidden="true">Касса и учёт</p>' +
    '<p class="edu-splash__footer" aria-hidden="true">Сделано в Кыргызстане</p>';
  return {
    root,
    mark: root.querySelector('.edu-splash__mark'),
    rest: root.querySelector('.edu-splash__rest'),
    caption: root.querySelector('.edu-splash__caption'),
    footer: root.querySelector('.edu-splash__footer'),
  };
}

function renderFrame(ui, layout, milliseconds) {
  const f = splashFrame(layout, milliseconds);
  const { mark, rest, caption, footer } = ui;
  if (ui.laidOut !== layout) {
    ui.laidOut = layout;
    mark.style.width = `${layout.markWidth}px`;
    mark.style.height = `${layout.markHeight}px`;
    rest.style.width = `${layout.wordWidth}px`;
    rest.style.height = `${layout.wordHeight}px`;
    rest.style.transform = `translate(${layout.wordLeft}px, ${layout.wordTop}px)`;
    caption.style.top = `${layout.captionY}px`;
    caption.style.fontSize = `${layout.captionSize}px`;
    footer.style.fontSize = `${layout.footerSize}px`;
  }
  const scale = f.eWidth / layout.markWidth;
  mark.style.opacity = String(f.eOpacity);
  mark.style.transform =
    `translate(${f.eX - layout.markWidth / 2}px, ${f.eY - layout.markHeight / 2}px) scale(${scale})`;
  rest.style.clipPath = `inset(0 ${(100 * (1 - f.revealEdge)).toFixed(3)}% 0 0)`;
  caption.style.opacity = String(f.captionOpacity);
  caption.style.transform = `translateY(calc(-50% + ${f.captionShift}px))`;
  footer.style.opacity = String(f.footerOpacity);
  ui.root.dataset.time = String(Math.round(f.time));
}
