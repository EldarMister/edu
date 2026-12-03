/**
 * EDU POS launch animation. Import edu-splash.css once in the application's entry.
 * This module has no DOM side effects at import time and is safe to import in SSR.
 */

const documents = new WeakMap();
const ANIMATION_MS = 2200;
const EXIT_MS = 180;
const ASSET_WAIT_MS = 2000;

/**
 * @typedef {'ready'|'failed'|'disposed'|'replaced'|'skipped'} FinishReason
 * @typedef {{ready():void, fail():void, dispose():void,
 *   finished:Promise<{reason:FinishReason}>}} SplashController
 */

/**
 * Mount one launch overlay. The supplied container must not be inside appContainer.
 * ready(): call after the usable application UI has committed.
 * fail(): call only AFTER the application-owned error UI has committed; removes immediately.
 * onTimeout is notification only. It does not remove the overlay or imply fallback readiness.
 * @param {{container?:HTMLElement, appContainer?:HTMLElement, assetsBase?:string,
 *   slowAfterMs?:number, maxWaitMs?:number, onTimeout?:()=>void}} [options]
 * @returns {SplashController}
 */
export function mountEduSplash(options = {}) {
  const {
    appContainer,
    assetsBase = '/assets/',
    slowAfterMs = 6000,
    maxWaitMs = 12000,
    onTimeout,
  } = options;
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
  if (!Number.isFinite(slowAfterMs) || slowAfterMs < 0 ||
      !Number.isFinite(maxWaitMs) || maxWaitMs <= slowAfterMs) {
    throw new RangeError('Use 0 <= slowAfterMs < maxWaitMs.');
  }
  if (typeof assetsBase !== 'string' || !assetsBase) {
    throw new TypeError('assetsBase must be a nonempty folder URL.');
  }
  const base = new URL(assetsBase.endsWith('/') ? assetsBase : `${assetsBase}/`, doc.baseURI);
  let state = documents.get(doc);
  if (!state) {
    state = { completed: false, active: null };
    documents.set(doc, state);
  }
  if (state.completed) return skippedController();
  state.active?.replace();

  const ui = createOverlay(doc, {
    mark: new URL('ep-mark.png', base).href,
    wordmark: new URL('edu-pos-wordmark.webp', base).href,
  });
  const previousFocus = doc.activeElement;
  const previousBusy = appContainer?.getAttribute('aria-busy') ?? null;
  const previousInert = appContainer?.getAttribute('inert') ?? null;
  const timers = new Set();
  const removers = [];
  const reduced = win.matchMedia('(prefers-reduced-motion: reduce)');
  let alive = true;
  let appReady = false;
  let visualDone = false;
  let timedOut = false;
  let exiting = false;
  let raf = null;
  let abortAssets = null;
  let slowTimer;
  let maxTimer;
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

  function cancelTimer(id) {
    if (id === undefined || id === null) return;
    win.clearTimeout(id);
    timers.delete(id);
  }

  function listen(target, name, callback) {
    target.addEventListener(name, callback);
    removers.push(() => target.removeEventListener(name, callback));
  }

  function stopVisual() {
    if (raf !== null) win.cancelAnimationFrame(raf);
    raf = null;
    abortAssets?.();
    abortAssets = null;
  }

  function finish(reason, completed) {
    if (!alive) return;
    alive = false;
    stopVisual();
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

  function revealWhenReady() {
    if (!alive || !appReady || !visualDone || exiting) return;
    if (reduced.matches || timedOut) {
      finish('ready', true);
      return;
    }
    exiting = true;
    stopVisual();
    ui.root.dataset.state = 'exiting';
    ui.root.classList.add('edu-splash--leaving');
    later(() => finish('ready', true), EXIT_MS);
  }

  function startVisual(assetsOK) {
    if (!alive || timedOut) return;
    if (!assetsOK) {
      ui.lockup.hidden = true;
      ui.textLogo.hidden = false;
      visualDone = true;
      ui.root.dataset.state = 'waiting';
      revealWhenReady();
      return;
    }
    if (visualDone) return;
    if (reduced.matches) {
      renderFrame(ui, ANIMATION_MS);
      visualDone = true;
      ui.root.dataset.state = 'waiting';
      revealWhenReady();
      return;
    }
    ui.root.dataset.state = 'animating';
    renderFrame(ui, 0);
    const startedAt = win.performance.now();
    function tick(now) {
      if (!alive || timedOut || visualDone) return;
      const elapsed = Math.min(ANIMATION_MS, now - startedAt);
      renderFrame(ui, elapsed);
      if (elapsed < ANIMATION_MS) raf = win.requestAnimationFrame(tick);
      else {
        raf = null;
        visualDone = true;
        ui.root.dataset.state = 'waiting';
        revealWhenReady();
      }
    }
    raf = win.requestAnimationFrame(tick);
  }

  function showTimeout() {
    if (!alive || appReady) return;
    timedOut = true;
    stopVisual();
    visualDone = true;
    cancelTimer(slowTimer);
    ui.root.dataset.state = 'error';
    ui.lockup.hidden = true;
    ui.textLogo.hidden = true;
    ui.status.textContent = '';
    ui.error.hidden = false;
    ui.errorTitle.focus({ preventScroll: true });
    try {
      // Notifications may return a promise; it never controls overlay removal.
      Promise.resolve(onTimeout?.()).catch(() => {});
    } catch {
      // The accessible built-in recovery UI stays available if notification code fails.
    }
  }

  function waitForAssets(images) {
    return new Promise(resolve => {
      let settled = false;
      let timeout;
      const imageRemovers = [];
      const done = ok => {
        if (settled) return;
        settled = true;
        cancelTimer(timeout);
        imageRemovers.splice(0).forEach(remove => remove());
        abortAssets = null;
        resolve(ok);
      };
      abortAssets = () => done(false);
      timeout = later(() => done(false), ASSET_WAIT_MS);
      const loads = images.map(img => {
        if (typeof img.decode === 'function') {
          return Promise.resolve().then(() => img.decode()).then(() => {
            if (!img.naturalWidth) throw new Error('Image has no pixels.');
          });
        }
        if (img.complete) {
          return img.naturalWidth ? Promise.resolve() : Promise.reject(new Error('Image unavailable.'));
        }
        return new Promise((loaded, failed) => {
          const onLoad = () => img.naturalWidth ? loaded() : failed(new Error('Image has no pixels.'));
          const onError = () => failed(new Error('Image unavailable.'));
          img.addEventListener('load', onLoad);
          img.addEventListener('error', onError);
          imageRemovers.push(() => {
            img.removeEventListener('load', onLoad);
            img.removeEventListener('error', onError);
          });
        });
      });
      Promise.all(loads).then(() => done(true), () => done(false));
    });
  }

  state.active = owner;
  if (appContainer) {
    appContainer.setAttribute('inert', '');
    appContainer.setAttribute('aria-busy', 'true');
  }
  container.append(ui.root);
  renderFrame(ui, reduced.matches ? ANIMATION_MS : 0);
  ui.root.dataset.state = 'assets';
  listen(ui.retry, 'click', () => win.location.reload());
  listen(reduced, 'change', () => {
    if (!reduced.matches || !alive || timedOut) return;
    if (raf !== null) win.cancelAnimationFrame(raf);
    raf = null;
    renderFrame(ui, ANIMATION_MS);
    visualDone = true;
    if (exiting) finish('ready', true);
    else {
      ui.root.dataset.state = 'waiting';
      revealWhenReady();
    }
  });
  slowTimer = later(() => {
    if (!appReady && !timedOut) ui.status.textContent = 'Загрузка занимает больше времени…';
  }, slowAfterMs);
  maxTimer = later(showTimeout, maxWaitMs);
  waitForAssets([ui.wordmark, ui.letterE, ui.letterP]).then(startVisual);

  return Object.freeze({
    ready() {
      if (!alive) return;
      appReady = true;
      cancelTimer(slowTimer);
      cancelTimer(maxTimer);
      revealWhenReady();
    },
    fail() {
      // Contract: an application-owned error UI is already mounted underneath.
      finish('failed', true);
    },
    dispose() { finish('disposed', false); },
    finished,
  });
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

function createOverlay(doc, sources) {
  const make = (tag, className) => {
    const element = doc.createElement(tag);
    element.className = className;
    return element;
  };
  const root = make('div', 'edu-splash');
  root.setAttribute('data-edu-splash', '');
  const stage = make('div', 'edu-splash__stage');
  const lockup = make('div', 'edu-splash__lockup');
  lockup.setAttribute('role', 'img');
  lockup.setAttribute('aria-label', 'EDU POS');
  const wordMask = make('div', 'edu-splash__wordmark-mask');
  const badge = make('div', 'edu-splash__badge');
  const monogram = make('div', 'edu-splash__monogram');
  const image = (className, src) => {
    const img = make('img', className);
    img.alt = '';
    img.decoding = 'async';
    img.draggable = false;
    img.src = src;
    return img;
  };
  const wordmark = image('edu-splash__wordmark', sources.wordmark);
  const letterE = image('edu-splash__letter edu-splash__letter--e', sources.mark);
  const letterP = image('edu-splash__letter edu-splash__letter--p', sources.mark);
  wordMask.append(wordmark);
  monogram.append(letterE, letterP);
  badge.append(monogram);
  lockup.append(wordMask, badge);
  const textLogo = make('div', 'edu-splash__text-logo');
  textLogo.textContent = 'EDU POS';
  textLogo.hidden = true;
  const status = make('p', 'edu-splash__status');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  status.setAttribute('aria-atomic', 'true');
  const error = make('div', 'edu-splash__error');
  error.hidden = true;
  const errorTitle = make('h1', 'edu-splash__error-title');
  errorTitle.textContent = 'Не удалось загрузить EDU POS';
  errorTitle.setAttribute('tabindex', '-1');
  const errorText = make('p', 'edu-splash__error-text');
  errorText.textContent = 'Приложение не ответило. Попробуйте загрузить его ещё раз.';
  const retry = make('button', 'edu-splash__retry');
  retry.type = 'button';
  retry.textContent = 'Повторить загрузку';
  error.append(errorTitle, errorText, retry);
  stage.append(lockup, textLogo, error);
  root.append(stage, status);
  return { root, lockup, badge, wordMask, wordmark, letterE, letterP,
    textLogo, status, error, errorTitle, retry };
}

function renderFrame(ui, milliseconds) {
  const time = Math.max(0, Math.min(ANIMATION_MS, milliseconds));
  const ease = x => 1 - Math.pow(1 - Math.max(0, Math.min(1, x)), 3);
  const segment = (start, end) => ease((time - start) / (end - start));
  const grow = segment(150, 550);
  const expand = segment(950, 1600);
  const size = 6 + 66 * grow;
  const badgeLeft = 103 * (1 - expand);
  ui.badge.style.width = `${size}px`;
  ui.badge.style.height = `${size}px`;
  ui.badge.style.left = `${badgeLeft + (72 - size) / 2}px`;
  ui.badge.style.top = `${(72 - size) / 2}px`;
  ui.badge.style.borderRadius = `${size / 2 * (1 - grow) + 22 * grow}px`;
  ui.letterE.style.clipPath = `inset(0 49% ${100 * (1 - segment(400, 720))}% 0)`;
  ui.letterP.style.clipPath = `inset(${100 * (1 - segment(650, 1000))}% 0 0 51%)`;
  ui.wordMask.style.left = `${badgeLeft + 72 + 18 * expand}px`;
  ui.wordmark.style.transform = `translateX(${-188 * (1 - expand)}px)`;
  ui.root.dataset.time = String(Math.round(time));
}
