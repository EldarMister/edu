// Пока голос не записан: когда прозвучало бы каждое слово, по темпу того же диктора в обучении водителей. Запись потом заменит эти времена (save.mjs).
//   node voice/estimate.mjs
import fs from 'node:fs';
import path from 'node:path';
import { BEATS as DONE } from '../../atlas-promo/driver/film/plan.mjs';
import { BEATS } from '../film/plan.mjs';
import { timeline } from '../film/time.mjs';
const HERE = import.meta.dirname, real = JSON.parse(fs.readFileSync(path.join(HERE, '../../atlas-promo/driver/voice/words.json'), 'utf8'));
// Слово длится a + b·букв, после него пауза по знаку: все числа — средние из записанных 39 фраз.
let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0; const rest = { '': [], ',': [], '.': [] };
const kind = (w) => (/[.!?:]»?$/.test(w) ? '.' : /[,;]»?$/.test(w) ? ',' : ''), letters = (w) => w.replace(/[^\p{L}\d]/gu, '').length;
for (const { id } of DONE) real[id].forEach(([w, a, z], i, l) => { const x = letters(w), y = z - a; n++; sx += x; sy += y; sxx += x * x; sxy += x * y; if (l[i + 1]) rest[kind(w)].push(l[i + 1][1] - z); });
const b = (n * sxy - sx * sy) / (n * sxx - sx * sx), a = (sy - b * sx) / n, mean = (l) => l.reduce((s, v) => s + v, 0) / l.length, gap = Object.fromEntries(Object.entries(rest).map(([k, l]) => [k, mean(l)]));
const file = path.join(HERE, 'words.json'), words = {};
for (const { id, say } of BEATS) { let t = 0.05; words[id] = say.split(' ').map((w) => { const from = t, to = t + a + b * letters(w); t = to + gap[kind(w)]; return [w, +from.toFixed(3), +to.toFixed(3)]; }); }
fs.writeFileSync(file, JSON.stringify(words));
const T = timeline(words), chars = BEATS.reduce((s, x) => s + x.say.length, 0);
console.log(`слово ${a.toFixed(3)} + ${b.toFixed(3)}·букв, паузы`, Object.entries(gap).map(([k, v]) => `«${k}» ${v.toFixed(2)}`).join(' '), `| фраз ${BEATS.length}, знаков ${chars}, ролик ${Math.floor(T.length / 60)}:${String(Math.round(T.length % 60)).padStart(2, '0')}`);
const check = Object.fromEntries(DONE.map(({ id, say }) => { let t = 0.05; for (const w of say.split(' ')) t += a + b * letters(w) + gap[kind(w)]; return [id, t / real[id].at(-1)[2]]; })); console.log('проверка на записанных: от', Math.min(...Object.values(check)).toFixed(2), 'до', Math.max(...Object.values(check)).toFixed(2));
