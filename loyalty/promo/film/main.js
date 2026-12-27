// Страница сборки: грузит кадры съёмки, рисует ролик и отдаёт готовые кадры в render.mjs.
import { engine } from './engine.js';
import { film } from './film.js';

const q = new URLSearchParams(location.search);
const W = +q.get('w'), H = +q.get('h');

window.start = async () => {
  await Promise.all(['600 40px Title', '500 18px Title', '400 15px Title'].flatMap((f) => [document.fonts.load(f, 'Маанай'), document.fonts.load(f, 'Mood')]));
  const e = engine(document.getElementById('c'), W, H);
  const clips = {};
  for (const name of ['sign', 'home', 'paid', 'purchase', 'bar', 'barDark', 'dark', 'ky']) {
    const r = await fetch(`/shots/${name}/clip.json`); if (!/json/.test(r.headers.get('content-type'))) continue;
    clips[name] = { ...(await r.json()), };
  }
  // Два экрана: обычно виден один, второй нужен для смены кадра, темы и языка.
  clips.slot = { a: e.texture(), b: e.texture() }; const shown = {};
  const picture = async (url) => { const s = e.texture(); s.fill(await createImageBitmap(await (await fetch(url)).blob())); return s; };
  const logo = await picture('/assets/maanai-mood-1024.png');
  const icon = { bitmap: await createImageBitmap(await (await fetch('/assets/ordo-icon.png')).blob()) };
  const drawn = (w, h, draw) => { const c = new OffscreenCanvas(w, h); draw(c.getContext('2d')); const s = e.texture(); s.fill(c); return Object.assign(s, { w, h }); };
  const show = film({ clips, logo, icon, drawn, W, H, layout: q.get('layout') ?? 'tall' });
  window.length = show.length; window.cues = show.cues;

  const cache = new Map();
  const load = (url) => {
    if (!cache.has(url)) { cache.set(url, fetch(url).then((r) => r.blob()).then((b) => createImageBitmap(b))); if (cache.size > 24) { const [k, v] = cache.entries().next().value; cache.delete(k); void v.then((i) => i.close()); } }
    return cache.get(url);
  };
  const need = async (t) => { for (const [slot, name, file] of show.files(t)) { const url = `/shots/${name}/${file}`; if (shown[slot] === url) continue; clips.slot[slot].fill(await load(url)); shown[slot] = url; } };
  window.paint = async (t, samples, fps, seed) => { await need(t); const many = Math.round(Math.min(Math.max(samples, show.speed(t, 0.6 / fps) / 0.6), 96)); e.frame(show.scene, t, { samples: many, fps, seed, shutter: 0.6 }); };

  /** Кадры уходят в node по одному: следующий рисуется, пока предыдущий кодируется. */
  window.run = (port, from, count, fps, samples) => new Promise((done, fail) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`); ws.binaryType = 'arraybuffer';
    let i = 0; let room = 2; let busy = false;
    const go = async () => {
      if (busy) return; busy = true;
      while (room > 0 && i < count) {
        const t = from + i / fps;
        for (const [, name, file] of show.files(t + 1 / fps)) void load(`/shots/${name}/${file}`);
        await paint(t, samples, fps, i); ws.send(e.pixels()); i++; room--;
      }
      busy = false; if (i >= count) { ws.send('end'); done(i); }
    };
    ws.onopen = go; ws.onmessage = () => { room++; void go(); }; ws.onerror = () => fail(new Error('связь'));
  });
  return { length: show.length, clips: Object.keys(clips).filter((n) => n !== 'slot'), cues: show.cues };
};
