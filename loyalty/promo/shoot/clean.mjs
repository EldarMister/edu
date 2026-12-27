// После съёмки: node shoot/clean.mjs <папка>
// В веб-сборке крестик поля «День рождения» ещё 0,1 с виден поверх экрана уведомлений (на телефоне его там нет).
// Это место берётся из кадра, где крестика уже нет.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const dir = path.join(process.argv[2], 'shots/sign');
const { frames, cues } = JSON.parse(fs.readFileSync(path.join(dir, 'clip.json')));
const at = (ms) => frames.filter((f) => f.t <= cues.born + ms + 0.01).at(-1).file;
const box = { left: 332 * 3, top: 387 * 3, width: 34 * 3, height: 34 * 3 };
const clean = await sharp(path.join(dir, at(5400))).extract(box).toBuffer();
const dirty = [...new Set(frames.filter((f) => f.t > cues.born + 5175 && f.t < cues.born + 5320).map((f) => f.file))];
for (const file of dirty) { const p = path.join(dir, file); fs.writeFileSync(p, await sharp(fs.readFileSync(p)).composite([{ input: clean, left: box.left, top: box.top }]).jpeg({ quality: 95 }).toBuffer()); }
console.log('исправлено кадров:', dirty.length, dirty[0], '…', dirty.at(-1));
