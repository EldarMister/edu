// Свои часы страницы: время идёт только по команде __tick, поэтому каждый кадр анимации снимается ровно в свой момент,
// как бы медленно ни работал снимок. Подменяются часы, таймеры, кадры и анимации CSS; сам код приложения не меняется.
(() => {
  const RealDate = Date;
  const realTimeout = window.setTimeout.bind(window);
  const realFrame = window.requestAnimationFrame.bind(window);
  const base = new RealDate(window.__START ?? '2026-12-23T19:30:00').getTime();
  let now = 0;
  let next = 1;
  const timers = new Map();
  let frames = new Map();

  class FakeDate extends RealDate {
    constructor(...a) { if (a.length) super(...a); else super(base + now); }
    static now() { return base + now; }
  }
  window.Date = FakeDate;
  performance.now = () => now;
  Object.defineProperty(Event.prototype, 'timeStamp', { get: () => now });

  const add = (fn, ms, args, every) => { const id = next++; timers.set(id, { fn, at: now + Math.max(Number(ms) || 0, 0), every, args }); return id; };
  window.setTimeout = (fn, ms, ...args) => add(fn, ms, args, 0);
  window.setInterval = (fn, ms, ...args) => add(fn, ms, args, Math.max(Number(ms) || 0, 4));
  window.clearTimeout = window.clearInterval = (id) => { timers.delete(id); };
  window.requestAnimationFrame = (fn) => { const id = next++; frames.set(id, fn); return id; };
  window.cancelAnimationFrame = (id) => { frames.delete(id); };

  const breathe = () => new Promise((r) => realTimeout(r, 0));
  const painted = () => new Promise((r) => { realFrame(() => realTimeout(r, 0)); });
  const seen = new WeakMap();
  const sync = () => {
    for (const a of document.getAnimations()) {
      if (!seen.has(a)) { seen.set(a, now); a.pause(); }
      const t = now - seen.get(a);
      const end = a.effect?.getComputedTiming().endTime ?? 0;
      if (t >= end && Number.isFinite(end)) a.finish(); else a.currentTime = t;
    }
  };

  /** Продвинуть время на `ms`. Таймеры срабатывают по очереди, каждый в свой срок. */
  window.__tick = async (ms) => {
    const end = now + ms;
    for (let i = 0; i < 500; i++) {
      let first;
      for (const [id, t] of timers) if (t.at <= end && (!first || t.at < first[1].at)) first = [id, t];
      if (!first) break;
      const [id, t] = first;
      now = Math.max(now, t.at);
      if (t.every) t.at = now + t.every; else timers.delete(id);
      if (typeof t.fn === 'function') t.fn(...t.args);
      await breathe();
    }
    now = end;
    const batch = frames;
    frames = new Map();
    for (const fn of batch.values()) fn(now);
    await breathe();
    sync();
    await painted();
    sync();
    return now;
  };
  window.__now = () => now;

  // Плавную прокрутку браузер ведёт по настоящим часам, поэтому здесь она идёт по своим.
  const jump = Element.prototype.scroll; const runs = new WeakMap();
  const glide = function (a, b) {
    const to = typeof a === 'object' ? a : { left: a, top: b };
    if (to?.behavior !== 'smooth') { runs.delete(this); return typeof a === 'object' ? jump.call(this, a) : jump.call(this, a, b); }
    const x0 = this.scrollLeft, y0 = this.scrollTop, x1 = to.left ?? x0, y1 = to.top ?? y0, began = now; const me = {}; runs.set(this, me);
    const long = Math.min(420 + Math.hypot(x1 - x0, y1 - y0) * 0.35, 760);
    const step = () => { if (runs.get(this) !== me) return; const k = Math.min((now - began) / long, 1), e = k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2; jump.call(this, { left: x0 + (x1 - x0) * e, top: y0 + (y1 - y0) * e, behavior: 'instant' }); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  };
  Element.prototype.scroll = Element.prototype.scrollTo = glide;

  // Когда приложение включает звук: по этому моменту звук кладётся в ролик.
  window.__played = [];
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () { window.__played.push(now); return play.call(this); };
})();
