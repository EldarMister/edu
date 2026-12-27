// Ищет в готовом ролике кадры-вспышки (кадр не похож на обоих соседей) и рывки (скачок вдвое больше соседних):  node lib/jerks.mjs ролик.mp4 [кадров в секунду]
import { spawn } from 'node:child_process';
import ffmpeg from '@ffmpeg-installer/ffmpeg';
const FPS = +(process.argv[3] ?? 60), W = 270, H = 270, F = W * H; const p = spawn(ffmpeg.path, ['-v', 'error', '-i', process.argv[2], '-vf', `scale=${W}:${H}`, '-pix_fmt', 'gray', '-f', 'rawvideo', '-']);
let rest = Buffer.alloc(0); const last = []; const step = [], flash = [];
const diff = (a, b) => { let s = 0; for (let i = 0; i < F; i++) s += Math.abs(a[i] - b[i]); return s / F; };
p.stdout.on('data', (d) => { rest = Buffer.concat([rest, d]); while (rest.length >= F) { last.push(Buffer.from(rest.subarray(0, F))); rest = rest.subarray(F); if (last.length > 3) last.shift(); const n = last.length; if (n > 1) step.push(diff(last[n - 2], last[n - 1])); if (n > 2) flash.push(step.at(-1) + step.at(-2) - diff(last[0], last[2])); } });
p.on('close', () => {
  const at = (i) => (i / FPS).toFixed(3);
  console.log('кадров', step.length + 1);
  console.log('вспышки:', flash.map((v, i) => [v, i + 1]).filter(([v]) => v > 1.6).sort((a, b) => b[0] - a[0]).slice(0, 14).map(([v, i]) => `${at(i)} (${v.toFixed(1)})`).join(', ') || 'нет');
  console.log('рывки:', step.map((v, i) => [v / (0.6 + Math.max(step[i - 1] ?? 0, step[i + 1] ?? 0)), i + 1, v]).filter(([r, , v]) => r > 1.7 && v > 1.2).map(([r, i, v]) => `${at(i)} (×${r.toFixed(1)}, ${v.toFixed(1)})`).join(', ') || 'нет');
  let still = 0, worst = 0, where = 0; step.forEach((v, i) => { still = v < 0.004 ? still + 1 : 0; if (still > worst) { worst = still; where = i; } }); console.log('самая долгая неподвижность:', (worst / FPS).toFixed(2), 'с у', at(where));
});
