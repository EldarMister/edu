// Монтаж: что, где и когда в кадре. Время в секундах, 100 ударов в минуту: удар — 0,6 с, касания и смены стоят на ударах и под словами диктора.
// Координаты на телефоне — в точках экрана приложения (390 × 844), в кадре — в пикселях от середины.
import { all, move, rotX, rotY, rotZ, size } from './engine.js';

const clamp = (x, a = 0, b = 1) => Math.min(Math.max(x, a), b);
const lerp = (a, b, k) => a + (b - a) * k;
const EASE = {
  io: (x) => (x < 0.5 ? 8 * x ** 4 : 1 - (-2 * x + 2) ** 4 / 2),
  soft: (x) => (x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2),
  out: (x) => 1 - (1 - x) ** 4,
  in: (x) => x ** 4,
  lin: (x) => x,
};
/** 0 → 1 между `a` и `b`. */
const go = (t, a, b, ease = 'io') => EASE[ease](clamp((t - a) / (b - a)));
/** Появиться в `a`, уйти в `b`. */
const life = (t, a, b, inn = 0.35, out = 0.25) => Math.min(go(t, a, a + inn, 'out'), 1 - go(t, b - out, b, 'soft'));
/** Пружина: чуть проскочить и встать. */
const spring = (t, a, f = 2.1, d = 5.5) => { const x = t - a; return x <= 0 ? 0 : 1 - Math.exp(-d * x) * Math.cos(2 * Math.PI * f * x * 0.55); };
/** Подъём части экрана: пружиной вверх в `a`, плавно вниз к `b`. */
const lift = (t, a, b, h) => h * Math.min(spring(t, a), 1.15) * (1 - go(t, b - 0.42, b));

/** Дорожка: [время, значения, как прийти]. Между точками всё движется, поэтому кадр никогда не стоит. */
function track(keys) {
  return (t) => {
    let i = keys.findIndex((k) => k[0] > t);
    if (i === 0) return keys[0][1];
    if (i < 0) return keys[keys.length - 1][1];
    const [t0, a] = keys[i - 1]; const [t1, b, e = 'io'] = keys[i];
    const k = EASE[e](clamp((t - t0) / (t1 - t0)));
    return Object.fromEntries(Object.keys(b).map((n) => [n, n === 's' ? Math.exp(lerp(Math.log(a[n]), Math.log(b[n]), k)) : lerp(a[n], b[n], k)]));
  };
}

const SW = 390, SH = 844;
const START = 1.0; // Секунда ролика, с которой начинается съёмка (shoot/shoot.mjs).
const PHONE = [0.95, 41.35]; // Телефон в кадре.

export function film({ clips, pictures, drawn, W, H, layout }) {
  const wide = layout === 'wide';
  const LENGTH = 45.0;

  // ——— Какой кадр съёмки показывает экран: время съёмки и есть время ролика ———
  const CUTS = [14.1]; const last = (l) => l[l.length - 1];
  const find = (f, ms) => { let a = 0, b = f.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (f[m].t <= ms + 0.01) a = m; else b = m - 1; } return f[a]; };
  let mid = null; // середина текущего кадра ролика
  const shot = (sub) => { const t = mid ?? sub; const take = clips.takes[Math.min(CUTS.filter((c) => t >= c).length, clips.takes.length - 1)]; return { take, frame: find(take.frames, (Math.min(t, 41.55) - START) * 1000) }; };
  const marks = (t) => shot(t).frame.marks;
  /** Приложение меняет эти экраны за один кадр; здесь прежний экран тает поверх нового. */
  const SOFT = [4.9, 10.9, 17.4334, 17.5834, 35.4, 36.7], FADE = 0.2;
  const melt = (t) => { const c = SOFT.filter((x) => t >= x - 0.002 && t < x + FADE).pop(); return c === undefined ? null : { at: c - 0.02, left: 1 - (t - c) / FADE }; };

  // ——— Телефон: куда смотрит камера ———
  // cx, cy — точка экрана телефона; px, py — где она в кадре; s — крупность; rx, ry, rz — наклон.
  const k = (cx, cy, px, py, s, rx, ry, rz) => ({ cx, cy, px, py, s, rx, ry, rz });
  const KEYS = [
    [0.95, k(195, 422, 0, 2300, 1.5, 34, -34, 10)],
    [1.95, k(195, 410, 0, 0, 1.95, 8, 20, -3), 'out'],
    [3.05, k(195, 405, 0, -10, 2.1, 5, 6, -1), 'lin'],
    [3.75, k(195, 350, 0, -20, 2.15, 11, -17, 2.5)],
    [4.1, k(195, 350, 0, -20, 2.18, 11, -16, 2.3), 'lin'],
    [4.7, k(135, 222, -30, -60, 2.8, 9, -12, 1.8)],
    [4.95, k(135, 226, -30, -60, 2.84, 9, -11, 1.6), 'lin'],
    // Карта: приложение само нашло адрес.
    [5.75, k(195, 420, 0, 10, 2.02, 12, 15, -2.5)],
    [6.5, k(195, 330, 0, -30, 2.75, 9, 6, -1)],
    [7.15, k(195, 330, 0, -30, 2.86, 8, 2, -0.4), 'lin'],
    [7.7, k(195, 700, 0, 330, 2.35, 14, -9, 1.5)],
    [7.9, k(195, 700, 0, 330, 2.36, 14, -8, 1.4), 'lin'],
    // Куда едем.
    [8.7, k(195, 215, 0, -130, 2.45, 8, 13, -2)],
    [9.0, k(195, 215, 0, -130, 2.5, 8, 11, -1.6), 'lin'],
    [10.4, k(195, 240, 0, -110, 2.62, 7, -5, 1), 'soft'],
    [10.95, k(195, 246, 0, -110, 2.64, 7, -7, 1.2), 'lin'],
    // Маршрут и цена.
    [11.7, k(195, 420, 0, 20, 2.02, 12, -17, 2.8)],
    [11.95, k(195, 426, 0, 24, 2.05, 12, -15, 2.4), 'lin'],
    [12.7, k(195, 690, 0, 290, 2.45, 13, 10, -1.5)],
    [14.3, k(195, 692, 0, 285, 2.55, 11, 3, -0.4), 'lin'],
    [14.9, k(130, 710, -40, 260, 2.95, 12, -9, 1.5)],
    [16.4, k(130, 712, -40, 255, 3.02, 11, -4, 0.8), 'lin'],
    [17.05, k(195, 760, 0, 330, 2.6, 15, 9, -1.4)],
    [17.55, k(195, 760, 0, 330, 2.64, 15, 7, -1.1), 'lin'],
    // Поиск машины.
    [18.35, k(195, 420, 0, 10, 2.05, 12, -16, 2.5)],
    [20.2, k(195, 420, 0, 10, 2.16, 9, -8, 1.2), 'lin'],
    // Водитель найден.
    [21.05, k(195, 690, 0, 230, 2.45, 13, 13, -2)],
    [23.75, k(195, 692, 0, 220, 2.6, 10, 2, -0.3), 'lin'],
    // Машина едет к пассажиру.
    [24.75, k(195, 400, 0, -30, 2.62, 25, -9, 2.4)],
    [26.6, k(195, 400, 0, -30, 2.72, 22, 9, -2.6), 'soft'],
    [27.6, k(195, 440, 0, 30, 2.05, 11, 15, -2.4)],
    [28.5, k(195, 440, 0, 30, 2.1, 10, 11, -1.8), 'lin'],
    // «Выхожу».
    [29.35, k(262, 730, 40, 270, 3.0, 13, -12, 2)],
    [31.1, k(258, 728, 40, 262, 3.1, 11, -6, 1), 'lin'],
    // В дороге.
    [31.95, k(195, 455, 0, 30, 2.12, 13, 15, -2.4)],
    [32.9, k(195, 470, 0, 40, 2.35, 16, 6, -1)],
    [34.7, k(195, 470, 0, 40, 2.45, 14, -8, 1.4), 'lin'],
    // Приехали.
    [35.65, k(195, 560, 0, 30, 2.15, 10, -15, 2.4)],
    [36.45, k(195, 640, 0, 130, 2.3, 11, -9, 1.5)],
    [36.75, k(195, 640, 0, 130, 2.32, 11, -8, 1.3), 'lin'],
    [37.55, k(195, 580, 0, 0, 2.5, 9, 9, -1.4)],
    [38.2, k(195, 580, 0, 0, 2.55, 9, 7, -1.1), 'lin'],
    [38.9, k(195, 720, 0, 240, 2.35, 13, -7, 1.2)],
    [39.1, k(195, 720, 0, 240, 2.36, 13, -6, 1.1), 'lin'],
    [39.85, k(195, 420, 0, 0, 2.25, 8, -12, 2)],
    [40.75, k(195, 420, 0, 0, 2.36, 6, 2, -0.3), 'lin'],
    [41.35, k(195, 422, 0, -2300, 1.8, -28, 26, -8), 'in'],
  ];
  // Горизонтальный кадр: телефон справа, заголовок слева; на «Спасибо» телефон выходит в середину.
  const SIDE = track([[39.0, { x: 380 }], [39.95, { x: 0 }]]);
  const pose = track(KEYS);
  const phoneAt = (t) => {
    const p = { ...pose(t) };
    p.ry += Math.sin(t * 1.1) * 0.9; p.rx += Math.sin(t * 0.83 + 1) * 0.6;
    if (wide) { p.s *= 0.62; p.px = p.px * 0.62 + SIDE(t).x; p.py *= 0.5; }
    return { ...p, m: all(move(p.px, p.py), rotZ(p.rz), rotX(p.rx), rotY(p.ry), size(p.s), move(-(p.cx - SW / 2), -(p.cy - SH / 2))) };
  };

  // ——— Рисунки, которых нет в приложении: корпус, строка состояния, плашки ———
  const bar = (time, light) => drawn(SW * 4, 48 * 4, (c) => {
    c.scale(4, 4); c.fillStyle = c.strokeStyle = light ? '#f4f4f5' : '#12161e';
    c.font = '600 14.5px Title'; c.textBaseline = 'middle'; c.fillText(time, 30, 27);
    for (let i = 0; i < 4; i++) { c.beginPath(); c.roundRect(302 + i * 4.6, 30.5 - i * 2.4 - 3, 3, 3 + i * 2.4, 0.9); c.fill(); }
    c.beginPath(); c.roundRect(329.5, 20.7, 24, 11.6, 3.6); c.lineWidth = 1; c.globalAlpha = 0.45; c.stroke(); c.globalAlpha = 1;
    c.beginPath(); c.roundRect(331.4, 22.6, 17, 7.8, 2); c.fill(); c.globalAlpha = 0.45; c.beginPath(); c.roundRect(355, 24.6, 1.6, 4, 0.8); c.fill();
  });
  // Пока машина едет, минуты на часах телефона идут: приезд в 19:36, как и обещало приложение.
  const CLOCK = [[0, '19:30'], [25.3, '19:31'], [26.5, '19:32'], [32.5, '19:33'], [33.2, '19:34'], [34.0, '19:35'], [34.9, '19:36']].map(([at, time]) => ({ at, tex: bar(time) }));
  const NIGHT = bar('19:30', true);
  const words = (text, px, color, spacing = -0.03) => {
    const probe = new OffscreenCanvas(8, 8).getContext('2d'); probe.font = `600 ${px}px Title`; probe.letterSpacing = `${px * spacing}px`;
    const w = Math.ceil(probe.measureText(text).width + px * 0.4); const h = Math.ceil(px * 1.5);
    return drawn(w, h, (c) => { c.font = `600 ${px}px Title`; c.letterSpacing = `${px * spacing}px`; c.fillStyle = color; c.textAlign = 'center'; c.textBaseline = 'alphabetic'; c.fillText(text, w / 2, px * 1.08); });
  };
  /** Плашки, как стикеры на стекле: текст, где, когда. `at` — точка экрана телефона, `z` — насколько над ним. */
  const PILLS = [
    { text: 'Адрес уже найден', on: 5.9, off: 7.35, at: [222, 246], turn: 4 },
    { text: 'Хватит пары букв', on: 9.5, off: 10.75, at: [250, 118], turn: -4 },
    { text: 'Цена до заказа', on: 12.75, off: 14.35, at: [262, 548], turn: 4 },
    { text: 'Машины рядом', on: 18.3, off: 20.0, at: [262, 196], turn: -4 },
    { text: 'Водитель найден', on: 20.75, off: 23.9, at: [238, 556], turn: -4 },
    { text: 'Едет к вам', on: 24.9, off: 26.9, at: [272, 296], turn: 5, z: 60 },
    { text: 'Водитель увидит', on: 30.35, off: 31.45, at: [246, 838], turn: -4 },
    { text: 'Сколько ещё ехать', on: 32.35, off: 34.9, at: [232, 566], turn: 4 },
  ].map((p) => ({ ...p, tex: words(p.text, 88, '#12161e') }));
  /** В горизонтальном кадре вместо плашек — крупные заголовки слева от телефона. */
  const HEADS = !wide ? [] : [
    [1.5, 3.4, 'Откройте', 'Atlas'], [3.9, 5.2, 'Нажмите', '«Такси»'], [5.5, 7.6, 'Адрес', 'уже найден'], [8.0, 10.9, 'Хватит', 'пары букв'], [11.4, 14.3, 'Цена', 'до заказа'], [14.6, 16.8, 'Эконом', 'или Комфорт'],
    [17.1, 20.2, 'Atlas ищет', 'машину'], [20.5, 24.1, 'Водитель', 'найден'], [24.5, 27.4, 'Едет к вам'], [27.7, 31.5, 'Нажмите', '«Выхожу»'], [32.0, 35.1, 'Сколько', 'ещё ехать'], [35.4, 37.0, 'Приехали'], [37.2, 39.35, 'Поставьте', 'оценку'],
  ].map(([on, off, ...lines]) => ({ on, off, lines: lines.map((x) => words(x, 176, '#ffffff', -0.04)) }));
  const HEAD = words('Нужно ехать?', 176, '#ffffff', -0.04);
  const LAST = words('Такси и доставка', 88, '#b8b8b8', -0.015);

  // ——— Палец: места касаний взяты из съёмки ———
  const FROM = { taxi: [150, 260], ask: [90, 150], first: [110, 170], comfort: [90, 70], economy: null, order: [100, 28], coming: [-100, -110], rate: [100, 34], star: [-110, 120], send: [110, 24] };
  const seen = new Map(); for (const c of clips.takes) for (const x of c.taps) if (x.t >= c.frames[0].t - 200 && x.t <= c.frames[c.frames.length - 1].t) seen.set(x.name, x);
  const TOUCH = [...seen.values()].map((x) => { const tap = START + x.t / 1000; const near = FROM[x.name] ?? [0, 0]; return { name: x.name, tap, x: x.x, y: x.y, near, on: tap - (x.name === 'economy' ? 0.95 : 0.62), off: tap + (x.name === 'comfort' ? 0.27 : 0.26), z: { taxi: 60, ask: 34, first: 44, comfort: 58, economy: 58, order: 44, coming: 76, rate: 40, star: 60, send: 40 }[x.name] ?? 30, light: ['order', 'coming', 'rate', 'send'].includes(x.name) }; });
  const finger = (x, y, z, press, alpha, light, m) => {
    const r = 15 - press * 3; const c = light ? 1 : 0.1;
    return [
      { m, x, y, w: r * 2, h: r * 2, r, z, color: light ? [1, 1, 1, 0.3 + press * 0.16] : [0.1, 0.1, 0.1, 0.16 + press * 0.12], alpha },
      { m, x, y, w: r * 2, h: r * 2, r, z, mode: 'ring', line: 1.7, color: [c, c, c, light ? 0.85 : 0.55], alpha },
    ];
  };
  function fingers(t, m) {
    const out = [];
    for (const f of TOUCH) {
      if (t < f.on || t > f.off + 0.3) continue;
      let from = [f.x + f.near[0], f.y + f.near[1]];
      if (f.name === 'economy') { const c = seen.get('comfort'); from = [c.x, c.y]; }
      const g = go(t, f.name === 'economy' ? f.tap - 0.55 : f.on, f.tap - 0.08, 'soft');
      const press = Math.min(go(t, f.tap - 0.07, f.tap + 0.02, 'soft'), 1 - go(t, f.tap + 0.1, f.tap + 0.24, 'soft'));
      const a = Math.min(go(t, f.on, f.on + 0.15, 'soft'), 1 - go(t, f.off - 0.14, f.off, 'soft'));
      if (a > 0) out.push(...finger(lerp(from[0], f.x, g) + Math.sin(g * Math.PI) * 12 - SW / 2, lerp(from[1], f.y, g) - SH / 2, f.z, press, a, f.light, m));
      const w = clamp((t - f.tap) / 0.42);
      if (w > 0 && w < 1) out.push({ m, x: f.x - SW / 2, y: f.y - SH / 2, w: 24 + 62 * EASE.out(w), h: 24 + 62 * EASE.out(w), r: 99, z: f.z, mode: 'ring', line: 1.6, color: f.light ? [1, 1, 1, 0.7] : [0.1, 0.1, 0.1, 0.4], alpha: (1 - w) ** 1.5 });
    }
    return out;
  }

  // ——— Части экрана, которые поднимаются над телефоном ———
  // [когда поднялась, когда легла, высота, имя прямоугольника из съёмки, скругление, вид]
  const part = (name, more = {}) => ({ name, ...more });
  const LIFTS = [
    // Главная: четыре услуги, «Такси» выше всех.
    [3.72, 4.89, 34, part('delivery', { r: 22 })], [3.8, 4.89, 34, part('truck', { r: 22 })], [3.88, 4.89, 34, part('food', { r: 22 })], [3.64, 4.89, 56, part('taxi', { r: 22 })],
    // Ответ поиска.
    [10.0, 10.89, 42, part('first', { r: 18, grow: [10, 0, 10, 0] })],
    // Цена: оба тарифа и дорога.
    [12.2, 16.95, 40, part('comfort', { r: 18, grow: [0, 4, 4, 0] })], [12.08, 16.95, 52, part('economy', { r: 18 })], [12.35, 16.95, 16, part('km', { ink: true })],
    [17.0, 17.43, 36, part('order', { r: 18, plain: true })],
    // Водитель: имя, машина, номер — в тот же миг, когда их называют.
    [21.7, 24.2, 46, part('who', { r: 26, grow: [6, 8, 6, 4] })], [22.1, 24.2, 60, part('car', { r: 8 })], [22.75, 24.2, 72, part('plate', { r: 9 })],
    [29.0, 31.45, 62, part('coming', { also: 'waits', r: 24, grow: [2, 6, 2, 4] })],
    [32.35, 35.0, 40, part('title', { ink: true, grow: [4, 2, 4, 2] })],
    [36.1, 36.69, 34, part('rate', { r: 18, plain: true })],
    ...[1, 2, 3, 4, 5].map((n) => [37.3 + n * 0.05, 38.75, 40, part(`star${n}`, { gold: true })]),
    [38.7, 39.14, 34, part('send', { r: 18, plain: true })],
  ];
  function rectOf(l, m) {
    const b = m[l.name] ?? (l.also && m[l.also]); if (!b) return null;
    const g = l.grow; return g ? [b[0] - g[0], b[1] - g[1], b[2] + g[0] + g[2], b[3] + g[1] + g[3]] : b;
  }

  // ——— Телефон целиком ———
  function phone(t) {
    const { m } = phoneAt(t); const q = [];
    const B = { w: SW + 22, h: SH + 22, r: 61 };
    // Корпус: много тонких слоёв друг за другом дают настоящую толщину.
    const N = 14; const D = 30;
    for (const [bx, by, bh] of [[-1, -190, 34], [-1, -128, 58], [-1, -58, 58], [1, -110, 92]]) {
      for (let i = 0; i < 4; i++) q.push({ m, x: bx * (B.w / 2 + 0.6), y: by, w: 5, h: bh, r: 2, z: -D / 2 - 4 + i * 2, mode: 'edge', color: [0.16, 0.16, 0.17, 1], color2: [0.75, 0.75, 0.78, 1] });
    }
    for (let i = 0; i <= N; i++) {
      const z = -D + (D * i) / N; const e = Math.min(i, N - i) / 2; const inset = e < 1 ? (1 - e) * 1.6 : 0;
      q.push({ m, x: 0, y: 0, w: B.w - inset * 2, h: B.h - inset * 2, r: B.r - inset, z, mode: 'edge', color: [0.13, 0.13, 0.14, 1], color2: [0.93, 0.93, 0.95, 1] });
    }
    q.push({ m, x: 0, y: 0, w: SW + 17, h: SH + 17, r: 58.5, z: 0.1, color: [0.012, 0.012, 0.014, 1] });
    const face = { m, x: 0, y: 0, w: SW, h: SH, r: 50, z: 0.2 };
    q.push({ ...face, tex: clips.slot.a });
    const old = melt(mid ?? t); if (old) q.push({ ...face, z: 0.22, tex: clips.slot.b, alpha: old.left });
    const home = go(t, 2.86, 3.08, 'soft'); // заставка чёрная, дальше экран светлый
    const status = (tex, alpha) => alpha > 0 && q.push({ m, x: 0, y: -SH / 2 + 24, w: SW, h: 48, z: 0.4, tex, alpha });
    status(NIGHT, 1 - home); status(last(CLOCK.filter((c) => t >= c.at)).tex, home);
    q.push({ m, x: 0, y: -SH / 2 + 26, w: 13, h: 13, r: 6.5, z: 0.45, color: [0.01, 0.01, 0.012, 1] });

    // Поднятые части: под каждой чистое место и тень, сама часть — тот же кадр съёмки.
    const lifted = LIFTS.map(([a, b, h, l]) => ({ l, z: t > a && t < b ? lift(t, a, b, h) : 0 })).filter((x) => x.z > 0.3).sort((x, y) => x.z - y.z);
    const spot = marks(t); const tex = clips.slot.a;
    for (const { l, z } of lifted) {
      const r = rectOf(l, spot); if (!r) continue;
      const box = { m, x: r[0] + r[2] / 2 - SW / 2, y: r[1] + r[3] / 2 - SH / 2, w: r[2], h: r[3], r: l.r ?? 0 };
      if (!l.plain) q.push({ ...box, w: box.w + 1, h: box.h + 1, z: 0.3, color: [1, 1, 1, 1], alpha: clamp(z / 5) });
    }
    for (const { l, z } of lifted) {
      const r = rectOf(l, spot); if (!r) continue;
      const box = { m, x: r[0] + r[2] / 2 - SW / 2, y: r[1] + r[3] / 2 - SH / 2, w: r[2], h: r[3], r: l.r ?? 0 };
      const uv = [r[0] / SW, r[1] / SH, (r[0] + r[2]) / SW, (r[1] + r[3]) / SH];
      if (!l.ink && !l.gold) {
        q.push({ ...box, y: box.y + z * 0.32, z: 0.6, mode: 'shadow', soft: 7 + z * 0.42, color: [0, 0, 0, 1], alpha: 0.2 * clamp(z / 26) });
        q.push({ ...box, y: box.y + 2, z: z - 2, mode: 'shadow', soft: 5, color: [0, 0, 0, 1], alpha: 0.07 * clamp(z / 20) });
      }
      q.push({ ...box, z, uv, tex, mode: l.ink ? 'ink' : l.gold ? 'gold' : 'image', paper: [1, 1, 1] });
    }
    // Кольца от галочки, когда приехали.
    for (const [d, w] of [[0, 1.5], [0.12, 1]]) { const x = clamp((t - 35.75 - d) / 0.95); if (x > 0 && x < 1) { const rr = 46 + 250 * EASE.out(x); q.push({ m, x: 0, y: 477 - SH / 2, w: rr * 2, h: rr * 2, r: rr, z: 0.6, mode: 'ring', line: w, color: [0.09, 0.72, 0.4, 0.4], alpha: (1 - x) ** 1.4 }); } }

    for (const l of wide ? [] : PILLS) {
      const a = life(t, l.on, l.off); if (a <= 0) continue;
      const h = 42, w = (l.tex.w / l.tex.h) * 33 + 26; const pop = spring(t, l.on, 2.4, 7);
      const mm = all(m, move(l.at[0] - SW / 2, l.at[1] - SH / 2, l.z ?? 100), rotZ(l.turn), size(0.72 + 0.28 * pop));
      const blur = (1 - a) * 22;
      q.push({ m: mm, x: 0, y: 7, w, h, r: 21, z: -8, mode: 'shadow', soft: 16, color: [0, 0, 0, 1], alpha: 0.26 * a, blur });
      q.push({ m: mm, x: 0, y: 0, w, h, r: 21, color: [1, 1, 1, 1], alpha: a, blur }, { m: mm, x: 0, y: 0.6, w: w - 26, h: 33, tex: l.tex, alpha: a, blur });
    }
    q.push(...fingers(t, m));
    return q;
  }

  // ——— Жёлтое такси с главного экрана Atlas: начало и конец ———
  const K = wide ? 0.62 : 1;
  const sprite = (tex, x, y, h, alpha, blur = 0, z = 0) => ({ x, y, w: (tex.w / tex.h) * h, h, z, tex, alpha, blur });
  // Въезжает, тормозит, чуть клюёт носом и срывается с места.
  const drive = (t, a, stop, leave) => {
    const inn = EASE.out(clamp((t - a) / (stop - a))), out = clamp((t - leave) / 0.62) ** 2.6;
    const x = lerp(-1500, 0, inn) + out * 1900; const nose = Math.exp(-((t - stop + 0.16) ** 2) / 0.012) * 1.5 - clamp((t - leave) / 0.25) * 1.6;
    return { x, turn: nose };
  };
  const car = (t, { x, turn }, y, w) => {
    const m = all(move(x * K, y * K), rotZ(turn), size(K));
    return [
      { m: move(x * K, y * K), x: 0, y: w * 0.255 * K, w: w * 1.15 * K, h: w * 0.3 * K, mode: 'light', color: [0.9, 0.7, 0.2, 0.2] },
      { m, x: 0, y: 0, w, h: w, tex: pictures.taxi },
      { m, x: w * 0.42, y: w * 0.105, w: w * 0.62, h: w * 0.4, z: 2, mode: 'light', color: [1, 0.95, 0.82, 0.3] },
    ];
  };
  const TAXI1 = (t) => drive(t, -0.75, 0.5, 1.0), TAXI2 = (t) => drive(t, 41.05, 41.95, 42.2);
  function opening(t) {
    const q = []; const a = life(t, -0.6, 1.75, 0.5, 0.35);
    if (a > 0) q.push(sprite(HEAD, 0, (wide ? -330 : -480) + (1 - go(t, -0.4, 0.5, 'out')) * 30, wide ? 150 : 214, a, (1 - a) * 26, 0));
    if (t < 1.7) q.push(...car(t, TAXI1(t), 60, 960));
    return q;
  }
  function titles(t) {
    const q = [];
    for (const { on, off, lines } of HEADS) {
      if (t < on || t > off) continue;
      lines.forEach((tex, i) => { const a = life(t, on + i * 0.08, off, 0.5, 0.28); const h = 172; if (a > 0) q.push(sprite(tex, -830 + ((tex.w / tex.h) * h) / 2, (i - (lines.length - 1) / 2) * 118 + (1 - go(t, on + i * 0.08, on + i * 0.08 + 0.55, 'out')) * 34, h, a, (1 - a) * 22)); });
    }
    return q;
  }
  /** Машина проезжает и открывает за собой слово ATLAS. */
  function ending(t) {
    const q = []; const w = 840 * K, h = (w * 207) / 1006, y = 40 * K; const at = TAXI2(t);
    const show = clamp((at.x * K - 120 * K + w / 2) / w); // граница идёт за машиной
    if (show > 0) q.push({ x: -w / 2 + (w * show) / 2, y, w: w * show, h, tex: pictures.word, uv: [0, 0, show, 1] });
    if (t < 43.2) q.push(...car(t, at, 0, 960));
    const l = go(t, 42.75, 43.35, 'out'); if (l > 0) q.push(sprite(LAST, 0, y + h / 2 + 92 * K + (1 - l) * 18, 84 * K, l, (1 - l) * 14));
    return q;
  }

  /** Весь кадр в миг `t`. */
  function scene(t, middle = t) {
    const q = []; mid = clamp(middle, START, 41.5);
    // Тихий свет за телефоном, чтобы чёрное не сливалось.
    const close = clamp((phoneAt(clamp(t, ...PHONE)).s / (wide ? 0.62 : 1) - 2) / 2);
    q.push({ x: 0, y: -80 * K, w: 1900 * (wide ? 1.3 : 1), h: 2300 * K, z: -500, mode: 'light', color: [0.34, 0.34, 0.37, 0.34], alpha: 1 - close * 0.4 });
    if (t < 1.8) q.push(...opening(t));
    if (wide) q.push(...titles(t));
    if (t > PHONE[0] && t < PHONE[1]) q.push(...phone(t));
    if (t > 41.0) q.push(...ending(t));
    const macro = t > 24.4 && t < 27.0;
    return { quads: q, back: [0.012, 0.012, 0.014], far: 2600 * (wide ? 0.75 : 1), zoom: W / (wide ? 1920 : 1080), focus: macro ? 6 : 34, aperture: t < 1.0 || t > 41.3 ? 2 : 24 * (wide ? 0.6 : 1), fade: Math.min(t < 0.2 ? go(t, -0.05, 0.2, 'soft') : 1, t > LENGTH - 0.5 ? 1 - go(t, LENGTH - 0.5, LENGTH - 0.05, 'soft') : 1) };
  }

  /** Сколько пикселей проходит всё за один кадр съёмки со смазом. */
  const speed = (t, shutter) => {
    const px = W / (wide ? 1920 : 1080); let d = 0; const a0 = t - shutter / 2, b0 = t + shutter / 2;
    if (t < 1.75) d = Math.abs(TAXI1(a0).x - TAXI1(b0).x) * K; if (t > 41.0) d = Math.abs(TAXI2(a0).x - TAXI2(b0).x) * K;
    if (t > PHONE[0] && t < PHONE[1]) { const a = pose(a0), b = pose(b0); for (const [x, y] of [[0, 0], [SW, 0], [0, SH], [SW, SH]]) d = Math.max(d, Math.hypot(a.px - b.px + (x - a.cx) * a.s - (x - b.cx) * b.s, a.py - b.py + (y - a.cy) * a.s - (y - b.cy) * b.s) * (wide ? 0.62 : 1)); }
    return d * px;
  };

  const files = (t) => { mid = null; const x = clamp(t, START, 41.5), s = shot(x), old = melt(x), o = old && shot(old.at); return [['a', s.take.name, s.frame.file], ...(o ? [['b', o.take.name, o.frame.file]] : [])]; };
  const cue = (n) => { for (const c of clips.takes) if (c.cues?.[n] !== undefined) return START + c.cues[n] / 1000; return null; };
  return { length: LENGTH, scene, files, speed, cues: { taps: TOUCH.map((f) => f.tap), typed: [0, 1, 2].map((i) => cue('key' + i)).filter((x) => x !== null), pills: (wide ? HEADS : PILLS).map((p) => p.on), lifts: [21.7, 22.1, 22.75], found: 20.4, arrived: 27.6, ride: [31.8, 35.2], done: 35.4, thanks: 39.3 } };
}
