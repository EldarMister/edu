// Снимает настоящие экраны приложения кадр за кадром по своим часам (clock.js).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openChrome } from '../lib/chrome.mjs';

export const SCREEN = { width: 390, height: 844, top: 48, bottom: 24 };
const HERE = path.dirname(fileURLToPath(import.meta.url));

/** Где что лежит на экране. Прямоугольники пишутся к каждому кадру: по ним ролик поднимает части экрана над телефоном. */
const MARKS = `(() => {
  const seen = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && b.bottom > 0 && b.top < innerHeight && b.right > 0 && b.left < innerWidth; };
  window.__find = (sel, text, last) => { const l = [...document.querySelectorAll(sel)].filter(seen).filter((e) => { const s = e.getAttribute('aria-label') || e.textContent; return text == null || (text.startsWith('=') ? s === text.slice(1) : s.startsWith(text)); }); return last ? l[l.length - 1] : l[0]; };
  window.__marks = (list) => { const o = {}; for (const [k, [sel, text, up = 0, last]] of Object.entries(list)) { let e = __find(sel, text, last); for (let i = 0; e && i < up; i++) e = e.parentElement; if (e) { const b = e.getBoundingClientRect(); o[k] = [b.left, b.top, b.width, b.height].map((x) => Math.round(x * 100) / 100); } } return o; };
})()`;

export async function shooter({ name, out, url, port, theme = 'light', before = '', scale = 3, fps = 60, start, css = '' }) {
  const dir = path.join(out, name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const page = await openChrome({ profile: path.join(out, `profile-${port}`), port, size: [SCREEN.width, SCREEN.height], args: ['--force_high_performance_gpu', '--enable-gpu-rasterization'] });
  const { send, run } = page;
  await send('Emulation.setDeviceMetricsOverride', { width: SCREEN.width, height: SCREEN.height, deviceScaleFactor: scale, mobile: true });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await send('Emulation.setSafeAreaInsetsOverride', { insets: { top: SCREEN.top, bottom: SCREEN.bottom } });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `${start ? `window.__START=${JSON.stringify(start)};` : ''}${fs.readFileSync(path.join(HERE, 'clock.js'), 'utf8')};${MARKS};${before}`,
  });
  await send('Page.navigate', { url });

  const frames = [];
  const taps = [];
  const files = new Map();
  let marks = {};
  let shown = 0;
  /** Время ролика этой съёмки: идёт только по записанным кадрам. */
  let film = 0;
  let slow = 0;
  let owed = 0;
  let step = 1000 / fps;
  const each = [];
  const tick = async (ms) => {
    for (const f of each) await f();
    await run(`__tick(${ms})`);
    if (!(await run(`__map(${api.mapWait})`))) slow++;
  };
  const shot = async () => {
    const [{ data }, at] = [await send('Page.captureScreenshot', { format: 'jpeg', quality: 97 }), await run(`__marks(${JSON.stringify(marks)})`)];
    const png = Buffer.from(data, 'base64');
    const hash = crypto.createHash('md5').update(png).digest('hex');
    if (!files.has(hash)) { const file = `${String(++shown).padStart(5, '0')}.jpg`; fs.writeFileSync(path.join(dir, file), png); files.set(hash, file); }
    frames.push({ t: Math.round(film * 1000) / 1000, file: files.get(hash), marks: at });
  };
  const rect = async (sel, text, last = false) => {
    const r = await run(`(() => { const e = __find(${JSON.stringify(sel)}, ${JSON.stringify(text ?? null)}, ${last}); if (!e) return null; const b = e.getBoundingClientRect(); return [b.left, b.top, b.width, b.height]; })()`);
    if (!r) throw new Error(`Нет на экране: ${sel} ${text}. Есть: ${(await run('document.body.innerText')).replace(/\s+/g, ' ').slice(0, 300)}`);
    return r;
  };
  const touch = (type, x, y) => send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });

  const api = {
    /** Что записывать: остальное проживается быстро, без снимков. */
    window: [0, Infinity],
    /** Сколько ждать кусочки карты, мс: без сети они не придут вовсе. */
    mapWait: 2500,
    run, rect,
    set marks(m) { marks = m; },
    addMarks(m) { marks = { ...marks, ...m }; },
    setFps(f) { step = 1000 / f; },
    /** Скрыть служебное: только на странице съёмки. */
    css: (text) => run(`(() => { const s = document.createElement('style'); s.textContent = ${JSON.stringify(text)}; document.head.append(s); })()`),
    /** Прожить время без записи. */
    async skip(ms, by = 1000 / 30) { for (let t = 0; t < ms; t += by) await tick(by); },
    /** Прожить и записать. */
    async film(ms, eachFrame, rate = 1) {
      const n = Math.round(ms / step);
      if (api.began === undefined) api.began = (await run('__now()')) - film;
      for (let i = 0; i < n; i++) {
        if (eachFrame) await eachFrame((i + 1) / n);
        if (film >= api.window[1]) throw Object.assign(new Error('снято'), { enough: true });
        const pace = typeof rate === 'function' ? rate((i + 0.5) / n) : rate;
        if (film >= api.window[0] && film < api.window[1]) { await tick(step * pace); await shot(); } else { owed += step * pace; if (owed >= 33 || i === n - 1) { await tick(owed); owed = 0; } }
        film += step;
      }
    },
    get now() { return film; },
    async tap(sel, text, { hold = 80, name: label, record = true, last, dx = 0 } = {}) {
      const [x, y, w, h] = await rect(sel, text, last);
      const at = [x + w / 2 + dx, y + h / 2]; // dx: край кнопки, спрятанной за экран
      taps.push({ t: film, x: at[0], y: at[1], name: label ?? text, hold });
      await touch('touchStart', ...at);
      await (record ? api.film(hold) : api.skip(hold));
      await touch('touchEnd');
    },
    touch,
    note(name, x, y) { taps.push({ t: film, x, y, name }); },
    async type(text, gap = 75) {
      for (const c of text) { await send('Input.insertText', { text: c }); await api.film(gap); }
    },
    async still(file) { const { data } = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(file, Buffer.from(data, 'base64')); },
    async done() {
      const played = await run('__played');
      fs.writeFileSync(path.join(dir, 'clip.json'), JSON.stringify({ name, screen: SCREEN, scale, length: film, frames, taps, played: played.map((t) => t - (api.began ?? 0)), cues: api.cues, start, drags: api.drags }));
      const { errors } = page;
      page.close();
      console.log(`${name}: ${frames.length} кадров, ${shown} разных, ${(film / 1000).toFixed(2)} с; касания: ${taps.map((t) => `${t.name} ${Math.round(t.t)}`).join(', ')}`);
      if (slow) console.log('кадров, где карта не дождалась кусочков:', slow);
      if (errors.length) console.log('ошибки страницы:', errors.slice(0, 5));
    },
    cues: {}, drags: [],
    cue(n) { api.cues[n] = film; },
    close: page.close, errors: page.errors,
  };
  if (css) await api.css(css);
  return api;
}
