// Находит в съёмке места, где приложение меняет экран за один кадр; монтаж там коротко растворяет старый экран в новом.
//   node film/jumps.mjs <папка>   →  <папка>/shots/jumps.json  { съёмка: { cuts: [мс, …], light: [[мс, светлые ли значки телефона], …] } }
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { CLIPS } from './time.mjs';

const dir = path.join(process.argv[2], 'shots'), out = {};
const sharp = createRequire(path.join(import.meta.dirname, '../../atlas-promo/package.json'))('sharp');
sharp.concurrency(1);
const small = (file) => sharp(file).resize(98, 212, { fit: 'fill' }).greyscale().raw().toBuffer();
async function look({ name }) {
  const tone = []; let light = null;
  const { frames } = JSON.parse(fs.readFileSync(path.join(dir, name, 'clip.json'), 'utf8')), d = [0]; let last = null, shown = null;
  for (const f of frames) { const x = f.file === shown ? last : await small(path.join(dir, name, f.file)); if (last) { let s = 0; if (x !== last) for (let i = 0; i < x.length; i++) s += Math.abs(x[i] - last[i]); d.push(s / x.length); } if (x !== last || light === null) { let sum = 0; for (let i = 0; i < 98 * 11; i++) sum += x[i]; const now = sum / (98 * 11) < 170; if (now !== light) { tone.push([Math.round(f.t), now]); light = now; } } last = x; shown = f.file; }
  out[name] = { light: tone, cuts: frames.map((f, i) => [f.t, d[i], Math.max(d[i - 1] ?? 0, d[i + 1] ?? 0)]).filter(([, v, near]) => v > 5 && v > near * 2.5).map(([t]) => Math.round(t * 10) / 10) };
}
const queue = [...CLIPS]; await Promise.all([1, 2, 3, 4].map(async () => { while (queue.length) await look(queue.shift()); }));
fs.writeFileSync(path.join(dir, 'jumps.json'), JSON.stringify(out)); console.log(JSON.stringify(out));
