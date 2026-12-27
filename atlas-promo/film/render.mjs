// Сборка ролика. Целиком:  node film/render.mjs <папка> видео out.mp4 [--from 0 --to 10 --fps 60 --samples 24 --k 1 --layout tall --crf 16]
// Проба:                   node film/render.mjs <папка> кадры лист.png 0.5,1.2,3 [--k 0.4 --cols 6]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ffmpeg from '@ffmpeg-installer/ffmpeg';
import sharp from 'sharp';
import { WebSocketServer } from 'ws';
import { openChrome, serve } from '../lib/chrome.mjs';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const [S, what, out, ...rest] = process.argv.slice(2);
const opt = (n, d) => { const i = rest.indexOf(`--${n}`); return i < 0 ? d : rest[i + 1]; };
const layout = opt('layout', 'tall'); const k = +opt('k', 1);
const [W, H] = (layout === 'tall' ? [1080, 1920] : [1920, 1080]).map((x) => Math.round((x * k) / 2) * 2);
const port = +opt('port', 8300);
const lesson = rest.includes('--lesson'); // обучение водителей: driver/film и съёмки shots-driver
const project = opt('project'); // другой ролик на той же сборке: его папка с film, voice, assets (обучение официантов — ../waiter-promo)
const ROOT = project ? path.resolve(project) : null, SHOTS = path.join(S, lesson ? 'shots-driver' : 'shots');
const server = await serve(ROOT ? { '/': path.join(ROOT, 'film'), '/film/': path.join(HERE, 'film'), '/lesson/': path.join(ROOT, 'film'), '/voice/': path.join(ROOT, 'voice'), '/shots/': SHOTS, '/assets/': path.join(ROOT, 'assets') } : { '/': path.join(HERE, lesson ? 'driver/film' : 'film'), '/film/': path.join(HERE, 'film'), '/lesson/': path.join(HERE, 'driver/film'), '/voice/': path.join(HERE, 'driver/voice'), '/shots/': SHOTS, '/assets/': path.join(HERE, 'assets') }, port);
const page = await openChrome({ profile: path.join(S, `film-${port}`), port: port + 1000, args: ['--force_high_performance_gpu', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
try {
  await page.send('Page.navigate', { url: `http://127.0.0.1:${port}/?w=${W}&h=${H}&layout=${layout}${rest.includes('--captions') ? '&captions=1' : ''}` });
  for (let i = 0; i < 50 && !(await page.run('!!window.start')); i++) await new Promise((r) => setTimeout(r, 100));
  const info = await page.run('start()');
  const fps = +opt('fps', 60); const samples = +opt('samples', what === 'видео' ? 24 : 12);
  if (what === 'кадры') {
    const times = rest[0].split(',').map(Number); const cols = +opt('cols', 6); const parts = [];
    for (const [i, t] of times.entries()) {
      await page.run(`paint(${t}, ${samples}, ${fps}, ${i})`);
      const b64 = await page.run(`document.getElementById('c').toDataURL('image/png').split(',')[1]`);
      const at = { left: (i % cols) * (W + 6), top: Math.floor(i / cols) * (H + 6) };
      parts.push({ input: Buffer.from(b64, 'base64'), ...at });
      parts.push({ input: Buffer.from(`<svg width="90" height="24"><rect width="58" height="20" fill="#000" opacity=".6"/><text x="4" y="15" font-size="14" fill="#ff5" font-family="sans-serif">${t.toFixed(2)}</text></svg>`), ...at });
    }
    await sharp({ create: { width: cols * (W + 6), height: Math.ceil(times.length / cols) * (H + 6), channels: 3, background: '#555' } }).composite(parts).png().toFile(out);
    if (info.lost) console.log('выделения без места:', info.lost.join(' ') || 'нет таких'); console.log('длина', info.length, 'клипы', info.clips.join(' '), W, H);
  } else {
    const from = +opt('from', 0); const to = Math.min(+opt('to', info.length), info.length); const count = Math.round((to - from) * fps);
    const enc = spawn(ffmpeg.path, ['-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(fps), '-i', '-', '-vf', 'vflip,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
      '-c:v', 'libx264', '-preset', opt('preset', 'medium'), '-crf', opt('crf', '16'), '-threads', opt('threads', '5'), '-profile:v', 'high', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });
    const wss = new WebSocketServer({ port: port + 500, host: '127.0.0.1', maxPayload: 1 << 28 }); const began = Date.now(); let n = 0;
    const finished = new Promise((r) => enc.on('close', r));
    wss.on('connection', (ws) => ws.on('message', (d, binary) => {
      if (!binary) { enc.stdin.end(); return; }
      n++; if (n % 300 === 0) console.log(n, '/', count, Math.round((Date.now() - began) / n), 'мс на кадр');
      enc.stdin.write(d, () => ws.send('ok'));
    }));
    await page.run(`run(${port + 500}, ${from}, ${count}, ${fps}, ${samples})`); await finished;
    console.log(path.basename(out), n, 'кадров,', Math.round((Date.now() - began) / 1000), 'с');
  }
  fs.writeFileSync(path.join(S, `cues-${lesson ? 'driver-' : ''}${project ? `${path.basename(ROOT)}-` : ''}${layout}.json`), JSON.stringify(info));
} catch (e) { console.log('ОШИБКА', e.message); process.exitCode = 1; }
if (page.errors.length) console.log(page.errors.slice(0, 5));
page.close(); server.close(); process.exit();
