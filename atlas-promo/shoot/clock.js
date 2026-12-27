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
  /** Карта берёт кусочки из сети, это не подчиняется часам: кадр ждёт их по настоящему времени, но недолго. */
  window.__map = async (limit = 2500) => {
    const map = window.__phoneMap;
    if (!map) return true;
    // Только кусочки самой карты: линии и машины приложение обновляет каждый кадр, их ждать нельзя.
    const ready = () => { try { const { sources } = map.getStyle(); return Object.keys(sources).every((id) => sources[id].type === 'geojson' || map.isSourceLoaded(id)); } catch { return !window.__mapSeen; } };
    for (let waited = 0; waited < limit; waited += 15) { if (ready()) { window.__mapSeen = true; return true; } await new Promise((r) => realTimeout(r, 15)); }
    return false;
  };
  window.__now = () => now;

  // Когда приложение включает звук: по этому моменту звук кладётся в ролик.
  window.__played = [];
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () { window.__played.push(now); return play.call(this); };
})();
