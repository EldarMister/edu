// Страница сборки обучения: грузит съёмки по одной, рисует ролик и отдаёт готовые кадры в film/render.mjs.
import { engine } from '/film/engine.js';
import { film } from './film.js';
import { CLIPS } from './time.mjs';

const q = new URLSearchParams(location.search);
const W = +q.get('w'), H = +q.get('h');

window.start = async () => {
  await Promise.all(['Такси', 'Atlas', '0123456789:'].map((x) => document.fonts.load('600 40px Title', x)));
  const e = engine(document.getElementById('c'), W, H);
  const json = async (url) => { const r = await fetch(url); return /json/.test(r.headers.get('content-type')) ? r.json() : null; };
  const takes = {}, missing = [];
  await Promise.all(CLIPS.map(async ({ name }) => { const t = await json(`/shots/${name}/clip.json`); if (t) takes[name] = t; else missing.push(name); }));
  if (missing.length) throw new Error(`Нет съёмок: ${missing.join(', ')}`);
  const words = await json('/voice/words.json'), jumps = await json('/shots/jumps.json');
  if (!jumps) throw new Error('Нет jumps.json: node driver/film/jumps.mjs <папка>');
  const slot = { a: e.texture(), b: e.texture() }, shown = {};
  const picture = async (url) => { const s = e.texture(); s.fill(await createImageBitmap(await (await fetch(url)).blob())); return s; };
  const vector = async (url, w, h) => { const i = new Image(); i.src = url; await i.decode(); const c = new OffscreenCanvas(w, h); c.getContext('2d').drawImage(i, 0, 0, w, h); const s = e.texture(); s.fill(c); return s; };
  const pictures = { taxi: await picture('/assets/service-taxi.webp'), word: await vector('/assets/atlas-logo-white.svg', 2012, 414) };
  const drawn = (w, h, draw) => { const c = new OffscreenCanvas(w, h); draw(c.getContext('2d')); const s = e.texture(); s.fill(c); return Object.assign(s, { w, h }); };
  const show = film({ takes, jumps, words, pictures, drawn, slot, W, H, layout: q.get('layout') ?? 'tall' });

  const cache = new Map();
  const load = (url) => {
    if (!cache.has(url)) { cache.set(url, fetch(url).then((r) => r.blob()).then((b) => createImageBitmap(b))); if (cache.size > 24) { const [k, v] = cache.entries().next().value; cache.delete(k); void v.then((i) => i.close()); } }
    return cache.get(url);
  };
  const need = async (t) => { for (const [s, name, file] of show.files(t)) { const url = `/shots/${name}/${file}`; if (shown[s] === url) continue; slot[s].fill(await load(url)); shown[s] = url; } };
  window.paint = async (t, samples, fps, seed) => { await need(t); const many = Math.round(Math.min(Math.max(samples, show.speed(t, 0.5 / fps) / 0.8), 72)); e.frame(show.scene, t, { samples: many, fps, seed, shutter: 0.5 }); };
  window.run = (port, from, count, fps, samples) => new Promise((done, fail) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`); ws.binaryType = 'arraybuffer';
    let i = 0, room = 2, busy = false;
    const go = async () => {
      if (busy) return; busy = true;
      while (room > 0 && i < count) { const t = from + i / fps; for (const n of [1, 2]) for (const [, name, file] of show.files(t + n / fps)) void load(`/shots/${name}/${file}`); await paint(t, samples, fps, i); ws.send(e.pixels()); i++; room--; }
      busy = false; if (i >= count) { ws.send('end'); done(i); }
    };
    ws.onopen = go; ws.onmessage = () => { room++; void go().catch(fail); }; ws.onerror = () => fail(new Error('связь'));
  });
  return { length: show.length, clips: Object.keys(takes), cues: show.cues, lost: show.lost, lights: show.lights };
};
