// Монтаж: что, где и когда в кадре. Время в секундах, 100 ударов в минуту: удар — 0,6 с, все касания и смены стоят на ударах.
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
const INK = [0.094, 0.094, 0.094, 1], PAPER = [1, 1, 1], NIGHT = [0.055, 0.055, 0.059];

export function film({ clips, logo, icon, drawn, W, H, layout }) {
  const wide = layout === 'wide';
  const LENGTH = 66.6;

  // ——— Какой кадр съёмки показывает экран ———
  /** [время ролика, клип, время клипа]; внутри одного клипа время идёт ровно между точками. */
  const SIGN = clips.sign.cues, YEAR = clips.purchase.taps.find((x) => x.name === 'year').t;
  const PLAY = [
    ['sign', [[2, 0], [5.4, 3400], [5.52, 3520]]],
    ['sign', [[5.52, 3960], [7.2, 5517], [8.4, 6617], [9.6, SIGN.born], [13.57, SIGN.born + 3965]]],
    // Окно календаря гаснет, как на телефоне: в веб-сборке оно на миг появляется снова, этот кусок пропущен.
    ['sign', [[13.57, SIGN.born + 4270], [14.4, SIGN.born + 4800], [16.8, SIGN.born + 7200], [16.92, SIGN.born + 7320]]],
    ['home', [[16.92, 0], [19.8, 700], [20.7, 1180], [21.6, 2283], [23.4, 4100], [24.88, 4260], [24.92, 4300]]],
    ['paid', [[24.92, 100], [25.8, 980], [26.75, 1930]]],
    ['home', [[26.75, 6130], [28.2, 7580], [29.4, 10000], [29.5, 10090]]],
    ['home', [[29.5, 10108], [30.15, 10440], [30.6, 10900]]],
    ['purchase', [[30.6, 0], [31.2, 350], [32.4, 1550], [33.6, 2766], [34.2, 3390], [34.8, 3550], [35.88, 4630], [36, 4633], [36.8, 5433], [37.2, 5517], [38, 6320], [38.4, YEAR], [55.9, YEAR + 17500]]],
    ['bar', [[55.9, 0], [56.7, 200], [59.4, 2900], [60, 3400]]],
  ];
  /** Второй экран: тем же временем, поверх первого. */
  const FADE = 0.24;
  const at = (name, ms) => { const f = clips[name].frames; let a = 0, b = f.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (f[m].t <= ms + 0.01) a = m; else b = m - 1; } return f[a]; };
  const local = (keys, t) => { if (t <= keys[0][0]) return keys[0][1]; for (let i = 1; i < keys.length; i++) if (t < keys[i][0]) return lerp(keys[i - 1][1], keys[i][1], (t - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0])); return keys[keys.length - 1][1]; };
  const shotAt = (t) => { let i = PLAY.length - 1; while (i > 0 && PLAY[i][1][0][0] > t) i--; return { clip: PLAY[i][0], ms: local(PLAY[i][1], t), i }; };
  const SOFT = [1, 2, 3, 6]; // эти смены клипа — мягкие, как в приложении

  /** Что лежит в двух экранах: a — нижний, b — верхний. */
  let mid = null; // середина текущего кадра ролика
  function screens(sub) {
    const t = mid ?? sub;
    if (t >= 57) {
      const ms = local(PLAY.at(-1)[1], t);
      if (t < 59.9) return { a: ['bar', ms], b: ['barDark', ms] };
      return { a: ['dark', 40], b: ['ky', 40] };
    }
    const now = shotAt(t); const start = PLAY[now.i][1][0][0];
    if (SOFT.includes(now.i) && t < start + FADE) { const p = PLAY[now.i - 1]; return { a: [p[0], p[1][p[1].length - 1][1]], b: [now.clip, now.ms], mix: (t - start) / FADE }; }
    return { a: [now.clip, now.ms] };
  }
  const marks = (t, slot = 'a') => { const s = screens(t); return at(...(slot === 'b' ? s.b : s.a)).marks; };

  // ——— Телефон: куда смотрит камера ———
  // cx, cy — точка экрана телефона; px, py — где она в кадре; s — крупность; rx, ry, rz — наклон.
  const k = (cx, cy, px, py, s, rx, ry, rz) => ({ cx, cy, px, py, s, rx, ry, rz });
  const KEYS = [
    [1.9, k(195, 422, 0, 2300, 1.5, 34, -34, 10)],
    [2.75, k(195, 422, 0, 130, 1.72, 9, 25, -4), 'out'],
    [3.65, k(195, 422, 0, 100, 1.8, 6, 15, -2.5), 'lin'],
    [4.3, k(192, 424, 0, -40, 2.9, 4, -15, 2)],
    [4.55, k(192, 424, 0, -30, 2.95, 4, -16, 2), 'lin'],
    [5.2, k(195, 716, 0, 330, 2.5, 15, -8, 1.5)],
    [5.55, k(195, 716, 0, 325, 2.54, 14, -6, 1), 'lin'],
    [6.1, k(195, 300, 0, -40, 2.25, 9, 16, -2)],
    [6.75, k(195, 296, 0, -40, 2.35, 8, 13, -2), 'lin'],
    [7.2, k(262, 285, 40, -30, 2.95, 7, 19, -2.5)],
    [7.5, k(262, 285, 40, -30, 2.98, 7, 18, -2.5), 'lin'],
    [8.2, k(195, 305, 0, -30, 2.4, 9, -9, 1.5)],
    [9.3, k(195, 340, 0, 0, 2.3, 9, -14, 2.5), 'lin'],
    [10.25, k(195, 415, 0, 30, 2.2, 9, 15, -2)],
    [11.9, k(195, 418, 0, 25, 2.36, 7, 7, -1), 'lin'],
    [13.45, k(195, 424, 0, 25, 2.5, 6, -8, 1.5), 'lin'],
    [14.15, k(195, 470, 0, 60, 2.25, 10, -15, 2.5)],
    [14.4, k(195, 470, 0, 60, 2.27, 10, -14, 2.5), 'lin'],
    [15.15, k(195, 345, 0, -20, 2.25, 9, 18, -2.5)],
    [16.1, k(195, 350, 0, -20, 2.36, 7, 9, -1.5), 'lin'],
    [16.7, k(195, 560, 0, 170, 2.15, 13, -4, 0.5)],
    [17.55, k(195, 400, 0, 30, 1.98, 15, -26, 4)],
    [19.1, k(195, 380, 0, 10, 2.08, 11, -16, 2.5), 'lin'],
    [19.7, k(150, 200, 0, -120, 2.95, 9, -10, 1.5)],
    [20.15, k(160, 205, 0, -120, 2.95, 7, -4, 0.5), 'lin'],
    [20.8, k(195, 232, 0, -60, 2.55, 7, 10, -1)],
    [21.15, k(195, 235, 0, -55, 2.55, 7, 12, -1), 'lin'],
    [21.6, k(235, 690, 0, 370, 2.3, 13, 15, -2)],
    [22.35, k(195, 440, 0, 30, 1.95, 7, 21, -3)],
    [23.9, k(195, 430, 0, 20, 2.06, 4, -9, 1), 'lin'],
    [24.75, k(195, 400, 0, 0, 2.2, 1, -6, 0.5), 'soft'],
    [25.65, k(193.4, 214, 0, -200, 4.4, 0, 0, 0)],
    [26.5, k(193.4, 222, 0, -190, 4.25, 0, 0, 0), 'lin'],
    [27.35, k(195, 480, 0, 40, 2.02, 15, 23, -4)],
    [28.6, k(195, 500, 0, 40, 2.1, 11, 10, -1.5), 'lin'],
    [29.2, k(195, 640, 0, 250, 2.25, 13, -8, 1.5)],
    [29.45, k(195, 640, 0, 250, 2.26, 13, -9, 1.5), 'lin'],
    [29.95, k(195, 262, 0, -60, 2.6, 7, -13, 1.5)],
    [30.4, k(195, 266, 0, -55, 2.55, 7, -11, 1.5), 'lin'],
    [31.05, k(195, 640, 0, 230, 2.4, 13, 9, -1.5)],
    [31.25, k(195, 640, 0, 230, 2.41, 13, 8, -1.5), 'lin'],
    [32, k(195, 410, 0, 10, 2.0, 12, 24, -3.5)],
    [32.7, k(195, 420, 0, 10, 2.05, 10, 17, -2.5), 'lin'],
    [33.3, k(195, 560, 0, 40, 2.4, 9, -12, 1.5)],
    [33.6, k(195, 540, 0, 40, 2.36, 9, -11, 1.5), 'lin'],
    [34.7, k(175, 690, 0, 370, 2.4, 14, -9, 1.5)],
    [34.9, k(175, 690, 0, 370, 2.41, 14, -8, 1.5), 'lin'],
    [35.7, k(195, 330, 0, -60, 2.2, 9, 14, -2)],
    [36.7, k(195, 330, 0, -60, 2.28, 8, 9, -1), 'lin'],
    [37.65, k(195, 440, 0, 20, 2.0, 10, -20, 3)],
    [38.4, k(200, 470, 0, 30, 2.06, 9, -14, 2), 'lin'],
    [39.05, k(195, 350, 0, -40, 2.15, 8, 8, -1)],
    [39.4, k(195, 352, 0, -40, 2.17, 8, 9, -1), 'lin'],
    [40.05, k(230, 640, 0, 250, 2.35, 13, -9, 1.5)],
    [40.25, k(230, 640, 0, 250, 2.36, 13, -8, 1.5), 'lin'],
    [40.95, k(195, 270, 0, -50, 2.3, 8, 14, -2)],
    [41.4, k(195, 270, 0, -50, 2.33, 8, 12, -2), 'lin'],
    [42.25, k(195, 330, 0, -20, 2.02, 11, -20, 3)],
    [43.8, k(195, 330, 0, -30, 2.14, 8, -8, 1), 'lin'],
    [44.6, k(195, 520, 0, 0, 2.6, 9, 13, -2)],
    [47.1, k(195, 520, 0, 0, 2.7, 7, -5, 0.5), 'lin'],
    [47.75, k(195, 560, 0, 90, 2.35, 12, -12, 2)],
    [48.05, k(195, 555, 0, 80, 2.33, 12, -11, 2), 'lin'],
    [48.95, k(195, 420, 0, 10, 2.0, 13, 20, -3)],
    [50.0, k(195, 420, 0, 10, 2.08, 11, 12, -2), 'lin'],
    [50.4, k(180, 380, 0, -10, 2.2, 10, 6, -1), 'soft'],
    [51.2, k(195, 380, 0, 0, 2.05, 10, -16, 2.5)],
    [52.05, k(195, 385, 0, 0, 2.1, 8, -10, 1.5), 'lin'],
    [52.9, k(195, 330, 0, -40, 2.1, 9, 17, -2.5)],
    [55.3, k(195, 345, 0, -40, 2.3, 6, 1, 0), 'lin'],
    [55.8, k(195, 420, 0, 20, 2.2, 9, -4, 0.5), 'soft'],
    [56.85, k(120, 782, 0, 330, 4.0, 12, 14, -3)],
    [57.95, k(228, 782, 0, 330, 4.0, 10, -4, 0), 'soft'],
    [58.95, k(150, 780, 0, 330, 3.9, 10, -10, 1.5), 'soft'],
    [59.75, k(195, 422, 0, 20, 1.95, 9, -22, 3)],
    [60.9, k(195, 422, 0, 20, 2.02, 6, 12, -1.5), 'soft'],
    [61.75, k(195, 422, 0, 2400, 1.7, -30, 30, -8), 'in'],
  ];
  // Горизонтальный кадр: телефон справа, заголовок слева; на галочке телефон выходит в середину.
  const SIDE = track([[2.4, { x: 360 }], [24.55, { x: 360 }], [25.55, { x: 0 }], [26.55, { x: 0 }], [27.35, { x: 360 }], [39.4, { x: 360 }], [56.9, { x: 270 }], [58.95, { x: 270 }], [59.75, { x: 360 }]]);
  const pose = track(KEYS);
  const phoneAt = (t) => {
    const p = { ...pose(t) };
    p.ry += Math.sin(t * 1.1) * 0.9; p.rx += Math.sin(t * 0.83 + 1) * 0.6;
    if (wide) { p.s *= 0.62; p.px = p.px * 0.62 + SIDE(t).x; p.py *= 0.5; }
    return { ...p, m: all(move(p.px, p.py), rotZ(p.rz), rotX(p.rx), rotY(p.ry), size(p.s), move(-(p.cx - SW / 2), -(p.cy - SH / 2))) };
  };

  // ——— Рисунки, которых нет в приложении: корпус, строка состояния, плашки ———
  const bar = (dark, clock = '19:30') => drawn(SW * 4, 48 * 4, (c) => {
    c.scale(4, 4); c.fillStyle = c.strokeStyle = dark ? '#f4f4f5' : '#181818';
    c.font = '600 14.5px Title'; c.textBaseline = 'middle'; c.fillText(clock, 30, 27);
    for (let i = 0; i < 4; i++) { c.beginPath(); c.roundRect(302 + i * 4.6, 30.5 - i * 2.4 - 3, 3, 3 + i * 2.4, 0.9); c.fill(); }
    c.beginPath(); c.roundRect(329.5, 20.7, 24, 11.6, 3.6); c.lineWidth = 1; c.globalAlpha = 0.45; c.stroke(); c.globalAlpha = 1;
    c.beginPath(); c.roundRect(331.4, 22.6, 17, 7.8, 2); c.fill(); c.globalAlpha = 0.45; c.beginPath(); c.roundRect(355, 24.6, 1.6, 4, 0.8); c.fill();
  });
  const STATUS = { light: bar(false), dark: bar(true), lock: bar(true, ''), light10: bar(false, '10:00'), dark10: bar(true, '10:00') };
  const words = (text, px, color, spacing = -0.035) => {
    const probe = new OffscreenCanvas(8, 8).getContext('2d'); probe.font = `600 ${px}px Title`; probe.letterSpacing = `${px * spacing}px`;
    const w = Math.ceil(probe.measureText(text).width + px * 0.4); const h = Math.ceil(px * 1.5);
    return drawn(w, h, (c) => { c.font = `600 ${px}px Title`; c.letterSpacing = `${px * spacing}px`; c.fillStyle = color; c.textAlign = 'center'; c.textBaseline = 'alphabetic'; c.fillText(text, w / 2, px * 1.08); });
  };
  // Экран блокировки утром в день рождения. Нарисован здесь; слова уведомления — те, что шлёт сервер (backend/src/loyalty/guest-push.ts).
  const LOCK = drawn(SW * 3, SH * 3, (c) => {
    c.scale(3, 3);
    const sky = c.createLinearGradient(0, 0, 0, SH); [[0, '#2a2350'], [0.42, '#6a4a86'], [0.72, '#d98a8d'], [1, '#f2b58c']].forEach(([a, x]) => sky.addColorStop(a, x)); c.fillStyle = sky; c.fillRect(0, 0, SW, SH);
    for (const [y, h, x, from, to] of [[560, 70, 90, '#e79a92', '#c9708f'], [640, 60, 290, '#b7639a', '#7a4a94'], [720, 54, 120, '#6b4596', '#3f2f72'], [790, 40, 310, '#3c2d6c', '#1f1a42']]) {
      const g = c.createLinearGradient(0, y - h, 0, SH); g.addColorStop(0, from); g.addColorStop(1, to); c.fillStyle = g; c.beginPath(); c.moveTo(0, SH);
      for (let i = 0; i <= SW; i += 3) c.lineTo(i, y - h * Math.exp(-(((i - x) / 150) ** 2)) + h * 0.35 * Math.sin((i + x) / 95)); c.lineTo(SW, SH); c.fill();
    }
    c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'alphabetic';
    c.font = '500 18px Title'; c.globalAlpha = 0.92; c.fillText('Понедельник, 31 мая', SW / 2, 116); c.globalAlpha = 1;
    c.font = '600 88px Title'; c.letterSpacing = '-3px'; c.fillText('10:00', SW / 2 - 1.5, 200); c.letterSpacing = '0px';
    c.beginPath(); c.roundRect(SW / 2 - 67, SH - 13, 134, 5, 2.5); c.fill();
  });
  const NOTE = { x: 14, y: 262, w: 362, h: 118 };
  const NOTICE = drawn(NOTE.w * 4, NOTE.h * 4, (c) => {
    c.scale(4, 4); c.fillStyle = '#fbf8fa'; c.fillRect(0, 0, NOTE.w, NOTE.h);
    c.save(); c.beginPath(); c.roundRect(14, 14, 40, 40, 10); c.clip(); c.drawImage(icon.bitmap, 14, 14, 40, 40); c.restore();
    c.textBaseline = 'alphabetic'; c.fillStyle = '#181818'; c.font = '600 15.5px Title'; c.letterSpacing = '-0.2px'; c.fillText('Маанай Mood', 66, 29);
    c.fillStyle = '#8a8790'; c.font = '400 13px Title'; c.textAlign = 'right'; c.fillText('сейчас', NOTE.w - 16, 28.5); c.textAlign = 'left';
    c.fillStyle = '#26252a'; c.font = '400 15px Title'; let line = '', y = 50;
    for (const word of '🎂 Маанай Mood поздравляет вас с днём рождения! 🎁 Сегодня для вас скидка 15%. Приходите, ждём вас.'.split(' ')) { const next = line ? line + ' ' + word : word; if (c.measureText(next).width > NOTE.w - 66 - 14) { c.fillText(line, 66, y); y += 20; line = word; } else line = next; }
    c.fillText(line, 66, y);
  });
  const SLEEP = 52.2, WAKE = 52.86, DING = 52.95, OPEN = 55.9;
  /** Плашки, как стикеры на стекле: текст, где, когда. `at` — точка экрана телефона, `z` — насколько над ним. */
  const PILLS = [
    { text: 'Вход', on: 4.85, off: 5.62, at: [312, 662], turn: 6 },
    { text: 'Имя и фамилия', on: 6, off: 7, at: [256, 142], turn: 5 },
    { text: 'День рождения', on: 10.15, off: 11.6, at: [274, 184], turn: 5 },
    { text: 'Сообщим о кешбэке', on: 15.0, off: 16.35, at: [262, 214], turn: 5 },
    { text: 'Весь кешбэк', on: 17.95, off: 19.3, at: [362, 262], turn: 6 },
    { text: 'Маанай Mood', on: 20.4, off: 21.3, at: [206, 96], turn: -4 },
    { text: 'Покажите на кассе', on: 22.55, off: 24.3, at: [280, 184], turn: 5 },
    { text: 'Виден весь заказ', on: 27.3, off: 28.95, at: [256, 868], turn: -5 },
    { text: 'Кешбэк вырос', on: 29.95, off: 30.7, at: [246, 98], turn: -4 },
    { text: 'Подробности покупки', on: 32.05, off: 33.2, at: [244, 772], turn: -5 },
    { text: 'Любой период', on: 36.15, off: 37.15, at: [262, 640], turn: 5 },
    { text: 'Страница кафе', on: 42.3, off: 43.95, at: [276, 252], turn: 5 },
    { text: 'Скидки и подарки', on: 44.75, off: 46.9, at: [262, 420], turn: 5 },
    { text: 'Меню и цены', on: 48.95, off: 50.15, at: [282, 150], turn: -4 },
    { text: 'Скидка в день рождения', on: 53.75, off: 55.45, at: [214, 432], turn: -4 },
    { text: 'Тёмная тема', on: 58, off: 59.1, at: [186, 878], turn: -4, z: 30 },
    { text: 'Кыргызча', on: 60.05, off: 61.1, at: [346, 326], turn: 6 },
  ].map((p) => ({ ...p, tex: words(p.text, 88, '#181818') }));
  /** В горизонтальном кадре вместо плашек — крупные заголовки слева от телефона. */
  const HEADS = !wide ? [] : [
    [3, 5.7, 'Вход'], [6, 9.5, 'Имя', 'и фамилия'], [10.0, 14.1, 'День', 'рождения'], [14.95, 16.9, 'Сообщим', 'о кешбэке'], [17.4, 19.5, 'Весь', 'кешбэк'], [20.1, 21.65, 'Маанай', 'Mood'], [22.15, 24.8, 'Покажите', 'на кассе'],
    [27.3, 29.45, 'Виден', 'весь заказ'], [29.9, 31, 'Кешбэк', 'вырос'], [31.8, 33.8, 'Подробности', 'покупки'], [35.4, 39.5, 'Любой', 'период'], [42.0, 44.1, 'Страница', 'кафе'], [44.5, 47.4, 'Скидки', 'и подарки'], [48.6, 51.95, 'Меню', 'и цены'], [53.2, 55.7, 'Скидка', 'в день', 'рождения'], [57.9, 59.2, 'Тёмная', 'тема'], [59.85, 61.25, 'Кыргызча'],
  ].map(([on, off, ...lines]) => ({ on, off, lines: lines.map((x) => words(x, 176, '#ffffff', -0.045)) }));
  const HEAD = words('Карта гостя', 176, '#ffffff', -0.045);
  const NAME1 = words('Маанай Mood', 120, '#ffffff'), NAME2 = words('ordo +', 120, '#ffffff');
  const LAST = words('Карта гостя с кешбэком', 88, '#a6a6ac', -0.02);
  const MARK = drawn(960, 960, (c) => {
    // Тот же знак, что в приложении (src/components/icons.tsx).
    c.scale(40, 40); c.strokeStyle = '#fff'; c.lineWidth = 3.6; c.beginPath(); c.arc(9.3, 14.6, 5.4, 0, 7); c.stroke();
    c.lineWidth = 2.4; c.lineCap = 'round'; c.beginPath(); c.moveTo(19.6, 2.2); c.lineTo(19.6, 7.8); c.moveTo(16.8, 5); c.lineTo(22.4, 5); c.stroke();
  });

  // ——— Палец ———
  const TOUCH = [
    { on: 4.75, path: [[4.75, 330, 930], [5.3, 214, 727]], tap: 5.4, off: 5.62, z: 22 },
    { on: 5.75, path: [[5.75, 250, 420], [6.04, 170, 274]], tap: 6.1, off: 6.35, z: 44 },
    { on: 6.75, path: [[6.75, 250, 380], [7.12, 349, 273]], tap: 7.2, off: 7.45, z: 44 },
    { on: 8, path: [[8, 300, 440], [8.33, 178, 339]], tap: 8.4, off: 8.62, z: 44 },
    { on: 9.2, path: [[9.2, 300, 560], [9.53, 176, 404]], tap: 9.6, off: 9.82, z: 44 },
    { on: 10.35, path: [[10.35, 340, 560], [10.73, 307, 403]], tap: 10.8, off: 11.05, z: 50 },
    { on: 11.25, path: [[11.25, 260, 500], [11.63, 195, 389]], tap: 11.7, off: 11.95, z: 50 },
    { on: 12.15, path: [[12.15, 260, 420], [12.53, 323, 487]], tap: 12.6, off: 12.85, z: 50 },
    { on: 13.05, path: [[13.05, 300, 500], [13.43, 205, 584]], tap: 13.5, off: 13.72, z: 14, light: true },
    { on: 13.98, path: [[13.98, 290, 660], [14.33, 214, 544]], tap: 14.4, off: 14.6, z: 34, light: true },
    { on: 16.3, path: [[16.3, 320, 860], [16.73, 214, 729]], tap: 16.8, off: 17, z: 30, light: true },
    { on: 19.2, path: [[19.2, 260, 380], [19.72, 119, 148]], tap: 19.8, off: 20.15, z: 46 },
    { on: 21.1, path: [[21.1, 230, 560], [21.52, 345, 789]], tap: 21.6, off: 21.85, z: 30 },
    { on: 28.9, path: [[28.9, 330, 900], [29.32, 214, 787]], tap: 29.4, off: 29.6, z: 34, light: true },
    { on: 30.7, path: [[30.7, 330, 800], [31.12, 232, 655]], tap: 31.2, off: 31.45, z: 46 },
    { on: 33.2, path: [[33.2, 160, 300], [33.52, 37, 79]], tap: 33.6, off: 33.8, z: 24 },
    { on: 34.25, path: [[34.25, 250, 640], [34.72, 160, 789]], tap: 34.8, off: 35.05, z: 30 },
    { on: 35.55, path: [[35.55, 220, 400], [35.94, 161, 250]], tap: 36, off: 36.3, z: 24 },
    { on: 36.8, path: [[36.8, 240, 330], [37.14, 218, 250]], tap: 37.2, off: 37.45, z: 24 },
    { on: 37.9, path: [[37.9, 250, 700], [38.32, 202, 578]], tap: 38.4, off: 38.6, z: 90 },
    { on: 39.75, path: [[39.75, 330, 900], [40.13, 262, 789]], tap: 40.2, off: 40.45, z: 24 },
    { on: 40.95, path: [[40.95, 270, 420], [41.33, 152, 162]], tap: 41.4, off: 41.6, z: 36 },
    { on: 44.65, path: [[44.65, 340, 700], [44.95, 306, 540]], tap: 45.0, off: 46.0, z: 60, drag: [45.0, 45.8, -227] },
    { on: 47.55, path: [[47.55, 260, 800], [47.93, 169, 645]], tap: 48.0, off: 48.25, z: 24 },
    { on: 49.95, path: [[49.95, 250, 560], [50.33, 112, 330]], tap: 50.4, off: 50.62, z: 26 },
    { on: 55.35, path: [[55.35, 300, 560], [55.73, 214, 326]], tap: 55.8, off: 56.05, z: 92 },
  ].sort((a, b) => a.on - b.on);
  const DRAG = clips.bar.cues.path;
  const finger = (x, y, z, press, alpha, dark, m) => {
    const r = 15 - press * 3; const c = dark ? 1 : 0.1;
    return [
      { m, x, y, w: r * 2, h: r * 2, r, z, color: dark ? [1, 1, 1, 0.2 + press * 0.14] : [0.1, 0.1, 0.1, 0.16 + press * 0.12], alpha },
      { m, x, y, w: r * 2, h: r * 2, r, z, mode: 'ring', line: 1.7, color: [c, c, c, 0.55], alpha },
    ];
  };
  function fingers(t, m) {
    const out = [];
    for (const f of TOUCH) {
      if (t < f.on || t > f.off) continue;
      const [[t0, x0, y0], [t1, x1, y1]] = f.path; const g = go(t, t0, t1, 'soft');
      const held = f.drag ? f.drag[1] - f.drag[0] : 0.1; const q = f.drag ? clamp((t - f.drag[0]) / held) : 0; const led = f.drag ? f.drag[2] * q ** 3 * (q * (q * 6 - 15) + 10) : 0;
      const press = Math.min(go(t, f.tap - 0.07, f.tap + 0.02, 'soft'), 1 - go(t, f.tap + held, f.tap + held + 0.14, 'soft'));
      const a = Math.min(go(t, f.on, f.on + 0.15, 'soft'), 1 - go(t, f.off - 0.14, f.off, 'soft'));
      const x = lerp(x0, x1, g) + led + Math.sin(g * Math.PI) * 16 - SW / 2, y = lerp(y0, y1, g) - SH / 2;
      out.push(...finger(x, y, f.z, press, a, !!f.light, m));
      const w = f.drag ? 0 : clamp((t - f.tap) / 0.42);
      if (w > 0 && w < 1) out.push({ m, x: x1 - SW / 2, y: y1 - SH / 2, w: 24 + 62 * EASE.out(w), h: 24 + 62 * EASE.out(w), r: 99, z: f.z, mode: 'ring', line: 1.6, color: f.light ? [1, 1, 1, 0.6] : [0.1, 0.1, 0.1, 0.4], alpha: (1 - w) ** 1.5 });
    }
    if (t > 56.45 && t < 59.4) {
      const ms = local(PLAY.at(-1)[1], t); let x = 65;
      if (ms >= DRAG[0][0]) { let i = DRAG.findIndex((p) => p[0] > ms); if (i < 0) i = DRAG.length - 1; const a = DRAG[Math.max(i - 1, 0)], b = DRAG[i]; x = lerp(a[1], b[1], clamp((ms - a[0]) / Math.max(b[0] - a[0], 1))); }
      const up = local(PLAY.at(-1)[1], t) > clips.bar.cues.up;
      const a = Math.min(go(t, 56.5, 56.68, 'soft'), 1 - go(t, 59.1, 59.35, 'soft'));
      out.push(...finger(x - SW / 2, lerp(850, 795, go(t, 56.45, 56.7, 'out')) - SH / 2, 34, up ? 0 : go(t, 56.62, 56.72, 'soft'), a * 0.9, t > 57.8, m));
    }
    return out;
  }

  // ——— Части экрана, которые поднимаются над телефоном ———
  // [когда поднялась, когда легла, высота, прямоугольник, скругление, вид]
  const sheet = (name, more = {}) => ({ name, ...more });
  const LIFTS = [
    [3, 5.2, 74, sheet('svg', { grow: [0, 0, 0, -6], ink: true })],
    [4.75, 5.55, 20, sheet('google', { r: 27, plain: true })],
    [6.05, 9.5, 40, sheet('first', { r: 27 })],
    [6.2, 9.5, 40, sheet('last', { r: 27 })], [6.35, 9.95, 40, sheet('born', { r: 27 })],
    [9.95, 13.56, 44, sheet('dialog', { r: 28, plain: true })],
    [15.0, 16.8, 66, sheet('bell', { r: 22, plain: true })],
    [16.2, 16.86, 26, sheet('allow', { r: 27, over: true })],
    [13.75, 14.46, 30, sheet('next', { r: 27, over: true })],
    // Главная: сначала логотипы по одному, потом сумма, карта, панель.
    [17.25, 19.55, 42, sheet('all', { circle: true })], [17.32, 19.5, 66, sheet('maanai', { circle: true, hero: true })], [17.4, 19.5, 42, sheet('r2', { circle: true })],
    [17.48, 19.5, 42, sheet('r3', { circle: true })], [17.56, 19.5, 42, sheet('r4', { circle: true })],
    [17.5, 19.45, 46, sheet('sum', { grow: [0, 26, 0, 2], ink: true })],
    [17.62, 19.45, 40, sheet('card', { r: 22 })], [17.8, 19.45, 78, sheet('code', { r: 16, onCard: true })],
    [17.75, 19.45, 12, sheet('tabs', { r: 31, plain: true })], [17.85, 19.45, 14, sheet('qr', { r: 31, plain: true })],
    [20.48, 21.45, 60, sheet('maanai', { circle: true, hero: true })],
    [20.65, 21.5, 40, sheet('sum', { grow: [0, 26, 0, 2], ink: true })],
    [21.2, 21.62, 26, sheet('qr', { r: 31, plain: true })],
    // Карта гостя.
    [22.25, 24.7, 56, sheet('sheetCode', { ink: true, grow: [-34, -34, -34, -34] })], [22.4, 24.7, 92, sheet('number', { ink: true })],
    [22.5, 24.7, 44, sheet('balance', { r: 22 })],
    // Чек выходит из телефона на бумаге.
    [26.9, 29.3, 58, sheet('paper')],
    [27.2, 29.25, 70, sheet('plus', { ink: true })],
    // Сумма выросла, касание строки, покупка целиком.
    [29.7, 30.75, 44, sheet('sum', { grow: [0, 26, 0, 2], ink: true })], [29.65, 30.8, 58, sheet('maanai', { circle: true, hero: true })],
    [30.82, 31.32, 40, sheet('row', { grow: [12, 0, 12, 0], r: 18 })],
    [31.95, 33.55, 46, sheet('bought', { r: 22 })], [32.15, 33.55, 74, sheet('paid', { r: 22 })],
    // История.
    [37.55, 38.42, 78, sheet('menu', { r: 24 })],
    [38.95, 39.75, 50, sheet('history', { ink: true })],
    // Страница кафе: акции, блюда, название и цена.
    [41.0, 41.46, 30, sheet('first', { r: 20, plain: true })],
    [42.3, 44.25, 11, sheet('name', { ink: true })], [42.4, 44.25, 9, sheet('fact', { ink: true })], [42.45, 44.25, 9, sheet('about', { ink: true })],
    [44.45, 47.5, 50, sheet('sale', { r: 22, crop: true })], [44.55, 47.5, 50, sheet('gift', { r: 22, crop: true })],
    [49.0, 50.44, 20, sheet('steak', { r: 20, grow: [5, 5, 5, 5] })], [49.08, 50.35, 26, sheet('chicken', { r: 20, grow: [5, 5, 5, 5] })], [49.16, 50.35, 26, sheet('plov', { r: 20, grow: [5, 5, 5, 5] })], [49.24, 50.35, 32, sheet('manty', { r: 20, grow: [5, 5, 5, 5] })],
    [51.05, 52.15, 16, sheet('dish', { ink: true })],
    // Тёмная тема и кыргызский.
    [59.6, 61.4, 42, sheet('all', { circle: true })], [59.65, 61.4, 62, sheet('maanai', { circle: true, hero: true })], [59.7, 61.4, 42, sheet('r2', { circle: true })],
    [59.75, 61.4, 42, sheet('r3', { circle: true })], [59.8, 61.4, 42, sheet('r4', { circle: true })],
    [59.75, 61.4, 44, sheet('sum', { grow: [0, 26, 0, 2], ink: true })], [59.8, 61.4, 46, sheet('card', { r: 22 })], [59.85, 61.4, 54, sheet('code', { r: 16, onCard: true })],
    [59.85, 61.4, 12, sheet('tabs', { r: 31, plain: true })], [59.9, 61.4, 14, sheet('qr', { r: 31, plain: true })],
  ];
  const RING = 62;
  function rectOf(l, m) {
    if (l.name === 'history') return m.period && [20, 268, 350, 74];
    if (l.name === 'dish') return m.told && [m.title[0], m.title[1] - 2, 330, m.told[1] - m.title[1] - 4];
    if (l.name === 'plov') return m.manty && m.manty[1] < 700 ? [9, m.manty[1] - 5, m.manty[2] + 10, m.manty[3] + 10] : null;
    if (l.name === 'first' && m.first?.[2] < 300) return [18, m.first[1] - 4, 354, 72]; // строка списка ресторанов
    if (l.crop && m[l.name]) { const [x, y, w, h] = m[l.name]; const a = Math.max(x, 0), b = Math.min(x + w, SW); return b - a < 60 ? null : [a, y, b - a, h]; }
    if (l.name === 'paper') { if (!m.bill) return null; const bottom = m.bill[1] - 18 + 289; return bottom < 441 ? null : [28, 437, 334, bottom - 437 + 7]; }
    const b = m[l.name]; if (!b) return null;
    if (l.circle) return [b[0] + (b[2] - RING) / 2, b[1], RING, RING];
    const g = l.grow; return g ? [b[0] - g[0], b[1] - g[1], b[2] + g[0] + g[2], b[3] + g[1] + g[3]] : b;
  }

  // ——— Телефон целиком ———
  function phone(t) {
    const s = screens(t); const p = phoneAt(t); const { m } = p; const q = [];
    const night = t >= 57 ? go(t, 57, 58.35, 'soft') : 0;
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
    if (s.mix !== undefined) q.push({ ...face, tex: clips.slot.b, alpha: s.mix });
    let dark = 0; let wipe;
    if (mid >= 57 && mid < 59.9) {
      // Тёмная тема расходится от капли.
      wipe = [150 - SW / 2, 789 - SH / 2, 1000 * go(t, 57.55, 58.75, 'soft') ** 1.6]; dark = night; q.push({ ...face, tex: clips.slot.b, wipe });
    } else if (mid >= 59.9) {
      wipe = [-60, 0, 1100 * go(t, 60, 60.75, 'soft')]; dark = 1; q.push({ ...face, tex: clips.slot.b, wipe });
    }
    const status = (kind, more) => q.push({ m, x: 0, y: -SH / 2 + 24, w: SW, h: 48, z: 0.4, tex: STATUS[kind], ...more });
    if (t < 57) {
      // На обложке кафе приложение делает строку состояния белой.
      const cover = go(t, 41.72, 41.9, 'soft') * (1 - go(t, 48.2, 48.4, 'soft'));
      status(t < OPEN ? 'light' : 'light10', { alpha: 1 - cover }); status('dark', { alpha: cover });
      const off = go(t, SLEEP, SLEEP + 0.2, 'soft') * (1 - go(t, OPEN, OPEN + 0.3, 'soft')), lit = go(t, WAKE, WAKE + 0.22, 'soft');
      if (off > 0) {
        q.push({ ...face, z: 0.41, color: [0.012, 0.012, 0.014, 1], alpha: off }, { ...face, z: 0.42, tex: LOCK, alpha: off * lit }); status('lock', { alpha: off * lit, z: 0.43 });
        const come = go(t, DING, DING + 0.4, 'out') * (1 - go(t, OPEN - 0.02, OPEN + 0.2, 'soft'));
        if (come > 0) {
          const pop = Math.min(spring(t, DING, 1.9, 5), 1.12), press = go(t, 55.75, 55.82, 'soft') * (1 - go(t, 55.9, 56, 'soft')), z = 66 * pop + 20 * go(t, OPEN - 0.05, OPEN + 0.2, 'soft') - press * 14, k = 0.86 + 0.14 * pop - press * 0.02;
          const box = { m, x: NOTE.x + NOTE.w / 2 - SW / 2, y: NOTE.y + NOTE.h / 2 - SH / 2 - (1 - pop) * 46, w: NOTE.w * k, h: NOTE.h * k, r: 24 * k };
          q.push({ ...box, y: box.y + z * 0.32, z: 0.6, mode: 'shadow', soft: 7 + z * 0.42, color: [0, 0, 0, 1], alpha: 0.42 * come }, { ...box, z, tex: NOTICE, alpha: come, blur: (1 - come) * 10 });
        }
      }
    } else if (t < 59.9) { status('light10', { alpha: 1 - go(t, 58.2, 58.7, 'soft') }); status('dark10', { alpha: go(t, 58.2, 58.7, 'soft') }); } else status('dark10');
    q.push({ m, x: 0, y: -SH / 2 + 26, w: 13, h: 13, r: 6.5, z: 0.45, color: [0.01, 0.01, 0.012, 1] });

    // Верх кнопки, которую приложение прячет за «Готово», закрыт; сама «Готово» — поверх, тем же кадром.
    if (t > 28.15 && t < 29.5) q.push({ m, x: 0, y: 748 - SH / 2, w: 200, h: 28, z: 0.25, color: [1, 1, 1, 1] }, { ...face, x: 0, y: 787 - SH / 2, w: 334, h: 54, r: 27, z: 0.28, tex: clips.slot.a, uv: [28 / SW, 760 / SH, 362 / SW, 814 / SH] });

    // Поднятые части: под каждой чистое место и тень, сама часть — тот же кадр съёмки.
    const paper = t >= 59 ? NIGHT : PAPER;
    const useB = s.mix !== undefined || (mid >= 58.8 && mid < 59.9);
    const lifted = LIFTS.map(([a, b, h, l], order) => ({ l, order, z: t > a && t < b ? lift(t, a, b, h) : 0 })).filter((x) => x.z > 0.3).sort((x, y) => x.z - y.z);
    const spot = marks(t, useB ? 'b' : 'a'); const tex = useB ? clips.slot.b : clips.slot.a;
    for (const { l, z } of lifted) {
      const r = rectOf(l, spot); if (!r) continue;
      const box = { m, x: r[0] + r[2] / 2 - SW / 2, y: r[1] + r[3] / 2 - SH / 2, w: r[2], h: r[3], r: l.circle ? RING / 2 : l.r ?? 0 };
      if (!l.over && !l.plain && !l.onCard) q.push({ ...box, w: box.w + (l.name === 'paper' ? 44 : 1), h: box.h + (l.name === 'paper' ? 8 : 1), z: 0.3, color: [...paper, 1], alpha: clamp(z / 5) });
    }
    for (const { l, z } of lifted) {
      const r = rectOf(l, spot); if (!r) continue;
      const box = { m, x: r[0] + r[2] / 2 - SW / 2, y: r[1] + r[3] / 2 - SH / 2, w: r[2], h: r[3], r: l.circle ? RING / 2 : l.r ?? 0 };
      const uv = [r[0] / SW, r[1] / SH, (r[0] + r[2]) / SW, (r[1] + r[3]) / SH];
      const deep = t >= 59 ? 0.55 : 0.2;
      // Код лежит на карте, а карта сама поднята: чистое место под ним — на ней.
      if (l.onCard) q.push({ ...box, w: box.w + 1, h: box.h + 1, z: (lifted.find((x) => x.l.name === 'card')?.z ?? 0.3) + 0.1, color: t >= 59 ? [0.106, 0.106, 0.114, 1] : [0.961, 0.961, 0.961, 1], alpha: clamp(z / 5) });
      if (!l.ink) {
        q.push({ ...box, y: box.y + z * 0.32, h: box.h - (l.name === 'paper' ? 7 : 0), z: 0.6, mode: 'shadow', soft: 7 + z * 0.42, color: [0, 0, 0, 1], alpha: deep * clamp(z / 26) });
        q.push({ ...box, y: box.y + 2, z: z - 2, mode: 'shadow', soft: 5, color: [0, 0, 0, 1], alpha: 0.07 * clamp(z / 20) });
      }
      const swap = mid >= 59.9 ? go(t, 60.26, 60.56, 'soft') : 0; const other = swap > 0 && !l.hero && !l.ink && (rectOf(l, marks(t, 'b')) || r);
      if (l.hero) {
        // Логотип крупно: тот же, что в приложении, но из большого исходника. Кольцо выбора — часть экрана.
        q.push({ ...box, z, tex, uv }); q.push({ ...box, w: 52, h: 52, r: 26, z: z + 0.2, tex: logo });
      } else q.push({ ...box, z, uv, tex, mode: l.ink ? 'ink' : 'image', paper });
      if (other) q.push({ ...box, x: other[0] + other[2] / 2 - SW / 2, w: other[2], z: z + 0.1, tex: clips.slot.b, uv: [other[0] / SW, other[1] / SH, (other[0] + other[2]) / SW, (other[1] + other[3]) / SH], alpha: swap });
    }
    // Кассир считывает код: по нему проходит тонкая линия.
    const scan = go(t, 23.4, 24.55, 'soft');
    if (scan > 0 && scan < 1 && spot.sheetCode) { const c = spot.sheetCode; const y = c[1] + 48 + (c[3] - 96) * scan - SH / 2; const a = Math.min(scan * 8, (1 - scan) * 8, 1); q.push({ m, x: 0, y, w: 300, h: 2.4, r: 1.2, z: 62, color: [0.8, 0.08, 0.06, 1], alpha: a * 0.9 }, { m, x: 0, y, w: 300, h: 16, r: 8, z: 61, mode: 'shadow', soft: 12, color: [0.85, 0.1, 0.08, 1], alpha: a * 0.14 }); }
    // Кольца от галочки, в тот же миг, что и звук.
    for (const [d, w] of [[0, 1.5], [0.12, 1]]) { const x = clamp((t - 25.8 - d) / 0.95); if (x > 0 && x < 1) { const rr = 60 + 330 * EASE.out(x); q.push({ m, x: 193.4 - SW / 2, y: 208 - SH / 2, w: rr * 2, h: rr * 2, r: rr, z: 0.6, mode: 'ring', line: w, color: [0.2, 0.2, 0.2, 0.34], alpha: (1 - x) ** 1.4 }); } }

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

  // ——— Монета с логотипом «Маанай Mood»: начало и конец ———
  const coin = (m, r, alpha = 1, blur = 0) => {
    const q = []; const D = r * 0.11;
    for (let i = 0; i <= 12; i++) q.push({ m, x: 0, y: 0, w: r * 2, h: r * 2, r, z: -D + (D * i) / 12, mode: 'edge', color: [0.1, 0.05, 0.035, 1], color2: [0.62, 0.45, 0.38, 1], alpha, blur });
    q.push({ m, x: 0, y: 0, w: r * 1.985, h: r * 1.985, r: r * 0.9925, z: 0.3, tex: logo, alpha, blur });
    return q;
  };
  const K = wide ? 0.62 : 1;
  const sprite = (tex, x, y, h, alpha, blur = 0, z = 0) => ({ x, y, w: (tex.w / tex.h) * h, h, z, tex, alpha, blur });

  function opening(t) {
    const q = [];
    const out = clamp((t - 1.82) / 0.62) ** 3;
    const inn = EASE.out(clamp((t + 0.35) / 1.1));
    const beat = (a) => { const x = t - a; return x > 0 && x < 0.5 ? Math.sin((x / 0.5) * Math.PI) * (1 - x) * 0.035 : 0; };
    const s = (0.82 + 0.18 * inn) * (1 + beat(0.6) + beat(1.2)) * (1 - out * 0.25) * K;
    const m = all(move(0, 90 * K - out * 2100), rotX(8 + 62 * out + Math.sin(t * 1.3) * 2), rotY(lerp(-46, 10, inn) + (t - 0.8) * -7), size(s));
    const a = t < 2.45 ? 1 : 0;
    for (const [start, last] of [[0.6, 1.3], [1.2, 1.3]]) { const x = clamp((t - start) / last); if (x > 0 && x < 1) { const r = 330 + 330 * EASE.out(x); q.push({ m: move(0, 90 * K), x: 0, y: 0, w: r * 2 * K, h: r * 2 * K, r: r * K, mode: 'ring', line: 2.4, color: [1, 1, 1, 0.38], alpha: (1 - x) ** 1.6 * (1 - out) }); } }
    if (a > 0) q.push(...coin(m, 330, a));
    return q;
  }
  function titles(t) {
    const q = [];
    for (const { on, off, lines } of HEADS) {
      if (t < on || t > off) continue;
      lines.forEach((tex, i) => { const a = life(t, on + i * 0.08, off, 0.5, 0.28); const h = 188; if (a > 0) q.push(sprite(tex, -800 + ((tex.w / tex.h) * h) / 2, (i - (lines.length - 1) / 2) * 126 + (1 - go(t, on + i * 0.08, on + i * 0.08 + 0.55, 'out')) * 34, h, a, (1 - a) * 22)); });
    }
    return q;
  }
  function headline(t) {
    const a = life(t, -0.6, 2.75, 0.5, 0.35); if (a <= 0) return [];
    return [sprite(HEAD, 0, (wide ? -430 : -640) + (1 - go(t, -0.4, 0.5, 'out')) * 30, wide ? 150 : 214, a, (1 - a) * 26, 0)];
  }
  function ending(t) {
    const q = [];
    const dx = (wide ? 340 : 256), y = wide ? -90 : -130, r = wide ? 175 : 208;
    const turn = (1 - EASE.out(clamp((t - 61.2) / 1.6))) * 230 + Math.sin(t * 1.1) * 7;
    const c = go(t, 61.2, 62.3, 'out');
    if (t > 61.2) {
      const facing = Math.cos((turn * Math.PI) / 180) > 0;
      const m = all(move(-dx * go(t, 62.2, 63), lerp(y + 60, y, c)), rotX(4), rotY(facing ? turn : turn - 180), size(lerp(0.4, 1, c)));
      q.push(...coin(m, r, go(t, 61.2, 61.45, 'soft'), (1 - c) * 12));
    }
    const b = go(t, 62.4, 63.1, 'out');
    if (b > 0) {
      const w = r * 2.15;
      q.push({ x: lerp(dx * 0.4, dx, b) + w * 0.035, y: y - w * 0.025, w, h: w, tex: MARK, alpha: b, blur: (1 - b) * 26 });
      q.push({ x: 0, y, w: 2, h: r * 1.7 * go(t, 62.8, 63.4, 'out'), color: [1, 1, 1, 0.24], alpha: go(t, 62.8, 63.4, 'out') });
    }
    const n = go(t, 63, 63.6, 'out'), l = go(t, 63.6, 64.3, 'out'); const ny = y + r + (wide ? 92 : 104);
    if (n > 0) q.push(sprite(NAME1, -dx, ny + (1 - n) * 22, wide ? 84 : 94, n, (1 - n) * 14), sprite(NAME2, dx, ny + (1 - n) * 22, wide ? 84 : 94, n, (1 - n) * 14));
    if (l > 0) q.push(sprite(LAST, 0, ny + (wide ? 150 : 190), wide ? 70 : 78, l, (1 - l) * 14));
    return q;
  }

  /** Весь кадр в миг `t`. */
  function scene(t, middle = t) {
    const q = []; mid = clamp(middle, 2.0, 61.8);
    // Тихий свет за телефоном, чтобы чёрное не сливалось.
    const close = clamp((phoneAt(clamp(t, 1.9, 61.7)).s / (wide ? 0.62 : 1) - 2) / 2);
    q.push({ x: 0, y: -80 * K, w: 1900 * (wide ? 1.3 : 1), h: 2300 * K, z: -500, mode: 'light', color: [0.34, 0.34, 0.37, 0.34], alpha: 1 - close * 0.4 });
    const front = t < 2.45 ? opening(t) : [];
    if (t > 61.15 && t < 61.8) q.push(...ending(t));
    if (t > 1.9 && t < 61.8) { if (t < 3.1) q.push(...headline(t)); if (wide) q.push(...titles(t)); q.push(...phone(t)); }
    else if (t <= 1.9) q.push(...headline(t));
    q.push(...front);
    if (t >= 61.8) q.push(...ending(t));
    const macro = t > 56.6 && t < 59.4;
    return { quads: q, back: [0.02, 0.02, 0.023], far: 2600 * (wide ? 0.75 : 1), zoom: W / (wide ? 1920 : 1080), focus: macro ? 60 : 40, aperture: t < 1.9 ? 6 : t > 61.6 ? 2 : 26 * (wide ? 0.6 : 1), fade: t > LENGTH - 0.5 ? 1 - go(t, LENGTH - 0.5, LENGTH - 0.05, 'soft') : 1 };
  }

  /** Сколько пикселей проходит телефон за один кадр съёмки со смазом. */
  const speed = (t, shutter) => { if (t < 1.9) return 20; if (t > 61.8) return 30; const a = pose(t - shutter / 2), b = pose(t + shutter / 2); let d = 0; for (const [x, y] of [[0, 0], [SW, 0], [0, SH], [SW, SH]]) d = Math.max(d, Math.hypot(a.px - b.px + (x - a.cx) * a.s - (x - b.cx) * b.s, a.py - b.py + (y - a.cy) * a.s - (y - b.cy) * b.s)); return d * W / (wide ? 1920 : 1080); };

  const files = (t) => { mid = null; const s = screens(clamp(t, 2.0, 61.8)); return ['a', 'b'].filter((n) => s[n]).map((n) => [n, s[n][0], at(...s[n]).file]); };
  const taps = [...TOUCH.map((f) => f.tap), 56.7];
  return { length: LENGTH, scene, files, speed, cues: { taps, chime: 25.88, ding: DING, pills: (wide ? HEADS : PILLS).map((p) => p.on), typed: typing(PLAY, clips), paper: [26.3, 27.95] } };
}

/** Когда появилась каждая буква имени. */
function typing(PLAY, clips) {
  const back = (ms) => { const keys = PLAY[1][1]; for (let i = 1; i < keys.length; i++) if (ms <= keys[i][1]) return lerp(keys[i - 1][0], keys[i][0], (ms - keys[i - 1][1]) / (keys[i][1] - keys[i - 1][1])); return null; };
  const { taps } = clips.sign; const [, first, erase, last] = taps.map((x) => x.t); const out = [];
  for (let i = 0; i < 4; i++) out.push(back(first + 60 + 160 + i * 85));
  for (let i = 0; i < 5; i++) out.push(back(erase + 90 + 330 + i * 80));
  for (let i = 0; i < 10; i++) out.push(back(last + 60 + 140 + i * 65));
  return out.map((x) => Math.round(x * 1000) / 1000);
}
