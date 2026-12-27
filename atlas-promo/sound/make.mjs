// Звук ролика: голос (sound/voice.mp3, расставлен по film/voice.mjs) и всё остальное из кода — музыка (соль мажор, 100 ударов в минуту), касания, машины.
// Чужой музыки и звуков здесь нет.
//   node sound/make.mjs <cues.json> out/sound.wav
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ffmpeg from '@ffmpeg-installer/ffmpeg';
import { VOICE } from '../film/voice.mjs';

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


const clamp = (x, a = 0, b = 1) => Math.min(Math.max(x, a), b);
const { found: FOUND, done: DONE, arrived: ARRIVED } = cues;
const ORDER = 17.4, LOGO = 42.6; // заказ нажат; слово ATLAS открыто целиком

// ——— Гармония: такт 2,4 с ———
const Em = [40, [62, 66, 67, 71, 74]], C = [36, [64, 67, 71, 74, 76]], G = [43, [62, 67, 71, 74, 78]], D = [38, [62, 66, 69, 74, 76]];
const BARS = [Em, C, G, D, Em, C, G, D, C, G, D, Em, C, G, D, C, Em, D];
const chordAt = (t) => BARS[Math.min(Math.floor(t / 2.4 + 1e-6), BARS.length - 1)];
/** Поиск машины: музыка замирает, остаётся пульс; «водитель найден» — всё возвращается. */
const searching = (t) => t >= ORDER + 0.55 && t < FOUND - 0.01;
const driving = (t) => (t >= 24.0 && t < 27.5) || (t >= 31.7 && t < DONE - 0.05);
const beatOn = (t) => t >= 1.19 && t < 41.3 && !searching(t);

// Подушка.
const pad = (notes, start, dur, gain, bright) => notes.forEach((n, i) => {
  const f = svf(); const ph = [0, 1, 2].map(() => Math.abs(noise()));
  put(music, start, dur, (t) => {
    let s = 0; [-0.05, 0.02, 0.06].forEach((c, k) => { ph[k] += hz(n + c) / R; ph[k] -= Math.floor(ph[k]); s += ph[k] * 2 - 1; });
    return f(s / 3, bright(start + t), 0.7).low * Math.max(Math.min(t / 0.35, 1) * Math.min((dur - t) / 0.5, 1), 0);
  }, { gain, pan: (i / (notes.length - 1)) * 1.3 - 0.65, send: 0.3 });
});
BARS.forEach(([, notes], b) => { const start = b * 2.4; const dur = Math.min(2.85, LOGO - start); if (dur > 0.6) pad(notes, start, dur, 0.078, (t) => (t < 1.2 ? 420 : searching(t) ? 500 + (t - ORDER) * 260 : driving(t) ? 1250 : 780 + 220 * Math.sin(t * 0.5))); });
pad([55, 62, 67, 71, 74, 78], LOGO, length - LOGO, 0.115, (t) => 1500 - (t - LOGO) * 380);

// Клавиши: мягкий электрический звук, вразбежку с ударными.
const key = (at, n, g, pan = 0, d = 0.5) => put(music, at, 1.9, (t) => {
  const w = TAU * hz(n) * t; const m = Math.sin(w * 2) * 0.55 * Math.exp(-t / 0.16) + Math.sin(w * 7) * 0.1 * Math.exp(-t / 0.05);
  return Math.sin(w + m) * env(t, 0.004, d) * Math.min((1.9 - t) / 0.2, 1);
}, { gain: g, pan, send: 0.42 });
BARS.forEach(([, notes], b) => { for (const [beat, g] of [[0, 1], [0.75, 0.55], [1.5, 0.8], [2.5, 0.6], [3.25, 0.5]]) { const at = b * 2.4 + beat * B; if (at < 1.19 || at > 41.2 || searching(at)) continue; notes.slice(1).forEach((n, i) => key(at + i * 0.005, n, 0.078 * g, i * 0.34 - 0.5, 0.28)); } });
[55, 62, 67, 71, 74, 79].forEach((n, i) => key(LOGO + i * 0.04, n, 0.13, i * 0.28 - 0.7, 1.2));

// Бегущие шестнадцатые: дорога. Слышнее всего, когда машина едет.
for (let i = 0; i * 0.15 < 41.1; i++) {
  const at = i * 0.15; const g = driving(at) ? 1 : at > ORDER + 0.55 && at < FOUND ? 0.32 + 0.5 * ((at - ORDER) / (FOUND - ORDER)) : at > 2.35 && at < 41 ? 0.3 : 0; if (!g) continue;
  const notes = chordAt(at)[1]; const n = notes[[0, 2, 4, 1, 3, 2, 4, 3][i % 8]] + 12; const f = svf(); let ph = 0;
  put(music, at, 0.24, (t) => { ph += hz(n) / R; ph -= Math.floor(ph); return f(ph < 0.5 ? 1 : -1, 500 + 2600 * Math.exp(-t / 0.045), 1.1).low * env(t, 0.003, 0.07); }, { gain: 0.05 * g * (i % 4 === 0 ? 1.2 : 0.85), pan: ((i % 8) / 7) * 1.2 - 0.6, send: 0.25 });
}

// Мелодия: редкие ноты там, где голос молчит.
const bell = (at, n, g = 1) => { for (const [d, k, p] of [[0, 1, 0.12], [0.45, 0.34, -0.5], [0.9, 0.14, 0.5]]) put(music, at + d, 1.6, (t) => { const w = TAU * hz(n) * t; return (Math.sin(w) + 0.28 * Math.sin(w * 3.98) * Math.exp(-t / 0.06)) * env(t, 0.003, 0.32); }, { gain: 0.06 * g * k, pan: p, send: 0.5 }); };
for (const [at, n] of [[2.85, 79], [3.15, 83], [3.6, 86], [7.2, 78], [7.5, 81], [10.5, 79], [10.8, 83], [13.8, 78], [14.1, 81], [16.65, 83], [24.0, 81], [26.7, 79], [27.0, 83], [31.5, 79], [31.8, 86], [34.2, 81], [34.5, 83], [34.8, 86], [38.1, 79], [38.4, 83], [39.6, 86], [39.9, 88], [40.2, 91], [40.8, 86], [41.1, 83], [LOGO, 91], [43.2, 86], [43.8, 83], [44.1, 79]]) bell(at, n);

// Бас и ударные.
const bass = (at, n, d, g = 1) => put(low, at, d + 0.12, (t) => { const w = TAU * hz(n) * t; const a = Math.min(t / 0.008, 1) * Math.min(Math.max((d + 0.1 - t) / 0.1, 0), 1); return Math.tanh((Math.sin(w) + 0.32 * Math.sin(w * 2) + 0.1 * Math.sin(w * 3)) * 1.1) * a * Math.exp(-t * 0.9); }, { gain: 0.24 * g });
for (let i = 0; i * B / 2 < 41.3; i++) {
  const at = i * B / 2; if (!beatOn(at)) continue; const n = chordAt(at)[0]; const step = i % 8;
  if (driving(at)) bass(at, n + (i % 2 ? 12 : 0), 0.2, i % 2 ? 0.5 : 0.78); else if ([0, 3, 5, 6].includes(step)) bass(at, n + (step === 5 ? 12 : 0), step === 0 ? 0.5 : 0.24, step === 0 ? 1 : 0.7);
}
bass(LOGO, 31, 2.0, 1.15);
const kicks = [];
const kick = (at, g = 1) => { kicks.push([at, g]); let ph = 0; const f = svf(); put(drums, at, 0.42, (t) => { ph += (46 + 88 * Math.exp(-t / 0.028)) / R; return Math.tanh(Math.sin(TAU * ph) * 1.5) * env(t, 0.002, 0.13) * Math.min((0.42 - t) / 0.05, 1) + f(noise(), 2400, 0.7).low * 0.12 * Math.exp(-t / 0.006); }, { gain: 0.5 * g }); };
const snap = (at, g = 1) => { const f = svf(); put(drums, at, 0.3, (t) => { const e = [0, 0.011, 0.022].reduce((s, d) => s + (t >= d ? Math.exp(-(t - d) / (d === 0.022 ? 0.055 : 0.005)) : 0), 0); return f(noise(), 1650, 1.1).band * e; }, { gain: 0.22 * g, pan: 0.08, send: 0.22 }); };
const hat = (at, g, d = 0.028, pan = 0.25) => { const f = svf(); put(drums, at, d * 6, (t) => f(noise(), 8200, 0.8).high * Math.exp(-t / d), { gain: 0.055 * g, pan, send: 0.04 }); };
for (let i = 0; i * B < length; i++) {
  const at = i * B, beat = i % 4; if (!beatOn(at + 0.001)) continue;
  if (driving(at + 0.001) || beat === 0 || beat === 2) kick(at, driving(at + 0.001) ? 0.78 : 0.9); if (beat === 1 && i % 8 === 5) kick(at + B * 0.75, 0.5);
  if (beat === 1 || beat === 3) snap(at);
  hat(at + B / 2, 1); hat(at + B * 0.25, 0.3, 0.016, -0.35); hat(at + B * 0.75, 0.42, 0.016, -0.35); hat(at, 0.4, 0.018, 0.1);
}
kick(LOGO, 1.1);
// Пульс поиска: тихие удары, как круг на карте.
for (let t = 18.0; t < FOUND - 0.3; t += 0.6) { let ph = 0; put(fx, t, 0.5, (x) => { ph += (300 + 60 * Math.exp(-x / 0.04)) / R; return Math.sin(TAU * ph) * env(x, 0.006, 0.12); }, { gain: 0.085, send: 0.5 }); }

// ——— Звуки действий ———
const whoosh = (mid, d, g = 1, from = 300, to = 2600, pan = 0) => { const f = svf(), h = svf(); put(fx, mid - d * 0.62, d, (t) => { const x = t / d; const a = Math.sin(Math.PI * x ** 1.35) ** 2; const y = f(noise(), from * (to / from) ** Math.sin(Math.PI * x ** 1.2), 0.9).band; return h(y, 160, 0.7).high * a; }, { gain: 0.2 * g, pan, send: 0.3 }); };
for (const [at, d, g, p] of [[1.35, 0.8, 1.1, 0], [3.5, 0.6, 0.5, 0.2], [4.45, 0.5, 0.5, -0.3], [5.35, 0.65, 0.75, 0.2], [6.15, 0.55, 0.35, 0], [7.45, 0.5, 0.5, 0], [8.35, 0.6, 0.7, 0.2], [11.35, 0.7, 0.7, -0.2], [12.35, 0.55, 0.45, 0.1], [14.65, 0.5, 0.45, -0.3], [16.75, 0.55, 0.5, 0.2],
  [18.0, 0.65, 0.7, -0.2], [20.75, 0.6, 0.75, 0.2], [24.25, 0.8, 0.8, 0], [27.15, 0.75, 0.6, 0.2], [28.95, 0.6, 0.6, 0.3], [31.55, 0.7, 0.6, 0], [35.35, 0.65, 0.5, -0.2], [37.15, 0.6, 0.55, 0.2], [38.6, 0.5, 0.4, 0], [39.45, 0.65, 0.7, -0.2], [41.15, 0.75, 1.1, 0]]) whoosh(at, d, g, 260, 2400, p);
/** Машина: шорох шин и низкий гул, который проходит слева направо. */
const pass = (start, d, g, fromPan, toPan) => { const f = svf(), h = svf(); let ph = 0; const [l, r] = [Math.cos, Math.sin].map((w, c) => (t) => w((fromPan + (toPan - fromPan) * (t / d) + 1) * Math.PI / 4)); const a0 = Math.round(start * R);
  for (let i = 0; i < d * R; i++) { const t = i / R, x = t / d; if (a0 + i < 0 || a0 + i >= N) continue; const a = Math.sin(Math.PI * Math.min(x * 1.05, 1)) ** 1.3; ph += (62 + 46 * x) / R; const v = (h(f(noise(), 520 + 900 * a, 0.7).low, 90, 0.7).high * 0.9 + Math.sin(TAU * ph) * 0.22 + Math.sin(TAU * ph * 2) * 0.12) * a * g; fx[0][a0 + i] += v * l(t); fx[1][a0 + i] += v * r(t); space[0][a0 + i] += v * 0.1; space[1][a0 + i] += v * 0.1; } };
pass(-0.55, 1.15, 0.2, -0.9, 0.05); pass(1.0, 0.75, 0.26, 0, 1); pass(41.05, 0.95, 0.2, -0.95, 0); pass(42.2, 0.85, 0.32, 0, 1);
pass(24.6, 2.9, 0.075, -0.4, 0.4); pass(31.9, 3.4, 0.075, 0.4, -0.4);
// Разбег к слову ATLAS.
{ const f = svf(); const a = LOGO - 0.42, d = 0.4; put(fx, a, d, (t) => f(noise(), 300 * 16 ** (t / d), 1.1).band * (t / d) ** 2 * Math.min((d - t) / 0.02, 1), { gain: 0.16, send: 0.25 }); }
const tap = (at, g = 1) => { const f = svf(); put(fx, at, 0.16, (t) => Math.sin(TAU * (190 + 240 * Math.exp(-t / 0.01)) * t) * env(t, 0.001, 0.022) + f(noise(), 3200, 1.4).band * 0.7 * Math.exp(-t / 0.004), { gain: 0.3 * g, send: 0.12 }); };
cues.taps.forEach((t) => tap(t));
cues.typed.forEach((t, i) => { const f = svf(); put(fx, t, 0.06, (x) => f(noise(), 2100 + (i % 5) * 170, 2.2).band * Math.exp(-x / 0.006) + Math.sin(TAU * 310 * x) * 0.35 * Math.exp(-x / 0.008), { gain: 0.24, pan: i * 0.3 - 0.3, send: 0.06 }); });
[...cues.pills, ...cues.lifts].forEach((t, i) => { let ph = 0; put(fx, t + 0.02, 0.16, (x) => { ph += (420 + 560 * (1 - Math.exp(-x / 0.03))) / R; return Math.sin(TAU * ph) * env(x, 0.004, 0.03); }, { gain: 0.08, pan: i % 2 ? 0.35 : -0.35, send: 0.3 }); });
// Сигналы: водитель найден — две ноты вверх, на месте — одна пара, приехали и спасибо — аккорд.
const chime = (at, list, g = 1) => list.forEach(([d, n]) => put(fx, at + d, 1.5, (t) => { const w = TAU * hz(n) * t; return (Math.sin(w) + 0.35 * Math.sin(w * 2.01) * Math.exp(-t / 0.12) + 0.16 * Math.sin(w * 5.4) * Math.exp(-t / 0.03)) * env(t, 0.003, 0.3); }, { gain: 0.15 * g, send: 0.45 }));
chime(FOUND, [[0, 79], [0.13, 86]]); chime(ARRIVED, [[0, 83], [0.12, 83]], 0.8); chime(DONE + 0.35, [[0, 79], [0.1, 83], [0.2, 86], [0.3, 91]], 0.9); chime(cues.thanks, [[0, 86], [0.1, 91]], 0.7);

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

// ——— Голос ———
const raw = (() => { const b = execFileSync(ffmpeg.path, ['-v', 'error', '-i', path.join(HERE, 'voice.mp3'), '-f', 'f32le', '-ac', '1', '-ar', String(R), '-'], { maxBuffer: 1 << 28 }); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); })();
const voice = new Float32Array(N);
for (const [at, a, b] of VOICE) { const n = Math.round((b - a) * R), s0 = Math.round(a * R), d0 = Math.round(at * R); for (let i = 0; i < n; i++) if (d0 + i < N) voice[d0 + i] += (raw[s0 + i] ?? 0) * clamp(Math.min(i, n - i) / (0.012 * R)); }
{ // Срез гула, чуть ясности, мягкое сжатие: тихие слова поднимаются к громким.
  const cut = svf(), air = svf(); let e = 0, k = 0, c = 0; for (let i = 0; i < N; i++) { const x = cut(voice[i], 75, 0.7).high; voice[i] = x + air(x, 4200, 0.7).high * 0.22; e += voice[i] ** 2; if (Math.abs(voice[i]) > 0.01) k++; }
  const rms = Math.sqrt(e / k); let level = 0, gate = 0; for (let i = 0; i < N; i++) { const x = voice[i] / rms; level = Math.max(Math.abs(x), level * Math.exp(-1 / (R * 0.09))); const over = Math.max(20 * Math.log10(Math.max(level, 1e-6)) - 2, 0); const want = 10 ** ((-over * 0.55) / 20); c = i ? c + (want - c) * (want < c ? 0.004 : 0.0004) : want; const open = level > 0.11 ? 1 : 0.3; gate += (open - gate) * (open > gate ? 0.02 : 0.0003); voice[i] = x * c * gate * 0.2; }
}
/** Где говорят: музыка заранее уступает и плавно возвращается. */
const speak = new Float32Array(N); { let level = 0, hold = 0; const ahead = Math.round(0.09 * R); for (let i = 0; i < N; i++) { const on = Math.abs(voice[Math.min(i + ahead, N - 1)]) > 0.02 ? 1 : 0; hold = on ? Math.round(0.22 * R) : Math.max(hold - 1, 0); const want = hold > 0 ? 1 : 0; level += (want - level) * (want > level ? 1 / (0.05 * R) : 1 / (0.28 * R)); speak[i] = level; } }

// ——— Сведение ———
kicks.sort((a, b) => a[0] - b[0]);
const mix = bus(), under = bus(); let kn = 0; let pump = 0;
for (let i = 0; i < N; i++) {
  const t = i / R; while (kn < kicks.length && kicks[kn][0] <= t) { pump = Math.max(pump, kicks[kn][1]); kn++; } pump *= Math.exp(-1 / (R * 0.11));
  const duck = 1 - speak[i] * 0.74; const hush = 1 - speak[i] * 0.55;
  const end = t > length - 1.4 ? Math.max((length - 0.05 - t) / 1.35, 0) ** 1.3 : 1;
  for (const c of [0, 1]) { under[c][i] = (((music[c][i] * 1.05 + wet[c][i] * 0.85) * (1 - pump * 0.34) + low[c][i] * (1 - pump * 0.45)) * duck + drums[c][i] * 0.85 * (1 - speak[i] * 0.62) + fx[c][i] * hush) * end; mix[c][i] = under[c][i] + voice[i] * 1.0; }
}
// На сколько голос громче всего остального в каждой фразе.
const db = (x) => 20 * Math.log10(Math.max(x, 1e-9));
for (const [at, a, b] of VOICE) { let v = 0, u = 0, n = 0; for (let i = Math.round(at * R); i < Math.min(Math.round((at + b - a) * R), N); i++) { if (Math.abs(voice[i]) < 0.02) continue; v += voice[i] ** 2; u += (under[0][i] ** 2 + under[1][i] ** 2) / 2; n++; } console.log(at.toFixed(2), 'голос выше фона на', (db(Math.sqrt(v / n)) - db(Math.sqrt(u / n))).toFixed(1), 'дБ'); }

// Срез гула, общая громкость и мягкий ограничитель с заглядыванием вперёд.
for (const c of [0, 1]) { const f = svf(); for (let i = 0; i < N; i++) mix[c][i] = f(mix[c][i], 28, 0.7).high; }
const LOUD = +(process.argv[4] ?? 1.7); const CEIL = 0.74, look = Math.round(0.004 * R); const need = new Float32Array(N);
for (let i = 0; i < N; i++) { const p = Math.max(Math.abs(mix[0][i]), Math.abs(mix[1][i])) * LOUD; need[i] = p > CEIL ? CEIL / p : 1; }
let g = 1; const pcm = Buffer.alloc(N * 4); let hit = 0;
for (let i = 0; i < N; i++) { let want = 1; for (let j = i; j < Math.min(i + look, N); j++) if (need[j] < want) want = need[j]; g = want < g ? g + (want - g) * 0.03 : g + (want - g) * 0.0002; if (g < 0.98) hit++; for (const c of [0, 1]) pcm.writeInt16LE(Math.round(Math.max(-0.97, Math.min(0.97, mix[c][i] * LOUD * g)) * 32767), i * 4 + c * 2); }
const head = Buffer.alloc(44); head.write('RIFF', 0); head.writeUInt32LE(36 + pcm.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(2, 22); head.writeUInt32LE(R, 24); head.writeUInt32LE(R * 4, 28); head.writeUInt16LE(4, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(pcm.length, 40);
fs.writeFileSync(out, Buffer.concat([head, pcm]));
console.log('звук', (N / R).toFixed(2), 'с; ограничитель работал', ((hit / N) * 100).toFixed(1) + '%');
