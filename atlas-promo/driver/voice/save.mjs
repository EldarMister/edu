// Сохраняет записанные фразы: node driver/voice/save.mjs ответ1.txt ответ2.txt  — mp3 по id фразы и words.json (когда звучит каждое слово).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import ffmpeg from '@ffmpeg-installer/ffmpeg';
import { BEATS } from '../film/plan.mjs';
const HERE = import.meta.dirname, file = path.join(HERE, 'words.json'), words = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
const found = process.argv.slice(2).flatMap((f) => JSON.parse(fs.readFileSync(f, 'utf8')).media);
await Promise.all(found.map(async (m) => {
  const beat = BEATS.find((b) => b.say === m.prompt); if (!beat) { console.log('лишняя запись:', m.prompt); return; }
  const r = await fetch(m.master_url); if (!r.ok) throw new Error(`${beat.id}: ${r.status}`);
  fs.writeFileSync(path.join(HERE, `${beat.id}.mp3`), Buffer.from(await r.arrayBuffer()));
  words[beat.id] = m.words.map((w) => [w.text, w.start, w.end]);
}));
fs.writeFileSync(file, JSON.stringify(words));
let sum = 0;
for (const b of BEATS) {
  const f = path.join(HERE, `${b.id}.mp3`); if (!fs.existsSync(f)) { console.log('НЕТ', b.id); continue; }
  const raw = execFileSync(ffmpeg.path, ['-v', 'error', '-i', f, '-f', 'f32le', '-ac', '1', '-ar', '16000', '-'], { maxBuffer: 1 << 28 }), a = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4);
  let e = 0, n = 0, peak = 0, first = -1, last = 0; for (let i = 0; i < a.length; i++) { const v = Math.abs(a[i]); peak = Math.max(peak, v); if (v > .015) { e += v * v; n++; if (first < 0) first = i; last = i; } }
  const text = (words[b.id] ?? []).map((w) => w[0]).join(' '), same = text.replace(/\s+/g, '') === b.say.replace(/\s+/g, ''), long = a.length / 16000; sum += long;
  console.log(b.id.padEnd(10), long.toFixed(2), 'с, речь', (first / 16000).toFixed(2), '–', (last / 16000).toFixed(2), `${(b.say.length / long).toFixed(1)} зн/с, громкость ${(20 * Math.log10(Math.sqrt(e / n))).toFixed(1)}, пик ${(20 * Math.log10(peak)).toFixed(1)}`, same ? '' : `СЛОВА НЕ СОВПАЛИ: ${text}`);
}
console.log('всего', sum.toFixed(1), 'с');
