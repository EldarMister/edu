// Страница сборки: грузит кадры съёмки, рисует ролик и отдаёт готовые кадры в render.mjs.
import { engine } from './engine.js';
import { film } from './film.js';

const q = new URLSearchParams(location.search);
const W = +q.get('w'), H = +q.get('h');

window.start = async () => {
  await Promise.all(['600 40px Title'].flatMap((f) => [document.fonts.load(f, 'Такси'), document.fonts.load(f, 'Atlas')]));
  const e = engine(document.getElementById('c'), W, H);
  const clips = { takes: [] };
  // Съёмка сделана кусками; время кадра во всех одно и то же — время ролика.
  for (const name of ['take-1', 'take-14']) { const r = await fetch(`/shots/${name}/clip.json`); if (/json/.test(r.headers.get('content-type'))) clips.takes.push({ name, ...(await r.json()) }); }
  // Два экрана: обычно виден один, второй нужен для смены кадра, темы и языка.
  clips.slot = { a: e.texture(), b: e.texture() }; const shown = {};
  const picture = async (url) => { const s = e.texture(); s.fill(await createImageBitmap(await (await fetch(url)).blob())); return s; };
  const pictures = { taxi: await picture('/assets/service-taxi.webp'), word: await vector('/assets/atlas-logo-white.svg', 2012, 414), mark: await vector('/assets/atlas-mark-white.svg', 1034, 768) };
  // Знак рисуется из вектора, поэтому резкий на любой крупности.
  async function vector(url, w, h) { const i = new Image(); i.src = url; await i.decode(); const c = new OffscreenCanvas(w, h); c.getContext('2d').drawImage(i, 0, 0, w, h); const s = e.texture(); s.fill(c); return s; }
  const drawn = (w, h, draw) => { const c = new OffscreenCanvas(w, h); draw(c.getContext('2d')); const s = e.texture(); s.fill(c); return Object.assign(s, { w, h }); };
  const show = film({ clips, pictures, drawn, W, H, layout: q.get('layout') ?? 'tall' });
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
  return { length: show.length, clips: clips.takes.map((n) => n.name), cues: show.cues };
};
