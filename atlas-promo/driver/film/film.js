// Монтаж обучения. Время в секундах ролика; кадры съёмки, камера и выделения привязаны к словам диктора (time.mjs, scenes.mjs).
import { all, move, rotX, rotY, rotZ, size } from '/film/engine.js';
import { FULL, scenes } from './scenes.mjs';
import { timeline } from './time.mjs';

const clamp = (x, a = 0, b = 1) => Math.min(Math.max(x, a), b);
const lerp = (a, b, k) => a + (b - a) * k;
const EASE = { io: (x) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2), soft: (x) => (x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2), out: (x) => 1 - (1 - x) ** 4, in: (x) => x ** 3 };
const go = (t, a, b, ease = 'io') => EASE[ease](clamp((t - a) / (b - a)));
/** Появиться в `a`, уйти к `b`. */
const life = (t, a, b, inn = 0.35, out = 0.25) => Math.min(go(t, a, a + inn, 'out'), 1 - go(t, b - out, b, 'soft'));
const SW = 390, SH = 844;

export function film({ takes, jumps, words: spoken, pictures, drawn, slot, W, H, layout }) {
  const wide = layout === 'wide';
  const T = timeline(spoken), LENGTH = T.length;
  const last = (l) => l[l.length - 1];

  // ——— Какой кадр съёмки на экране ———
  const find = (f, ms) => { let a = 0, b = f.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (f[m].t <= ms + 0.01) a = m; else b = m - 1; } return f[a]; };
  const chapterOf = (id) => T.chapters.find((c) => c.id === id);
  const IN = 0.5, OUT = 0.5; // телефон приходит чуть раньше главы и уходит чуть позже
  const window_ = (t) => T.chapters.find((c) => t > c.open - IN && t < c.to + OUT);
  const clipAt = (t) => { const c = window_(t); if (!c) return null; const x = clamp(t, c.open, c.to - 0.001); return { clip: last(T.clips.filter((k) => k.chapter === c.id && k.from <= x + 1e-6)), x }; };
  const shot = (t) => { const c = clipAt(t); return c && { name: c.clip.name, clip: c.clip, frame: find(takes[c.clip.name].frames, (c.x - c.clip.from) * 1000) }; };

  // ——— Касания, ползунки и сцены каждой съёмки ———
  const PLAN = {}, TOUCH = [], DRAGS = [], MELT = [];
  for (const c of T.clips) {
    const take = takes[c.name]; if (!take) continue;
    const taps = take.taps.filter((x) => x.name && /^[a-z]/.test(x.name)).map((x) => ({ ...x, at: c.from + x.t / 1000, clip: c }));
    const drags = take.drags.map((d) => ({ at: c.from + d.t / 1000, end: c.from + d.end / 1000, y: d.y, path: d.path.map(([ms, x]) => [c.from + ms / 1000, x]), clip: c }));
    TOUCH.push(...taps); DRAGS.push(...drags);
    const tap = (name) => { const x = taps.find((k) => k.name === name); if (!x) throw new Error(`нет касания ${name} в ${c.name}`); return x.at; };
    PLAN[c.name] = scenes(c, { w: T.word, b: T.beat, tap, drag: (n) => { if (!drags[n]) throw new Error(`нет ползунка ${n} в ${c.name}`); return drags[n].at; } });
    if (c.from > chapterOf(c.chapter).open + 0.01) MELT.push(c.from);
    // Экраны, которые приложение меняет за один кадр (jumps.mjs), коротко растворяются.
    for (const ms of [...(jumps[c.name] ?? []), ...taps.filter((x) => c.name === 'cancel' && x.name === 'cancel').map((x) => x.t + 100)]) if (c.from + ms / 1000 - (MELT.at(-1) ?? -1) > 0.2) MELT.push(c.from + ms / 1000);
  }
  const FADE = 0.24;
  const melt = (t) => { const c = MELT.filter((x) => t >= x - 0.002 && t < x + FADE).sort((a, b) => a - b).pop(); return c === undefined ? null : { at: c - 0.02, left: 1 - go(t, c, c + FADE, 'soft') }; };

  // ——— Камера: точка экрана по высоте и крупность; телефон всегда заполняет место под заголовком ———
  const KEYS = [];
  for (const ch of T.chapters) {
    KEYS.push({ at: ch.open - IN - 0.02, pose: FULL, cut: true });
    for (const c of T.clips.filter((x) => x.chapter === ch.id)) for (const [at, pose] of PLAN[c.name]?.cam ?? []) KEYS.push({ at: Math.max(at, ch.open), pose });
  }
  const K = wide ? 0.677 : 1, ZONE = wide ? [-500, 500] : [-545, 935], CX = wide ? 455 : 0, MOVE = 0.95;
  const place = ([cy, s0]) => { const s = s0 * K; let py = (ZONE[0] + ZONE[1]) / 2; if (s0 > FULL[1] + 0.01) { py = Math.min(py, ZONE[0] + cy * s); py = Math.max(py, ZONE[1] - (SH - cy) * s); } return { s, y: py - (cy - SH / 2) * s }; };
  const pose = (t) => {
    let i = KEYS.findIndex((k) => k.at > t); if (i < 0) i = KEYS.length; i--; if (i < 0) return { ...place(FULL), tilt: 0 };
    let now = place(KEYS[i].pose), tilt = i % 2 ? 1 : -1;
    if (!KEYS[i].cut) { let from = place(KEYS[i - 1].pose), ft = -tilt; const kk = go(t, KEYS[i].at, KEYS[i].at + MOVE); now = { s: Math.exp(lerp(Math.log(from.s), Math.log(now.s), kk)), y: lerp(from.y, now.y, kk) }; tilt = lerp(ft, tilt, kk); }
    return { ...now, tilt };
  };
  // Следующая точка не начинается, пока камера ещё идёт к прежней.
  for (let i = 1; i < KEYS.length; i++) if (!KEYS[i].cut && !KEYS[i - 1].cut) KEYS[i].at = Math.max(KEYS[i].at, KEYS[i - 1].at + MOVE);
  const phoneAt = (t) => {
    const p = pose(t), c = window_(t); let y = p.y, a = 0;
    if (c) { const inn = 1 - go(t, c.open - IN, c.open + 0.25, 'out'), out = go(t, c.to + 0.02, c.to + OUT, 'in'); y += (inn + out) * (wide ? 1700 : 2500); a = inn * 16 + out * 10; }
    const ry = p.tilt * 3.2 + Math.sin(t * 0.7) * 0.9, rx = 2.4 + Math.sin(t * 0.53 + 1) * 0.6 + a;
    return { ...p, y, m: all(move(CX, y), rotX(rx), rotY(ry + (wide ? -3 : 0)), size(p.s)) };
  };

  // ——— Рисунки, которых нет в приложении ———
  const bar = (time, light) => drawn(SW * 4, 48 * 4, (c) => {
    c.scale(4, 4); c.fillStyle = c.strokeStyle = light ? '#f4f4f5' : '#12161e';
    c.font = '600 14.5px Title'; c.textBaseline = 'middle'; c.fillText(time, 30, 27);
    for (let i = 0; i < 4; i++) { c.beginPath(); c.roundRect(302 + i * 4.6, 30.5 - i * 2.4 - 3, 3, 3 + i * 2.4, 0.9); c.fill(); }
    c.beginPath(); c.roundRect(329.5, 20.7, 24, 11.6, 3.6); c.lineWidth = 1; c.globalAlpha = 0.45; c.stroke(); c.globalAlpha = 1;
    c.beginPath(); c.roundRect(331.4, 22.6, 17, 7.8, 2); c.fill(); c.globalAlpha = 0.45; c.beginPath(); c.roundRect(355, 24.6, 1.6, 4, 0.8); c.fill();
  });
  const bars = new Map();
  const status = (time, light) => { const k = time + light; if (!bars.has(k)) bars.set(k, bar(time, light)); return bars.get(k); };
  const clock = (s) => { const [h, m, x] = takes[s.name].start.slice(11).split(':').map(Number); const n = h * 3600 + m * 60 + x + 6 + s.frame.t / 1000; return `${Math.floor(n / 3600)}:${String(Math.floor(n / 60) % 60).padStart(2, '0')}`; };
  const words = (text, px, color, spacing = -0.03) => {
    const probe = new OffscreenCanvas(8, 8).getContext('2d'); probe.font = `600 ${px}px Title`; probe.letterSpacing = `${px * spacing}px`;
    const wide_ = probe.measureText(text).width, w = Math.ceil(wide_ + px * 0.4), h = Math.ceil(px * 1.5);
    return Object.assign(drawn(w, h, (c) => { c.font = `600 ${px}px Title`; c.letterSpacing = `${px * spacing}px`; c.fillStyle = color; c.textAlign = 'center'; c.textBaseline = 'alphabetic'; c.fillText(text, w / 2, px * 1.08); }), { px, ink: wide_ });
  };
  /** Надпись высотой букв `px`; `side` −1 — от левого края, 0 — по середине, 1 — от правого. */
  const write = (tex, x, y, px, alpha, { side = 0, blur = 0 } = {}) => { const k = px / tex.px; return { x: x - side * (tex.ink / 2) * k, y, w: tex.w * k, h: tex.h * k, tex, alpha, blur }; };
  const WHITE = '#ffffff', GREY = '#a3a3a9', DEEP = '#6d6d73';
  const fit = (tex, px, room) => Math.min(px, (px * room) / ((tex.ink * px) / tex.px));

  const HEADS = T.beats.filter((b) => chapterOf(b.chapter)).map((b, i, l) => {
    const c = chapterOf(b.chapter), next = l[i + 1]?.chapter === b.chapter ? l[i + 1] : null, first = l[i - 1]?.chapter !== b.chapter;
    return { on: first ? c.open - 0.1 : b.at - 0.3, off: next ? next.at - 0.22 : c.to + 0.2, head: words(b.head, 176, WHITE, -0.04), sub: b.sub ? words(b.sub, 96, GREY, -0.015) : null };
  });
  function heads(t) {
    const q = [];
    for (const { on, off, head, sub } of HEADS) {
      if (t < on || t > off) continue;
      [[head, wide ? 112 : 90, 0], [sub, wide ? 58 : 50, 1]].forEach(([tex, px, i]) => {
        if (!tex) return; const a = life(t, on + i * 0.07, off, 0.45, 0.22), up = (1 - go(t, on + i * 0.07, on + i * 0.07 + 0.5, 'out')) * 26, size_ = fit(tex, px, wide ? 900 : 980);
        q.push(wide ? write(tex, -860, (i ? 74 : -42) + up, size_, a, { side: -1, blur: (1 - a) * 16 }) : write(tex, 0, (i ? -668 : -776) + up, size_, a, { blur: (1 - a) * 16 }));
      });
    }
    return q;
  }
  // Под заголовком экран телефона уходит в чёрное.
  const veil = drawn(8, 512, (c) => { const g = c.createLinearGradient(0, 0, 0, 512); g.addColorStop(0, 'rgba(3,3,4,1)'); g.addColorStop(0.74, 'rgba(3,3,4,1)'); g.addColorStop(1, 'rgba(3,3,4,0)'); c.fillStyle = g; c.fillRect(0, 0, 8, 512); });

  // ——— Выделение: экран темнеет, названная часть остаётся светлой и чуть приподнята ———
  const LIGHTS = T.clips.flatMap((c) => (PLAN[c.name]?.light ?? []).map(([name, on, off, more = {}]) => ({ clip: c, name, on, off: Math.max(off, on + 0.35), r: 16, ...more })));
  const rectOf = (l, marks) => { const b = l.box ?? marks[l.name]; if (!b) return null; const g = l.grow ?? [0, 0, 0, 0]; const x = Math.max(b[0] - g[0], 3), y = b[1] - g[1]; return [x, y, Math.min(b[0] + b[2] + g[2], SW - 3) - x, b[3] + g[1] + g[3]]; };

  for (const c of T.clips) {
    const l = LIGHTS.filter((x) => x.clip === c).sort((a, b) => a.on - b.on), frames = takes[c.name].frames;
    l.forEach((x, i) => {
      // Соседние выделения переходят одно в другое, экран между ними не вспыхивает.
      const next = l[i + 1]; if (next && next.on - x.off < 0.95) x.off = Math.max(x.off, next.on);
      // Нажатая кнопка исчезает сама: затемнение после этого сходит плавно.
      let was = false; for (const k of frames) { const t = c.from + k.t / 1000; if (t < x.on) continue; if (t > x.off + 0.25) break; const has = !!rectOf(x, k.marks); if (was && !has) { x.off = Math.min(x.off, t - 0.001); x.gone = t; break; } was ||= has; }
    });
  }

  // ——— Палец ———
  const finger = (x, y, press, alpha, m) => {
    const r = 17 - press * 3, at = { m, x: x - SW / 2, y: y - SH / 2, z: 26 };
    return [{ ...at, y: at.y + 3, w: r * 2 + 4, h: r * 2 + 4, r: 99, z: 22, mode: 'shadow', soft: 7, color: [0, 0, 0, 1], alpha: alpha * 0.4 }, { ...at, w: r * 2, h: r * 2, r, color: [0.08, 0.08, 0.1, 0.34 + press * 0.16], alpha }, { ...at, w: r * 2, h: r * 2, r, mode: 'ring', line: 2, color: [1, 1, 1, 0.95], alpha }];
  };
  function fingers(t, m) {
    const q = [];
    for (const f of TOUCH) {
      const on = f.at - 0.6, off = f.at + 0.4; if (t < on || t > off) continue;
      const side = f.x > SW / 2 ? -1 : 1, down = f.y > 560 ? -1 : 1, g = go(t, on, f.at - 0.06, 'soft');
      const press = Math.min(go(t, f.at - 0.07, f.at + 0.02, 'soft'), 1 - go(t, f.at + 0.1, f.at + 0.24, 'soft')), a = Math.min(go(t, on, on + 0.16, 'soft'), 1 - go(t, off - 0.16, off, 'soft'));
      q.push(...finger(lerp(f.x + side * 62, f.x, g), lerp(f.y + down * 104, f.y, g), press, a, m));
      const w = clamp((t - f.at) / 0.42); if (w > 0 && w < 1) q.push({ m, x: f.x - SW / 2, y: f.y - SH / 2, w: 26 + 62 * EASE.out(w), h: 26 + 62 * EASE.out(w), r: 99, z: 24, mode: 'ring', line: 1.8, color: [1, 1, 1, 0.8], alpha: (1 - w) ** 1.5 });
    }
    for (const d of DRAGS) {
      const on = d.at - 0.6, off = d.end + 0.32; if (t < on || t > off) continue;
      let i = d.path.findIndex(([at]) => at > t); if (i < 0) i = d.path.length;
      const x0 = d.path[0][1], a0 = d.path[i - 1], a1 = d.path[Math.min(i, d.path.length - 1)], x = !a0 ? x0 : a1[0] > a0[0] ? lerp(a0[1], a1[1], clamp((t - a0[0]) / (a1[0] - a0[0]))) : a0[1];
      const g = go(t, on, d.at - 0.06, 'soft'), press = Math.min(go(t, d.at - 0.07, d.at + 0.02, 'soft'), 1 - go(t, d.end, d.end + 0.14, 'soft')), a = Math.min(go(t, on, on + 0.16, 'soft'), 1 - go(t, off - 0.16, off, 'soft'));
      q.push(...finger(x + (1 - g) * 58, d.y - (1 - g) * 96, press, a, m));
    }
    return q;
  }

  // ——— Телефон ———
  let mid = null;
  function phone(t) {
    const { m } = phoneAt(t), q = [], s = shot(mid ?? t);
    const B = { w: SW + 22, h: SH + 22, r: 61 }, N = 10, D = 30;
    for (const [bx, by, bh] of [[-1, -190, 34], [-1, -128, 58], [-1, -58, 58], [1, -110, 92]]) for (let i = 0; i < 4; i++) q.push({ m, x: bx * (B.w / 2 + 0.6), y: by, w: 5, h: bh, r: 2, z: -D / 2 - 4 + i * 2, mode: 'edge', color: [0.16, 0.16, 0.17, 1], color2: [0.75, 0.75, 0.78, 1] });
    for (let i = 0; i <= N; i++) { const z = -D + (D * i) / N, e = Math.min(i, N - i) / 1.5, inset = e < 1 ? (1 - e) * 1.6 : 0; q.push({ m, x: 0, y: 0, w: B.w - inset * 2, h: B.h - inset * 2, r: B.r - inset, z, mode: 'edge', color: [0.13, 0.13, 0.14, 1], color2: [0.93, 0.93, 0.95, 1] }); }
    q.push({ m, x: 0, y: 0, w: SW + 17, h: SH + 17, r: 58.5, z: 0.1, color: [0.012, 0.012, 0.014, 1] });
    const face = { m, x: 0, y: 0, w: SW, h: SH, r: 50, z: 0.2 };
    q.push({ ...face, tex: slot.a });
    const old = melt(mid ?? t); if (old) q.push({ ...face, z: 0.22, tex: slot.b, alpha: old.left });
    // Красная полоса «Нет соединения» и тёмная тема: значки телефона светлые.
    const cue = takes[s.name].cues, dark = TOUCH.find((x) => x.clip.name === s.name && x.name === 'dark'), ms = s.frame.t;
    const night = (cue.setNetwork !== undefined && ms > cue.setNetwork + 260 && ms < cue.setNetwork1 + 260) || (dark && ms > dark.t + 130);
    q.push({ m, x: 0, y: -SH / 2 + 24, w: SW, h: 48, z: 0.4, tex: status(clock(s), !!night) });
    q.push({ m, x: 0, y: -SH / 2 + 26, w: 13, h: 13, r: 6.5, z: 0.45, color: [0.01, 0.01, 0.012, 1] });

    const lit = LIGHTS.filter((l) => l.clip === s.clip && t > l.on && t < l.off + 0.3).map((l) => ({ l, r: rectOf(l, s.frame.marks), a: Math.min(go(t, l.on, l.on + 0.24, 'soft'), 1 - go(t, l.off, l.off + (l.gone ? 0.3 : 0.24), 'soft')) })).filter((x) => x.a > 0.004 && (x.r || x.l.gone));
    const dim = Math.min(lit.reduce((sum, x) => sum + x.a, 0), 1);
    if (dim > 0) q.push({ ...face, z: 0.6, color: [0.02, 0.025, 0.04, 1], alpha: dim * 0.44 });
    for (const { l, r, a } of lit) {
      if (!r) continue;
      const z = 3 + 15 * go(t, l.on, l.on + 0.45, 'out') * (1 - go(t, l.off - 0.02, l.off + 0.2, 'soft'));
      const box = { m, x: r[0] + r[2] / 2 - SW / 2, y: r[1] + r[3] / 2 - SH / 2, w: r[2], h: r[3], r: Math.min(l.r, r[3] / 2) };
      q.push({ ...box, y: box.y + 5, z: 1, mode: 'shadow', soft: 15, color: [0, 0, 0, 1], alpha: 0.42 * a });
      q.push({ ...box, z, uv: [r[0] / SW, r[1] / SH, (r[0] + r[2]) / SW, (r[1] + r[3]) / SH], tex: slot.a, mode: 'image', alpha: a });
      q.push({ ...box, w: box.w + 3, h: box.h + 3, r: box.r + 1.5, z: z + 0.1, mode: 'ring', line: 2, color: [0.09, 0.43, 1, 1], alpha: a });
    }
    q.push(...fingers(t, m));
    return q;
  }

  // ——— Карточки глав ———
  const NUMBER = T.chapters.map((c) => words(String(c.number), 260, DEEP, -0.04)), NAME = T.chapters.map((c) => words(c.title, 240, WHITE, -0.045));
  function cards(t) {
    const q = [];
    T.chapters.forEach((c, i) => {
      const on = c.at + (i ? 0.4 : 0.05), off = c.open - 0.36; if (t < on || t > off) return;
      const a = life(t, on, off, 0.42, 0.3), b = life(t, on + 0.09, off, 0.42, 0.3), up = (x) => (1 - go(t, x, x + 0.6, 'out')) * 34 - go(t, off - 0.35, off, 'in') * 40, px = fit(NAME[i], wide ? 150 : 132, wide ? 1500 : 960);
      q.push(write(NUMBER[i], 0, -118 * (wide ? 1.1 : 1) + up(on), px, a, { blur: (1 - a) * 20 }), write(NAME[i], 0, 34 + up(on + 0.09), px, b, { blur: (1 - b) * 20 }));
      T.chapters.forEach((_, n) => q.push({ x: (n - 4.5) * 56, y: 190, w: 46, h: 5, r: 2.5, color: n <= i ? [1, 1, 1, 1] : [0.3, 0.3, 0.32, 1], alpha: b * (n === i ? go(t, on + 0.1, on + 0.5, 'soft') * 0.75 + 0.25 : 1) }));
    });
    return q;
  }

  // ——— Начало и конец: такси проезжает и открывает слово ATLAS ———
  const KC = wide ? 0.62 : 1;
  const drive = (t, a, stop, leave) => { const inn = EASE.out(clamp((t - a) / (stop - a))), out = clamp((t - leave) / 0.62) ** 2.6; return { x: lerp(-1500, 0, inn) + out * 1900, turn: Math.exp(-((t - stop + 0.16) ** 2) / 0.012) * 1.5 - clamp((t - leave) / 0.25) * 1.6 }; };
  const car = (t, { x, turn }, y, w) => { const m = all(move(x * KC, y * KC), rotZ(turn), size(KC)); return [{ m: move(x * KC, y * KC), x: 0, y: w * 0.255 * KC, w: w * 1.15 * KC, h: w * 0.3 * KC, mode: 'light', color: [0.9, 0.7, 0.2, 0.2] }, { m, x: 0, y: 0, w, h: w, tex: pictures.taxi }, { m, x: w * 0.42, y: w * 0.105, w: w * 0.62, h: w * 0.4, z: 2, mode: 'light', color: [1, 0.95, 0.82, 0.3] }]; };
  const A = [0.0, 0.95, 1.2], E0 = T.ending + 0.45, Z = [E0, E0 + 0.95, E0 + 1.2];
  const TAXI1 = (t) => drive(t, ...A), TAXI2 = (t) => drive(t, ...Z);
  const logo = (t, at, line, lineAt, off = 1e9) => {
    const q = [], w = 840 * KC, h = (w * 207) / 1006, y = (40 - go(t, off - 0.3, off, 'in') * 60) * KC, gone = 1 - go(t, off - 0.3, off, 'soft');
    const show = clamp((at.x * KC - 120 * KC + w / 2) / w);
    if (show > 0) q.push({ x: -w / 2 + (w * show) / 2, y, w: w * show, h, tex: pictures.word, uv: [0, 0, show, 1], alpha: gone, blur: (1 - gone) * 16 });
    const l = go(t, lineAt, lineAt + 0.6, 'out'); if (l > 0) q.push(write(line, 0, y + h / 2 + 92 * KC + (1 - l) * 18, 62 * (wide ? 0.72 : 1), l * gone, { blur: (1 - l * gone) * 14 }));
    return q;
  };
  const LINE1 = words('Обучение водителей', 120, '#c4c4c8', -0.02), LINE2 = words('Хорошей дороги', 120, '#c4c4c8', -0.02);
  const LIST = T.word('intro', 'за') - 0.1, LIST_OFF = T.opening - 0.1;
  const ROWS = T.chapters.map((c) => ({ n: words(String(c.number), 100, DEEP, -0.02), name: words(c.title, 100, WHITE, -0.03), at: words(`${Math.floor(c.at / 60)}:${String(Math.floor(c.at % 60)).padStart(2, '0')}`, 100, GREY, -0.02) }));
  function opening(t) {
    const q = [];
    if (t < LIST + 0.3) q.push(...logo(t, TAXI1(t), LINE1, 1.55, LIST + 0.25)); if (t < 2.2) q.push(...car(t, TAXI1(t), 0, 960));
    if (t > LIST) ROWS.forEach((r, i) => {
      const on = LIST + 0.25 + i * 0.12, a = life(t, on, LIST_OFF, 0.45, 0.35), up = (1 - go(t, on, on + 0.55, 'out')) * 30; if (a <= 0) return;
      const col = wide ? Math.floor(i / 5) : 0, row = wide ? i % 5 : i, x = wide ? -800 + col * 860 : -430, y = (row - (wide ? 2 : 4.5)) * (wide ? 132 : 126) + up, px = wide ? 58 : 60, end = x + (wide ? 740 : 860), o = { blur: (1 - a) * 12 };
      q.push(write(r.n, x + 34, y, px, a, { ...o, side: 1 }), write(r.name, x + 84, y, px, a, { ...o, side: -1 }), write(r.at, end, y, px, a, { ...o, side: 1 }));
    });
    return q;
  }
  function ending(t) { const q = logo(t, TAXI2(t), LINE2, T.word('end', 'хорошей') - 0.1); if (t < Z[2] + 1) q.push(...car(t, TAXI2(t), 0, 960)); return q; }

  function scene(t, middle = t) {
    const q = [], c = window_(t); mid = middle;
    q.push({ x: CX * (c ? go(t, c.open - IN, c.open + 0.6, 'soft') * (1 - go(t, c.to, c.to + OUT, 'soft')) : 0), y: 60 * KC, w: 1900 * (wide ? 0.9 : 1), h: 2300 * KC, z: -500, mode: 'light', color: [0.34, 0.34, 0.37, 0.3] });
    if (t < T.opening) q.push(...opening(t));
    if (window_(t) && window_(mid)) { q.push(...phone(t)); if (!wide) q.push({ x: 0, y: -960 + 210, w: 1400, h: 430, tex: veil, alpha: 1 }); }
    q.push(...heads(t), ...cards(t));
    if (t > T.ending) q.push(...ending(t));
    return { quads: q, back: [0.012, 0.012, 0.014], far: 2600 * (wide ? 0.75 : 1), zoom: W / (wide ? 1920 : 1080), focus: 0, aperture: 0, fade: Math.min(go(t, -0.05, 0.2, 'soft'), 1 - go(t, LENGTH - 0.5, LENGTH - 0.05, 'soft')) };
  }

  /** Сколько пикселей проходит всё за один кадр: по этому числу выбирается, сколько проб нужно смазу. */
  const speed = (t, shutter) => {
    const px = W / (wide ? 1920 : 1080), a = t - shutter / 2, b = t + shutter / 2; let d = 0;
    if (t < 2.2) d = Math.abs(TAXI1(a).x - TAXI1(b).x) * KC; if (t > T.ending) d = Math.abs(TAXI2(a).x - TAXI2(b).x) * KC;
    if (window_(t)) { const p = phoneAt(a), n = phoneAt(b); for (const y of [-SH / 2, SH / 2]) d = Math.max(d, Math.abs(p.y - n.y + y * (p.s - n.s))); }
    return d * px;
  };
  const files = (t) => { const s = shot(t); if (!s) return []; const old = melt(t), o = old && shot(old.at); return [['a', s.name, s.frame.file], ...(o ? [['b', o.name, o.frame.file]] : [])]; };
  const at = (name, cue) => { const c = T.clips.find((x) => x.name === name); return c.from + takes[name].cues[cue] / 1000; };
  const cues = { taps: TOUCH.map((x) => x.at), drags: DRAGS.map((d) => [d.at, d.end]), cards: T.chapters.map((c) => [c.at, c.open]), melts: MELT, lights: LIGHTS.map((l) => l.on), moves: KEYS.filter((k) => !k.cut).map((k) => k.at), ending: T.ending, opening: T.opening, taxi: [A, Z], list: LIST,
    events: T.clips.flatMap((c) => Object.keys(takes[c.name].cues).filter((k) => !k.startsWith('speed') && !k.startsWith('go') && !k.startsWith('waited')).map((k) => [`${c.name}:${k}`, at(c.name, k)])) };
  // Для проверки: какие выделения не нашли свою часть экрана.
  const lost = LIGHTS.filter((l) => { const t = (l.on + l.off) / 2, s = shot(t); return !s || s.clip !== l.clip || !rectOf(l, s.frame.marks); }).map((l) => `${l.clip.name}:${l.name}`);
  return { length: LENGTH, scene, files, speed, cues, lost, lights: LIGHTS.map((l) => [l.clip.name, l.name, +l.on.toFixed(2), +l.off.toFixed(2)]) };
}
