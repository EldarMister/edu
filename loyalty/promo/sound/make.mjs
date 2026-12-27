// Звук ролика целиком из кода: своя музыка (ре мажор, 100 ударов в минуту), касания, переезды и печать чека.
// Чужого здесь нет, кроме звука самого приложения — loyalty/assets/success.mp3, он стоит ровно на галочке.
//   node sound/make.mjs <cues.json> out/sound.wav
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ffmpeg from '@ffmpeg-installer/ffmpeg';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const [cuesFile, out] = process.argv.slice(2);
const { cues, length } = JSON.parse(fs.readFileSync(cuesFile, 'utf8'));
const R = 48000, N = Math.ceil(length * R), B = 0.6, TAU = Math.PI * 2;
const hz = (n) => 440 * 2 ** ((n - 69) / 12);
let state = 20261223; const noise = () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 2147483648 - 1; };
const bus = () => [new Float32Array(N), new Float32Array(N)];
const music = bus(), drums = bus(), low = bus(), fx = bus(), space = bus();
/** Положить звук: f(время от начала) → отсчёт; pan −1…1; send — сколько уходит в эхо комнаты. */
function put(to, start, dur, f, { gain = 1, pan = 0, send = 0 } = {}) {
  const a = Math.round(start * R), n = Math.round(dur * R); const l = Math.cos((pan + 1) * Math.PI / 4) * gain, r = Math.sin((pan + 1) * Math.PI / 4) * gain;
  for (let i = 0; i < n; i++) { const at = a + i; if (at < 0) continue; if (at >= N) break; const v = f(i / R, i); to[0][at] += v * l; to[1][at] += v * r; if (send) { space[0][at] += v * l * send; space[1][at] += v * r * send; } }
}
/** Фильтр второго порядка: частота может меняться на ходу. */
function svf() { let ic1 = 0, ic2 = 0; return (x, f, q = 0.8) => { const g = Math.tan(Math.PI * Math.min(f, R * 0.45) / R), k = 1 / q, a1 = 1 / (1 + g * (g + k)), a2 = g * a1, a3 = g * a2; const v3 = x - ic2, v1 = a1 * ic1 + a2 * v3, v2 = ic2 + a2 * ic1 + a3 * v3; ic1 = 2 * v1 - ic1; ic2 = 2 * v2 - ic2; return { low: v2, band: v1, high: x - k * v1 - v2 }; }; }
const env = (t, a, d) => (t < a ? t / a : Math.exp(-(t - a) / d));

// ——— Гармония: такт 2,4 с ———
const D9 = [50, [62, 66, 69, 73, 76]], Bm = [47, [62, 66, 69, 71, 78]], G7 = [43, [62, 67, 71, 74, 78]], A4 = [45, [61, 64, 69, 74, 76]], A9 = [45, [62, 64, 69, 71, 76]];
const BARS = [D9, D9, Bm, G7, D9, Bm, G7, A9, D9, Bm, G7, D9, Bm, G7, A9, D9, Bm, G7, D9, A9, Bm, G7, A4, Bm, G7, A4, D9, D9];
const LAST = BARS.length - 2; // отсюда финал: долгий аккорд без ритма
const CHIME = cues.chime;
const quiet = (t) => t > CHIME - 0.95 && t < CHIME + 0.55; // перед галочкой музыка замирает

// Подушка: тёплая, медленная.
BARS.forEach(([root, notes], b) => {
  const start = b * 2.4; if (start >= length) return; const dur = b >= LAST ? 4.6 : 2.9; if (b > LAST) return;
  notes.forEach((n, i) => {
    const pan = (i / (notes.length - 1)) * 1.3 - 0.65; const f = svf(); const ph = [0, 1, 2].map(() => Math.abs(noise()));
    put(music, start, dur, (t) => {
      let s = 0; [-0.05, 0.02, 0.06].forEach((c, k) => { ph[k] += hz(n + c) / R; ph[k] -= Math.floor(ph[k]); s += ph[k] * 2 - 1; });
      const a = Math.min(t / 0.45, 1) * Math.min((dur - t) / 0.55, 1); const bright = b < 1 ? 480 : b >= LAST ? 900 - t * 120 : 760 + 240 * Math.sin((start + t) * 0.5);
      return f(s / 3, bright, 0.7).low * Math.max(a, 0);
    }, { gain: b >= LAST ? 0.12 : 0.082, pan, send: 0.3 });
  });
});

// Клавиши: мягкий электрический звук, короткие аккорды в долю и между долями.
const key = (at, n, g, pan = 0, d = 0.5) => put(music, at, 1.9, (t) => {
  const w = TAU * hz(n) * t; const m = Math.sin(w * 2) * 0.55 * Math.exp(-t / 0.16) + Math.sin(w * 7) * 0.1 * Math.exp(-t / 0.05);
  return Math.sin(w + m) * env(t, 0.004, d) * Math.min((1.9 - t) / 0.2, 1);
}, { gain: g, pan, send: 0.42 });
const HITS = [[0, 1], [1.5, 0.72], [2.5, 0.62], [3.5, 0.45]];
BARS.forEach(([, notes], b) => {
  if (b === 0) { notes.slice(0, 5).forEach((n, i) => key(i * 0.3, n + 12, 0.075, i * 0.3 - 0.6, 0.7)); return; }
  if (b >= LAST) { if (b === LAST) notes.forEach((n, i) => key(LAST * 2.4 + i * 0.045, n, 0.13, i * 0.3 - 0.6, 1.1)); return; }
  for (const [beat, g] of HITS) { const at = b * 2.4 + beat * B; if (quiet(at)) continue; notes.slice(1).forEach((n, i) => key(at + i * 0.006, n, 0.082 * g, i * 0.34 - 0.5, 0.34)); }
});
// Мелодия: редкие колокольчики, каждый раз чуть иначе.
const LINE = [[2.4, 78], [3.3, 76], [3.6, 74], [4.8, 78], [5.7, 81], [7.2, 79], [8.1, 78], [8.4, 74], [16.8, 76], [17.7, 78], [18.3, 81], [19.2, 85], [19.8, 86], [20.7, 81], [21.6, 83], [22.5, 81], [22.8, 78], [24.0, 79],
  [9.6, 78], [10.5, 81], [10.8, 86], [12.0, 83], [12.9, 81], [13.2, 78], [14.4, 79], [15.3, 83], [15.6, 86],
  [28.8, 78], [29.4, 81], [29.7, 86], [31.2, 83], [32.1, 81], [32.4, 79], [33.6, 76], [34.5, 78], [34.8, 81], [36.0, 85], [36.9, 81], [37.2, 78], [38.4, 78], [39.3, 81], [39.6, 83], [40.8, 79], [41.7, 78], [42.0, 81], [43.2, 86], [44.1, 85], [44.4, 81], [45.6, 76], [46.5, 78], [46.8, 81], [48.0, 83], [48.9, 81], [49.2, 78], [50.4, 79], [51.3, 83], [51.6, 86], [54.0, 85], [54.9, 81], [55.2, 78], [56.1, 76], [56.4, 74], [57.6, 79], [58.5, 78], [58.8, 74], [60.0, 76], [60.9, 81], [61.2, 85], [62.4, 86], [63.0, 81], [63.6, 78], [64.2, 74]];
for (const [at, n] of LINE) for (const [d, g, p] of [[0, 1, 0.12], [0.45, 0.34, -0.5], [0.9, 0.14, 0.5]]) put(music, at + d, 1.6, (t) => { const w = TAU * hz(n) * t; return (Math.sin(w) + 0.28 * Math.sin(w * 3.98) * Math.exp(-t / 0.06)) * env(t, 0.003, 0.32); }, { gain: 0.062 * g, pan: p, send: 0.5 });

// Бас и ударные входят вместе с телефоном, уходят перед галочкой и возвращаются после чека.
// На экране блокировки ритм молчит: слышно само уведомление.
const beatOn = (t) => (t >= 2.4 && t < CHIME - 0.95) || (t >= 28.8 && t < 52.15) || (t >= 55.2 && t < 62.35);
const bass = (at, n, d, g = 1) => put(low, at, d + 0.12, (t) => { const w = TAU * hz(n) * t; const a = Math.min(t / 0.008, 1) * Math.min(Math.max((d + 0.1 - t) / 0.1, 0), 1); return Math.tanh((Math.sin(w) + 0.32 * Math.sin(w * 2) + 0.1 * Math.sin(w * 3)) * 1.1) * a * Math.exp(-t * 0.9); }, { gain: 0.24 * g });
BARS.forEach(([root], b) => { const n = root - 12 < 33 ? root : root - 12; const r = n > 40 ? n - 0 : n; for (const [beat, d, up, g] of [[0, 0.5, 0, 1], [1.5, 0.24, 0, 0.8], [2.5, 0.26, 12, 0.55], [3, 0.4, 0, 0.75]]) { const at = b * 2.4 + beat * B; if (beatOn(at) && b < LAST) bass(at, r + up, d, g); } });
bass(LAST * 2.4, 38, 3.2, 1.05);
const kicks = [];
const kick = (at, g = 1) => { kicks.push([at, g]); let ph = 0; const f = svf(); put(drums, at, 0.42, (t) => { ph += (46 + 88 * Math.exp(-t / 0.028)) / R; return Math.tanh(Math.sin(TAU * ph) * 1.5) * env(t, 0.002, 0.13) * Math.min((0.42 - t) / 0.05, 1) + f(noise(), 2400, 0.7).low * 0.12 * Math.exp(-t / 0.006); }, { gain: 0.5 * g }); };
const snap = (at, g = 1) => { const f = svf(); put(drums, at, 0.3, (t) => { const e = [0, 0.011, 0.022].reduce((s, d) => s + (t >= d ? Math.exp(-(t - d) / (d === 0.022 ? 0.055 : 0.005)) : 0), 0); return f(noise(), 1650, 1.1).band * e; }, { gain: 0.24 * g, pan: 0.08, send: 0.22 }); };
const hat = (at, g, d = 0.028, pan = 0.25) => { const f = svf(); put(drums, at, d * 6, (t) => f(noise(), 8200, 0.8).high * Math.exp(-t / d), { gain: 0.06 * g, pan, send: 0.04 }); };
for (let i = 0; i * B < length; i++) {
  const at = i * B, beat = i % 4; if (!beatOn(at + 0.001)) continue;
  if (beat === 0 || beat === 2) kick(at); if (beat === 1 && i % 8 === 5) kick(at + B * 0.75, 0.55);
  if (beat === 1 || beat === 3) snap(at);
  hat(at + B / 2, 1); hat(at + B * 0.25, 0.3, 0.016, -0.35); hat(at + B * 0.75, 0.42, 0.016, -0.35); hat(at, 0.4, 0.018, 0.1);
}
// Монета в начале вздрагивает на ударах 0,6 и 1,2; в конце — один мягкий удар.
kick(0, 0.5); kick(0.6, 0.9); kick(1.2, 0.9); kick(LAST * 2.4, 1);

// ——— Звуки действий ———
const whoosh = (mid, d, g = 1, from = 300, to = 2600, pan = 0) => { const f = svf(), h = svf(); put(fx, mid - d * 0.62, d, (t) => { const x = t / d; const a = Math.sin(Math.PI * x ** 1.35) ** 2; const y = f(noise(), from * (to / from) ** Math.sin(Math.PI * x ** 1.2), 0.9).band; return h(y, 160, 0.7).high * a; }, { gain: 0.2 * g, pan, send: 0.3 }); };
for (const [at, d, g, p] of [[2.15, 0.8, 1.25, 0], [4, 0.7, 0.5, 0.2], [4.9, 0.6, 0.6, -0.2], [5.85, 0.5, 0.5, 0.2], [7, 0.45, 0.35, 0.3], [17.15, 0.8, 0.7, -0.2], [19.4, 0.6, 0.6, -0.3], [20.5, 0.5, 0.35, 0.2], [21.4, 0.45, 0.6, 0], [22, 0.6, 0.75, 0.2],
  [9.95, 0.6, 0.6, 0.2], [13.9, 0.55, 0.5, -0.2], [14.75, 0.6, 0.65, 0.2], [16.45, 0.5, 0.5, 0], [39.85, 0.55, 0.6, 0.2], [40.7, 0.55, 0.45, -0.2], [41.85, 0.75, 0.8, 0.3], [44.3, 0.65, 0.65, -0.2], [45.4, 0.7, 0.45, -0.4], [47.5, 0.55, 0.5, 0.2], [48.5, 0.8, 0.7, 0], [50.85, 0.7, 0.75, 0.2], [52.55, 0.6, 0.5, -0.2],
  [26.95, 0.8, 0.55, -0.2], [28.95, 0.55, 0.5, 0], [29.7, 0.5, 0.8, 0], [30.75, 0.55, 0.6, 0.2], [31.6, 0.65, 0.7, 0.3], [34.05, 0.75, 0.6, -0.3], [35.25, 0.65, 0.6, 0.2], [37.3, 0.6, 0.5, -0.2], [38.7, 0.5, 0.4, 0.2], [56.55, 0.65, 0.85, -0.2], [59.35, 0.8, 0.85, 0.2], [60.35, 0.8, 0.4, 0], [61.5, 0.9, 1.1, 0]]) whoosh(at, d, g, 260, 2400, p);
whoosh(58.0, 1.5, 0.7, 120, 900); // тёмная тема
// Разбег к галочке: тихий, обрывается ровно перед ней.
{ const f = svf(); const a = CHIME - 0.98, d = 0.93; put(fx, a, d, (t) => f(noise(), 300 * 16 ** (t / d), 1.1).band * (t / d) ** 2.2 * Math.min((d - t) / 0.03, 1), { gain: 0.16, send: 0.25 }); }
const tap = (at, g = 1) => { const f = svf(); put(fx, at, 0.16, (t) => Math.sin(TAU * (190 + 240 * Math.exp(-t / 0.01)) * t) * env(t, 0.001, 0.022) + f(noise(), 3200, 1.4).band * 0.7 * Math.exp(-t / 0.004), { gain: 0.3 * g, send: 0.12 }); };
cues.taps.forEach((t) => tap(t));
cues.typed.forEach((t, i) => { const f = svf(); put(fx, t, 0.06, (x) => f(noise(), 2100 + (i % 5) * 170, 2.2).band * Math.exp(-x / 0.006) + Math.sin(TAU * 310 * x) * 0.35 * Math.exp(-x / 0.008), { gain: 0.2, pan: ((i * 7) % 5) / 5 - 0.4, send: 0.06 }); });
cues.pills.forEach((t, i) => { let ph = 0; put(fx, t + 0.02, 0.16, (x) => { ph += (420 + 560 * (1 - Math.exp(-x / 0.03))) / R; return Math.sin(TAU * ph) * env(x, 0.004, 0.03); }, { gain: 0.085, pan: i % 2 ? 0.35 : -0.35, send: 0.3 }); });
// Цифры перелистываются.
for (const start of [19.88, 29.56]) for (let i = 0; i < 6; i++) put(fx, start + i * 0.055, 0.04, (x) => Math.sin(TAU * (1300 + i * 90) * x) * Math.exp(-x / 0.005), { gain: 0.07, send: 0.15 });
// Кассир считал код.
put(fx, 24.56, 0.12, (t) => (Math.sin(TAU * 1760 * t) + 0.2 * Math.sin(TAU * 3520 * t)) * Math.min(t / 0.003, 1) * Math.min((0.12 - t) / 0.02, 1), { gain: 0.1, send: 0.2 });
// Экран гаснет, потом приходит уведомление: два мягких колокольчика.
put(fx, 52.2, 0.05, (t) => Math.sin(TAU * 900 * t) * Math.exp(-t / 0.004), { gain: 0.16, send: 0.1 });
for (const [d, n, g] of [[0, 86, 1], [0.13, 93, 0.9]]) put(fx, cues.ding + d, 1.4, (t) => { const w = TAU * hz(n) * t; return (Math.sin(w) + 0.35 * Math.sin(w * 2.01) * Math.exp(-t / 0.12) + 0.12 * Math.sin(w * 5.4) * Math.exp(-t / 0.03)) * env(t, 0.002, 0.3); }, { gain: 0.15 * g, pan: d ? 0.2 : -0.1, send: 0.45 });
// Чек выезжает плавно: тихое шуршание печати, к концу бумага замедляется.
{ const [a, b] = cues.paper, d = b - a; const f = svf(), g = svf(); let ph = 0; put(fx, a, d, (t) => { const x = t / d, v = 1 - x ** 2.2; ph += (34 + 58 * v) / R; const teeth = 0.55 + 0.45 * (Math.sin(TAU * ph) > 0 ? 1 : 0); return (f(noise(), 2300 + 900 * v, 1.5).band * 0.8 + g(noise(), 700, 2).band * 0.45) * teeth * (0.25 + 0.75 * v) * Math.min(t / 0.05, 1) * Math.min((d - t) / 0.18, 1); }, { gain: 0.075, pan: 0.05, send: 0.08 }); }

// ——— Комната: восемь линий задержки ———
function room([xl, xr]) {
  const D = [1553, 1877, 2203, 2531, 2857, 3181, 3511, 3907].map((n) => Math.round(n * 1.09)); const lines = D.map((n) => new Float32Array(n)); const at = D.map(() => 0); const damp = D.map(() => 0); const y = bus(); const v = new Float32Array(8);
  const back = D.map((n) => 10 ** ((-3 * n) / R / 1.7));
  for (let i = 0; i < N; i++) {
    let sum = 0; for (let k = 0; k < 8; k++) { damp[k] += (lines[k][at[k]] - damp[k]) * 0.42; v[k] = damp[k] * back[k]; sum += v[k]; }
    for (let k = 0; k < 8; k++) { lines[k][at[k]] = v[k] - sum / 4 + (k % 2 ? xr[i] : xl[i]) * 0.4; at[k] = (at[k] + 1) % D[k]; }
    y[0][i] = v[0] - v[2] + v[4] - v[6]; y[1][i] = v[1] - v[3] + v[5] - v[7];
  }
  return y;
}
const wet = room(space);

// ——— Сведение ———
const chime = (() => { const b = execFileSync(ffmpeg.path, ['-v', 'error', '-i', path.join(HERE, '../../assets/success.mp3'), '-f', 'f32le', '-ac', '1', '-ar', String(R), '-'], { maxBuffer: 1 << 28 }); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); })();
const top = chime.reduce((m, x) => Math.max(m, Math.abs(x)), 0); const onset = chime.findIndex((x) => Math.abs(x) > top * 0.08);
kicks.sort((a, b) => a[0] - b[0]);
const mix = bus(); let kn = 0; let pump = 0;
for (let i = 0; i < N; i++) {
  const t = i / R; while (kn < kicks.length && kicks[kn][0] <= t) { pump = Math.max(pump, kicks[kn][1]); kn++; } pump *= Math.exp(-1 / (R * 0.11));
  // Музыка уступает галочке место и возвращается за полторы секунды.
  const x = t - CHIME; const duck = x < -0.95 ? 1 : x < -0.1 ? 1 - ((x + 0.95) / 0.85) * 0.93 : x < 0.5 ? 0.07 : Math.min(0.07 + ((x - 0.5) / 1.5) * 0.93, 1);
  const end = t > length - 1.6 ? Math.max((length - 0.05 - t) / 1.55, 0) ** 1.3 : 1;
  for (const c of [0, 1]) mix[c][i] = (((music[c][i] * 1.05 + wet[c][i] * 0.85) * (1 - pump * 0.34) + low[c][i] * (1 - pump * 0.45)) * duck + drums[c][i] * 0.92 + fx[c][i]) * end;
}
const from = Math.round(CHIME * R) - onset; for (let i = 0; i < chime.length; i++) { const v = (chime[i] / top) * 0.62; mix[0][from + i] += v; mix[1][from + i] += v; }

// Срез гула, общая громкость и мягкий ограничитель с заглядыванием вперёд.
for (const c of [0, 1]) { const f = svf(); for (let i = 0; i < N; i++) mix[c][i] = f(mix[c][i], 28, 0.7).high; }
const LOUD = +(process.argv[4] ?? 1.5); const CEIL = 0.76, look = Math.round(0.004 * R); const need = new Float32Array(N);
for (let i = 0; i < N; i++) { const p = Math.max(Math.abs(mix[0][i]), Math.abs(mix[1][i])) * LOUD; need[i] = p > CEIL ? CEIL / p : 1; }
let g = 1; const pcm = Buffer.alloc(N * 4); let hit = 0;
for (let i = 0; i < N; i++) { let want = 1; for (let j = i; j < Math.min(i + look, N); j++) if (need[j] < want) want = need[j]; g = want < g ? g + (want - g) * 0.03 : g + (want - g) * 0.0002; if (g < 0.98) hit++; for (const c of [0, 1]) pcm.writeInt16LE(Math.round(Math.max(-0.97, Math.min(0.97, mix[c][i] * LOUD * g)) * 32767), i * 4 + c * 2); }
const head = Buffer.alloc(44); head.write('RIFF', 0); head.writeUInt32LE(36 + pcm.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(2, 22); head.writeUInt32LE(R, 24); head.writeUInt32LE(R * 4, 28); head.writeUInt16LE(4, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(pcm.length, 40);
fs.writeFileSync(out, Buffer.concat([head, pcm]));
console.log('звук', (N / R).toFixed(2), 'с; начало сигнала галочки в mp3', (onset / R).toFixed(4), 'с; ограничитель работал', ((hit / N) * 100).toFixed(1) + '%');
