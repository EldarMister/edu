// Звук обучения официантов: голос (voice, по фразам), своя музыка из кода (фа мажор, 88 ударов в минуту) и звуки касаний. Чужой музыки и звуков нет.
// Пока голоса нет (в voice нет mp3), получается дорожка для ролика с подписями: музыка и касания.
//   node sound/make.mjs <cues-waiter-promo-tall.json> out/waiter.wav [громкость]
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { createRequire } from 'node:module';
import { TEMPO, timeline } from '../film/time.mjs';

const ffmpeg = createRequire(path.join(import.meta.dirname, '../../atlas-promo/package.json'))('@ffmpeg-installer/ffmpeg');
const VOICE = path.join(import.meta.dirname, '../voice');
const [cuesFile, out, loud = '1.7'] = process.argv.slice(2);
const { cues, length } = JSON.parse(fs.readFileSync(cuesFile, 'utf8'));
const SPOKEN = fs.existsSync(path.join(VOICE, 'intro.mp3'));
const T = timeline(JSON.parse(fs.readFileSync(path.join(VOICE, 'words.json'), 'utf8')));
const R = 48000, N = Math.ceil(length * R), TAU = Math.PI * 2, B = 60 / 88;
const hz = (n) => 440 * 2 ** ((n - 69) / 12), clamp = (x, a = 0, b = 1) => Math.min(Math.max(x, a), b);
let state = 20261224; const noise = () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 2147483648 - 1; };
function svf() { let ic1 = 0, ic2 = 0; return (x, f, q = 0.8) => { const g = Math.tan(Math.PI * Math.min(f, R * 0.45) / R), k = 1 / q, a1 = 1 / (1 + g * (g + k)), a2 = g * a1, a3 = g * a2; const v3 = x - ic2, v1 = a1 * ic1 + a2 * v3, v2 = ic2 + a2 * ic1 + a3 * v3; ic1 = 2 * v1 - ic1; ic2 = 2 * v2 - ic2; return { low: v2, band: v1, high: x - k * v1 - v2 }; }; }
const env = (t, a, d) => (t < a ? t / a : Math.exp(-(t - a) / d));
/** Положить звук в дорожку `to`; `loop` — длина петли: хвост переходит в начало. */
function put(to, start, dur, f, { gain = 1, pan = 0, send = 0, loop = 0 } = {}) {
  const a = Math.round(start * R), n = Math.round(dur * R), l = Math.cos((pan + 1) * Math.PI / 4) * gain, r = Math.sin((pan + 1) * Math.PI / 4) * gain;
  for (let i = 0; i < n; i++) { let at = a + i; if (at < 0) continue; if (loop) at %= loop; else if (at >= to[0].length) break; const v = f(i / R); to[0][at] += v * l; to[1][at] += v * r; if (send && to.space) { to.space[0][at] += v * l * send; to.space[1][at] += v * r * send; } }
}

// ——— Музыка: петля в 16 тактов (48 с) отдельными слоями; слои приходят и уходят по главам ———
const BAR = B * 4, LOOP = Math.round(BAR * 16 * R);
const F = [41, [60, 65, 69, 72, 76]], Dm = [38, [62, 65, 69, 72, 77]], Bb = [46, [62, 65, 70, 74, 77]], C = [36, [60, 64, 67, 74, 76]], Gm = [43, [58, 62, 67, 70, 77]], Am = [45, [60, 64, 69, 72, 79]];
const BARS = [F, C, Dm, Bb, F, Am, Bb, C, Dm, Am, Bb, F, Gm, Dm, Bb, C];
const layer = () => { const l = [new Float32Array(LOOP), new Float32Array(LOOP)]; l.space = [new Float32Array(LOOP), new Float32Array(LOOP)]; return l; };
const pads = layer(), keys = layer(), run = layer(), low = layer(), beat = layer(), L = { loop: LOOP };
BARS.forEach(([root, notes], b) => {
  const at = b * BAR;
  notes.forEach((n, i) => { const f = svf(), ph = [0, 1, 2].map(() => Math.abs(noise())), d = BAR + 0.9; put(pads, at, d, (t) => { let s = 0; [-0.05, 0.02, 0.06].forEach((c, k) => { ph[k] += hz(n + c) / R; ph[k] -= Math.floor(ph[k]); s += ph[k] * 2 - 1; }); return f(s / 3, 640 + 190 * Math.sin((at + t) * 0.52), 0.7).low * Math.min(t / 0.7, 1) * Math.min((d - t) / 0.9, 1); }, { ...L, gain: 0.075, pan: (i / 4) * 1.3 - 0.65, send: 0.3 }); });
  for (const [k, g] of b % 2 ? [[0, 0.8], [1.5, 0.5], [2.5, 0.6]] : [[0, 1], [1.5, 0.55]]) notes.slice(1).forEach((n, i) => put(keys, at + k * B + i * 0.012, 2.2, (t) => { const w = TAU * hz(n) * t; return Math.sin(w + Math.sin(w * 2) * 0.5 * Math.exp(-t / 0.18)) * env(t, 0.006, 0.42) * Math.min((2.2 - t) / 0.2, 1); }, { ...L, gain: 0.07 * g, pan: i * 0.34 - 0.5, send: 0.45 }));
  for (let i = 0; i < 16; i++) { const n = notes[[0, 2, 4, 3, 1, 2, 4, 2][i % 8]] + 12, f = svf(); let ph = 0; put(run, at + i * B / 4, 0.3, (t) => { ph += hz(n) / R; ph -= Math.floor(ph); return f(ph < 0.5 ? 1 : -1, 420 + 1500 * Math.exp(-t / 0.05), 1).low * env(t, 0.004, 0.08); }, { ...L, gain: 0.034 * (i % 4 ? 0.8 : 1.15), pan: ((i % 8) / 7) * 1.2 - 0.6, send: 0.3 }); }
  for (const [k, d, o, g] of [[0, 1.1, 0, 1], [1.75, 0.3, 0, 0.55], [2.5, 0.7, 12, 0.6]]) put(low, at + k * B, d + 0.1, (t) => { const w = TAU * hz(root + o) * t; return Math.tanh(Math.sin(w) + 0.28 * Math.sin(w * 2)) * Math.min(t / 0.01, 1) * Math.min((d + 0.1 - t) / 0.1, 1) * Math.exp(-t * 1.1); }, { ...L, gain: 0.19 * g });
  for (let i = 0; i < 4; i++) {
    if (i % 2 === 0) { let ph = 0; put(beat, at + i * B, 0.36, (t) => { ph += (45 + 70 * Math.exp(-t / 0.03)) / R; return Math.sin(TAU * ph) * env(t, 0.003, 0.11) * Math.min((0.36 - t) / 0.05, 1); }, { ...L, gain: 0.34 }); }
    else { const f = svf(); put(beat, at + i * B, 0.2, (t) => f(noise(), 1500, 1).band * Math.exp(-t / 0.045), { ...L, gain: 0.11, pan: 0.1, send: 0.25 }); }
    for (const [o, g] of [[0.5, 1], [0.75, 0.4]]) { const f = svf(); put(beat, at + (i + o) * B, 0.12, (t) => f(noise(), 8000, 0.8).high * Math.exp(-t / 0.022), { ...L, gain: 0.03 * g, pan: o > 0.6 ? -0.3 : 0.3 }); }
  }
});

// Какие слои слышны: корзина и кухня живее, объяснения и возвраты тише.
const chapter = (t) => T.chapters.findLast((c) => t >= c.at);
const WANT = { start: [1, 1, 0, 0.8, 0], tables: [1, 0.9, 0.5, 0.9, 0.5], order: [1, 0.9, 0.7, 1, 0.8], special: [1, 0.8, 0.6, 0.9, 0.6], cart: [1, 0.9, 0.9, 1, 0.9], kitchen: [1, 0.8, 1, 1, 1], dish: [1, 1, 0.5, 0.9, 0.6], change: [1, 0.8, 0.3, 0.8, 0.3], move: [1, 0.9, 0.8, 1, 0.8], pay: [1, 1, 0.6, 0.9, 0.7], after: [1, 1, 0, 0.8, 0], finish: [1, 0.9, 0.8, 1, 0.8] };
const want = (t) => (t < cues.list ? [1, 0.8, 0.3, 0, 0] : t < T.opening ? [1, 1, 0.7, 0.8, 0.6] : t >= T.ending ? [1, 1, 0.7, 0.8, 0] : WANT[chapter(t).id]);

// ——— Звуки действий ———
const bus = () => { const b = [new Float32Array(N), new Float32Array(N)]; b.space = [new Float32Array(N), new Float32Array(N)]; return b; };
const fx = bus();
const whoosh = (mid, d, g, from = 260, to = 1900, pan = 0) => { const f = svf(), h = svf(); put(fx, mid - d * 0.62, d, (t) => { const x = t / d, a = Math.sin(Math.PI * x ** 1.35) ** 2; return h(f(noise(), from * (to / from) ** Math.sin(Math.PI * x ** 1.2), 0.9).band, 160, 0.7).high * a; }, { gain: 0.2 * g, pan, send: 0.3 }); };
const tap = (at, g = 1) => { const f = svf(); put(fx, at, 0.16, (t) => Math.sin(TAU * (190 + 240 * Math.exp(-t / 0.01)) * t) * env(t, 0.001, 0.022) + f(noise(), 3200, 1.4).band * 0.7 * Math.exp(-t / 0.004), { gain: 0.26 * g, send: 0.12 }); };
const chime = (at, list, g = 1) => list.forEach(([d, n]) => put(fx, at + d, 1.5, (t) => { const w = TAU * hz(n) * t; return (Math.sin(w) + 0.35 * Math.sin(w * 2.01) * Math.exp(-t / 0.12) + 0.16 * Math.sin(w * 5.4) * Math.exp(-t / 0.03)) * env(t, 0.003, 0.28); }, { gain: 0.12 * g, send: 0.45 }));
const pass = (start, d, g, p0, p1) => { const f = svf(), h = svf(); let ph = 0; const a0 = Math.round(start * R); for (let i = 0; i < d * R; i++) { const t = i / R, x = t / d; if (a0 + i < 0 || a0 + i >= N) continue; const a = Math.sin(Math.PI * Math.min(x * 1.05, 1)) ** 1.3, p = (p0 + (p1 - p0) * x + 1) * Math.PI / 4; ph += (62 + 46 * x) / R; const v = (h(f(noise(), 520 + 900 * a, 0.7).low, 90, 0.7).high * 0.9 + Math.sin(TAU * ph) * 0.22 + Math.sin(TAU * ph * 2) * 0.12) * a * g; fx[0][a0 + i] += v * Math.cos(p); fx[1][a0 + i] += v * Math.sin(p); } };
cues.taps.forEach((t) => tap(t));
for (const [a, b] of cues.drags) { tap(a, 0.6); whoosh((a + b) / 2 + 0.1, b - a + 0.25, 0.45, 400, 1700); tap(b, 0.8); chime(b + 0.05, [[0, 81]], 0.45); }
for (const [a, b] of cues.cards) { whoosh(a + 0.15, 0.7, 0.7, 260, 1700, -0.2); whoosh(b - 0.1, 0.75, 0.75, 240, 2100, 0.2); chime(a + 0.3, [[0, 74], [0.09, 78]], 0.5); }
for (const [name, at] of cues.events) {
  const what = name.split(':')[1];
  if (what === 'kitchen') chime(at + 0.12, [[0, 77], [0.13, 81], [0.26, 84]], 1);
  if (what === 'guestOrder') chime(at + 0.12, [[0, 84], [0.12, 81], [0.4, 84], [0.52, 81]], 0.8);
  if (what === 'reject') chime(at + 0.1, [[0, 69], [0.16, 64]], 0.9);
  if (what === 'printed') chime(at + 0.15, [[0, 77], [0.1, 84]], 0.8);
  if (what === 'setNetwork') chime(at + 0.2, [[0, 65], [0.16, 60]], 0.7); if (what === 'setNetwork1') chime(at + 0.4, [[0, 72], [0.1, 77], [0.2, 81]], 0.8);
}
// Оплата принята и смена завершена.
for (const [clip, touch, wait] of [['pay', 'done', 0.7], ['cash', 'take', 0.7], ['mixed', 'done', 0.7], ['finish', 'end', 0.6]]) chime(cues.named.find(([n]) => n === `${clip}:${touch}`)[1] + wait, [[0, 72], [0.1, 77], [0.2, 81], [0.3, 84]], 0.8);
for (const at of cues.logo) { whoosh(at + 0.1, 0.8, 0.6, 200, 1300); chime(at + 0.12, [[0, 65], [0.02, 72]], 0.7); whoosh(at + 0.95, 0.8, 0.6, 300, 2100, 0.2); chime(at + 1.1, [[0, 77], [0.06, 81], [0.12, 84]], 0.7); }

// ——— Комната ———
function room([xl, xr], n, wrap) {
  const Dl = [1553, 1877, 2203, 2531, 2857, 3181, 3511, 3907].map((x) => Math.round(x * 1.09)), lines = Dl.map((x) => new Float32Array(x)), at = Dl.map(() => 0), damp = Dl.map(() => 0), y = [new Float32Array(n), new Float32Array(n)], v = new Float32Array(8), back = Dl.map((x) => 10 ** ((-3 * x) / R / 1.7));
  for (let pass_ = wrap ? 0 : 1; pass_ < 2; pass_++) for (let i = 0; i < n; i++) {
    let sum = 0; for (let k = 0; k < 8; k++) { damp[k] += (lines[k][at[k]] - damp[k]) * 0.42; v[k] = damp[k] * back[k]; sum += v[k]; }
    for (let k = 0; k < 8; k++) { lines[k][at[k]] = v[k] - sum / 4 + (k % 2 ? xr[i] : xl[i]) * 0.4; at[k] = (at[k] + 1) % Dl[k]; }
    y[0][i] = v[0] - v[2] + v[4] - v[6]; y[1][i] = v[1] - v[3] + v[5] - v[7];
  }
  return y;
}
const LAYERS = [pads, keys, run, low, beat].map((l) => { const w = room(l.space, LOOP, true); for (const c of [0, 1]) for (let i = 0; i < LOOP; i++) l[c][i] += w[c][i] * 0.8; return l; });
const wet = room(fx.space, N);

// ——— Голос: каждая фраза на своё место, одной громкости ———
const voice = new Float32Array(N), run_ = promisify(execFile), spans = [];
const raw = !SPOKEN ? [] : await Promise.all(T.beats.map(async (b) => { const { stdout } = await run_(ffmpeg.path, ['-v', 'error', '-i', path.join(VOICE, `${b.id}.mp3`), '-af', `aresample=${R},atempo=${TEMPO}`, '-f', 'f32le', '-ac', '1', '-'], { maxBuffer: 1 << 28, encoding: 'buffer' }); return new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + stdout.byteLength)); }));
const loudness = (x) => { let peak = 0; for (const v of x) peak = Math.max(peak, Math.abs(v)); let e = 0, k = 0; for (const v of x) if (Math.abs(v) > peak * 0.06) { e += v * v; k++; } return Math.sqrt(e / k); };
if (SPOKEN) T.beats.forEach((b, n) => { const x = raw[n], g = 0.12 / loudness(x), d0 = Math.round(b.at * R); spans.push([b.id, d0, Math.min(d0 + x.length, N)]); for (let i = 0; i < x.length && d0 + i < N; i++) voice[d0 + i] += x[i] * g * clamp(Math.min(i, x.length - i) / (0.01 * R)); });
{ const cut = svf(), air = svf(); let level = 0, gate = 0, c = 1; for (let i = 0; i < N; i++) { const h = cut(voice[i], 75, 0.7).high, x = (h + air(h, 4200, 0.7).high * 0.2) / 0.12; level = Math.max(Math.abs(x), level * Math.exp(-1 / (R * 0.09))); const over = Math.max(20 * Math.log10(Math.max(level, 1e-6)) - 2, 0), w = 10 ** ((-over * 0.55) / 20); c += (w - c) * (w < c ? 0.004 : 0.0004); const open = level > 0.1 ? 1 : 0.3; gate += (open - gate) * (open > gate ? 0.02 : 0.0003); voice[i] = x * c * gate * 0.2; } }
const speak = new Float32Array(N); { let level = 0, hold = 0; const ahead = Math.round(0.12 * R); for (let i = 0; i < N; i++) { const on = Math.abs(voice[Math.min(i + ahead, N - 1)]) > 0.02; hold = on ? Math.round(0.45 * R) : Math.max(hold - 1, 0); const w = hold > 0 ? 1 : 0; level += (w - level) * (w > level ? 1 / (0.07 * R) : 1 / (0.45 * R)); speak[i] = level; } }

// ——— Сведение ———
const mix = [new Float32Array(N), new Float32Array(N)], gains = want(0).slice(), slow = 1 / (0.7 * R); let under = new Float32Array(N), aim = gains;
for (let i = 0; i < N; i++) {
  const t = i / R; if (i % 480 === 0) aim = want(t); for (let k = 0; k < 5; k++) gains[k] += (aim[k] - gains[k]) * slow;
  const j = i % LOOP, inn = clamp(t / 0.8), end = t > length - 2.2 ? Math.max((length - 0.1 - t) / 2.1, 0) ** 1.3 : 1, duck = 1 - speak[i] * 0.72, hush = 1 - speak[i] * 0.5;
  for (const c of [0, 1]) { let m = 0; for (let k = 0; k < 5; k++) m += LAYERS[k][c][j] * gains[k]; const u = (m * (SPOKEN ? 0.8 : 1.25) * duck * inn + (fx[c][i] + wet[c][i] * 0.8) * hush) * end; mix[c][i] = u + voice[i]; under[i] += u * u / 2; }
}
const db = (x) => 20 * Math.log10(Math.max(x, 1e-9)), list = [];
for (const [id, a, b] of spans) { let v = 0, u = 0, n = 0; for (let i = a; i < b; i++) if (Math.abs(voice[i]) > 0.02) { v += voice[i] ** 2; u += under[i]; n++; } list.push([id, db(Math.sqrt(v / n)), db(Math.sqrt(v / n)) - db(Math.sqrt(u / n))]); }
if (SPOKEN) console.log('громкость фраз, дБ:', Math.min(...list.map((x) => x[1])).toFixed(1), '…', Math.max(...list.map((x) => x[1])).toFixed(1), '; голос выше фона, дБ:', list.sort((x, y) => x[2] - y[2]).slice(0, 5).map((x) => `${x[0]} ${x[2].toFixed(1)}`).join(', '), '…', list.at(-1)[2].toFixed(1));

for (const c of [0, 1]) { const f = svf(); for (let i = 0; i < N; i++) mix[c][i] = f(mix[c][i], 28, 0.7).high; }
const LOUD = +loud, CEIL = 0.64, look = Math.round(0.004 * R), need = new Float32Array(N);
for (let i = 0; i < N; i++) { const p = Math.max(Math.abs(mix[0][i]), Math.abs(mix[1][i])) * LOUD; need[i] = p > CEIL ? CEIL / p : 1; }
let g = 1, hit = 0; const pcm = Buffer.alloc(N * 4);
for (let i = 0; i < N; i++) { let w = 1; for (let j = i; j < Math.min(i + look, N); j++) if (need[j] < w) w = need[j]; g += (w - g) * (w < g ? 0.03 : 0.0002); if (g < 0.98) hit++; for (const c of [0, 1]) pcm.writeInt16LE(Math.round(clamp(mix[c][i] * LOUD * g, -0.97, 0.97) * 32767), i * 4 + c * 2); }
const head = Buffer.alloc(44); head.write('RIFF', 0); head.writeUInt32LE(36 + pcm.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(2, 22); head.writeUInt32LE(R, 24); head.writeUInt32LE(R * 4, 28); head.writeUInt16LE(4, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(pcm.length, 40);
fs.writeFileSync(out, Buffer.concat([head, pcm]));
console.log('звук', (N / R).toFixed(2), 'с; ограничитель работал', ((hit / N) * 100).toFixed(1) + '%');
