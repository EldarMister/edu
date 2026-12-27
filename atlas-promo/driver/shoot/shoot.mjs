// Съёмка обучения: node driver/shoot/shoot.mjs <папка> <порт> <съёмки через запятую> [крупность] [--look]
// Каждая съёмка — своё состояние приложения. Действия стоят под словами диктора (driver/film/time.mjs). --look — только пробные снимки, без кадров.
import fs from 'node:fs';
import path from 'node:path';
import { serve } from '../../lib/chrome.mjs';
import { shooter } from '../../shoot/shooter.mjs';
import { timeline } from '../film/time.mjs';
import { NEXT, PARCEL, PAST, RIDE, RIDE2 } from './data.mjs';

const [S, port, names, scale = '2.6'] = process.argv.slice(2).filter((x) => x !== '--look'), look = process.argv.includes('--look');
const T = timeline(JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../voice/words.json'), 'utf8'))), W = T.word;
const server = await serve({ '/': path.join(S, 'atlas-pro-web') }, +port);
const ON = { online: true, ...PAST }, FAR = { from: 'улица Рыскулова, 2', to: 'улица Ленина, 24' }, ALONG = { from: 'улица Ленина, 24', to: 'улица Рыскулова, 2' };
const ride = (status, more = {}, wish = {}) => ({ ...ON, ...ALONG, ...more, order: { wish: { ...RIDE, ...wish }, status, ...more.order } });
const film = (js) => `atlasFilm.${js}`;
const J = JSON.stringify, TAB = (n) => `[role=tab]:nth-child(${n})`;

// Части экрана, которые потом подсвечиваются: [селектор, начало надписи, на сколько уровней вверх, последняя].
const PANEL = { slider: ['[data-testid=driver-stage-slider]', undefined, 0, true], thumb: ['[data-testid=driver-slider-thumb]', undefined, 0, true] };
const ROAD = { turn: ['[data-testid=driver-maneuver-panel]'], speed: ['[data-testid=driver-speed-hud]'], more: ['[aria-label="Раскрыть детали поездки"]'], pay: ['[data-testid=driver-payment-row]'], goal: ['[data-testid=driver-active-route-summary]'], ...PANEL };

const CLIPS = {
  home: { start: '18:42', setup: { ...PAST }, marks: { ...PANEL, orders: ['[data-testid=driver-shift-orders]'], cash: ['[data-testid=driver-shift-cash]'], leave: ['[data-testid=driver-leave-shift]'], box: ['.dialog'], quit: ['.dialog button', 'Выйти'], head: ['[data-testid=driver-shift-header]'] },
    async play(c) {
      await c.slide(W('line1', 'проведите') + 0.1); await c.tap(W('line3', 'нажмите') + 0.15, '[data-testid=driver-leave-shift]', undefined, 'leave');
      await c.tap(W('line3', 'сохранятся') + 0.45, '.dialog button', 'Выйти', 'quit', { last: true });
    } },
  need: { start: '18:43', setup: ON, marks: { docs: ['[role=button]', 'Документы и проверка'], deposit: ['div', 'Депозит для комиссии', 1, true], sum: ['div', 'Депозит для комиссии', 0, true], tab3: [TAB(3)] },
    async before(f) { await f.tap(TAB(4), null, { record: false }); await f.skip(1500, 50); },
    async play(c) { await c.tap(W('line4', 'депозит') - 0.35, TAB(3), undefined, 'tab3'); } },
  offer: { start: '18:45', setup: { ...ON, ...FAR, along: 1420 }, marks: { way: ['[data-testid=driver-offer-approach]'], route: ['[data-testid=driver-route-pins]', undefined, 1], note: ['[data-testid=driver-client-comment]'], who: ['[data-testid=driver-passenger-row]'], accept: ['[role=button][aria-label$="Принять"]'], skip: ['[data-testid=driver-offer-skip]'], ...ROAD },
    async play(c) { await c.at(c.from + 0.3, film(`offer(${J(RIDE)})`)); await c.tap(W('offer2', 'принять') + 0.15, '[role=button][aria-label$="Принять"]', null, 'accept'); } },
  skip: { start: '18:45', setup: { ...ON, ...FAR, along: 1420 }, marks: { skip: ['[data-testid=driver-offer-skip]'], accept: ['[role=button][aria-label$="Принять"]'], head: ['[data-testid=driver-shift-header]'], ...PANEL },
    async before(f) { await f.run(film(`offer(${J(RIDE)})`)); await f.skip(1800, 50); },
    async play(c) {
      await c.tap(W('offer3', 'пропустить') + 0.1, '[data-testid=driver-offer-skip]', undefined, 'skip');
      await c.at(c.beat('offer4').at - 0.35, film(`offer(${J({ ...RIDE, seconds: 20 })})`)); await c.to(W('offer4', 'оставляйте')); await c.rush(W('offer4', 'снимет') - 0.35, 19.6);
      await c.at(W('offer4', 'снимет') - 0.05, film('offline()'));
    } },
  pickup: { start: '18:46', setup: ride('ASSIGNED', { ...FAR, along: 1648 }), marks: { ...ROAD, sign: ['[data-testid^="road-feature-"][aria-label]'], short: ['[data-testid=driver-summary-reveal]'], call: ['[data-testid=driver-call-passenger]'], chat: ['[data-testid=driver-chat-passenger]'], cancel: ['[data-testid=driver-cancel-order]'], glow: ['[data-testid=speed-warning-glow]'] },
    async before(f) { await f.run(film(`go(null,'улица Ленина, 24',9.5)`)); await f.skip(3500, 50); },
    async play(c) {
      const fold = W('pickup3', 'сворачивается') + 0.2; await c.quiet(c.from + 0.05); await c.quiet(fold - 9.05);
      await c.at(W('pickup2', 'ограничение') - 0.3, film('speed(21)')); await c.at(c.beat('pickup2').to + 0.2, film('speed(12)'));
      await c.tap(W('pickup3', 'коснитесь') + 0.2, '[data-testid=driver-summary-reveal]', undefined, 'short');
      await c.tap(W('pickup4', 'раскройте') + 0.25, '[aria-label="Раскрыть детали поездки"]', undefined, 'more');
    } },
  arrive: { start: '18:50', setup: ride('ASSIGNED', { ...FAR }), marks: { ...ROAD, wait: ['[data-testid=driver-waiting-row]'], who: ['[data-testid=driver-passenger-row]'], chat: ['[data-testid=driver-chat-passenger]'], call: ['[data-testid=driver-call-passenger]'] },
    async before(f) { await f.run(film(`go(null,'улица Ленина, 24',3)`)); await f.run(film('jump(16)')); await f.skip(3500, 50); },
    async play(c) {
      await c.slide(W('arrive1', 'проведите') + 0.1); await c.tap(c.beat('arrive1').to + 0.25, '[aria-label="Раскрыть детали поездки"]', undefined, 'more');
      await c.at(W('arrive2', 'бесплатное') - 0.35, film('waited(125)')); await c.at(W('arrive2', 'минута') - 0.5, film('waited(420)'));
      await c.at(W('arrive3', 'выхожу') + 0.1, film('coming()')); await c.tap(W('arrive3', 'чате') - 0.05, '[data-testid=driver-chat-passenger]', undefined, 'chat');
      await c.at(W('arrive3', 'договориться') + 0.1, film(`message('Выхожу, я в красной куртке')`));
    } },
  start: { start: '18:55', setup: ride('ARRIVED', { order: { waited: 100 } }), marks: ROAD, async before(f) { await f.skip(1500, 50); },
    async play(c) { await c.slide(W('ride1', 'проведите') + 0.1); await c.at(c.beat('ride1').to + 0.3, film(`go(null,'улица Рыскулова, 2',8)`)); } },
  stop: { start: '18:57', setup: ride('IN_PROGRESS', {}, { stops: ['улица Кыргызстан, 5'] }), marks: { ...ROAD, wait: ['[data-testid=driver-stop-waiting]'] },
    async before(f) { await f.run(film(`go(null,'улица Кыргызстан, 5',5)`)); await f.run(film('jump(22)')); await f.skip(3500, 50); },
    async play(c) { await c.slide(W('ride2', 'прибыл') + 0.1); await c.slide(c.beat('ride2').to + 0.25); await c.at(c.beat('ride2').to + 1.0, film(`go(null,'улица Рыскулова, 2',8)`)); } },
  finish: { start: '19:03', setup: ride('IN_PROGRESS'), marks: { ...ROAD, sum: ['div', 'Наличные · Эконом', 1, true], rate: ['[role=button]', 'Оценить пассажира'], ...Object.fromEntries([1, 2, 3, 4, 5].map((n) => [`star${n}`, ['[role=button]', `Оценка ${n}`]])) },
    async before(f) { await f.run(film(`go(null,'улица Рыскулова, 2',3)`)); await f.run(film('jump(14)')); await f.skip(3500, 50); },
    async play(c) { await c.slide(W('ride3', 'проведите') + 0.1); await c.tap(W('ride4', 'осталось') + 0.1, '[role=button]', 'Оценить пассажира', 'rate'); await c.tap(c.beat('ride4').to + 0.35, '[role=button]', 'Оценка 5', 'star5'); } },
  next: { start: '19:14', setup: ride('IN_PROGRESS', FAR, RIDE2), marks: { ...ROAD, way: ['[data-testid=driver-offer-approach]'], accept: ['[role=button][aria-label$="Принять"]'], skip: ['[data-testid=driver-offer-skip]'], chip: ['[data-testid=next-order-chip]'], places: ['[data-testid=next-order-details] [data-testid=driver-route-pins]', undefined, 1], chat: ['[data-testid=next-order-chat]'], cancel: ['[data-testid=next-order-cancel]'], back: ['[data-testid=next-order-cancel-back]'], sheet: ['[data-testid=next-order-details]'] },
    async before(f) { await f.run(film(`go(null,'улица Ленина, 24',8)`)); await f.run(film('jump(480)')); await f.skip(3500, 50); },
    async play(c) {
      await c.quiet(c.from + 0.1); await c.at(W('next1', 'предлагает') - 0.2, film(`next(${J(NEXT)},{metres:300,minutes:4})`));
      await c.tap(W('next2', 'принимайте') + 0.25, '[role=button][aria-label$="Принять"]', null, 'accept');
      await c.tap(W('next4', 'плашку') - 0.05, '[data-testid=next-order-chip]', undefined, 'chip');
      await c.tap(W('next5', 'отмените') - 0.1, '[data-testid=next-order-cancel]', undefined, 'cancel'); await c.tap(c.beat('next5').to + 0.3, '[data-testid=next-order-cancel-back]', undefined, 'back');
    } },
  nextdone: { start: '19:17', setup: ride('IN_PROGRESS', { ...FAR, queued: { wish: NEXT, metres: 300, minutes: 2 } }, RIDE2), marks: { ...ROAD, chip: ['[data-testid=next-order-chip]'] },
    async before(f) { await f.run(film(`go(null,'улица Ленина, 24',3)`)); await f.run(film('jump(14)')); await f.skip(3500, 50); },
    async play(c) { await c.slide(c.beat('next6').at - 0.1); await c.at(W('next6', 'следующий') - 0.5, film(`go(null,'улица Ленина, 36',8)`)); } },
  nextpause: { start: '19:40', setup: ride('IN_PROGRESS', FAR, RIDE2), marks: { ...ROAD, way: ['[data-testid=driver-offer-approach]'], accept: ['[role=button][aria-label$="Принять"]'], card: ['[data-testid=next-order-missed]'], ready: ['[data-testid=next-order-missed-action]'] },
    async before(f) { await f.run(film(`go(null,'улица Ленина, 24',1.2)`)); await f.run(film('jump(420)')); await f.skip(2500, 50); await f.run(film(`next(${J(NEXT)},{metres:300,minutes:4})`)); await f.skip(900, 50); },
    async play(c) {
      await c.quiet(c.from + 0.05); await c.to(c.beat('next7').at); await c.rush(W('next7', 'предложений') + 0.35, 20); await c.at(W('next7', 'встанут') - 0.1, film('missed(10)') + ';' + film('speed(8)'));
      await c.tap(W('next7', 'готов') + 0.15, '[data-testid=next-order-missed-action]', undefined, 'ready');
    } },
  nextoff: { start: '19:44', setup: ON, marks: { row: ['[role=switch]', 'Следующие заказы'], all: ['div', 'Следующие заказы', 2, true] },
    async before(f) { await f.tap(TAB(4), null, { record: false }); await f.skip(1200, 50); await f.tap('[role=button]', 'Настройки', { record: false, last: true }); await f.skip(1500, 50); },
    async play(c) { await c.tap(W('next8', 'выключите') + 0.2, '[role=switch]', 'Следующие заказы', 'row'); } },
  parcel: { start: '19:20', setup: { ...ON, from: 'улица Ленина, 14', to: 'улица Ленина, 36', along: 40 }, marks: { way: ['[data-testid=driver-offer-approach]'], door: ['div', 'От двери до двери', 0, true], route: ['[data-testid=driver-route-pins]', undefined, 1], accept: ['[role=button][aria-label$="Принять"]'] },
    async play(c) { await c.at(c.from + 0.3, film(`offer(${J(PARCEL)})`)); await c.tap(c.beat('parcel1').to + 0.2, '[role=button][aria-label$="Принять"]', null, 'accept'); } },
  parcelget: { start: '19:23', setup: { ...ON, from: 'улица Ленина, 14', to: 'улица Ленина, 25', order: { wish: PARCEL, status: 'ASSIGNED' } }, marks: ROAD,
    async before(f) { await f.run(film(`go(null,'улица Ленина, 25',3)`)); await f.run(film('jump(10)')); await f.skip(3000, 50); },
    async play(c) { await c.slide(W('parcel2', 'отметьте') + 0.15); await c.slide(W('parcel2', 'подтвердите') + 0.2); } },
  parcelgive: { start: '19:31', setup: { ...ON, from: 'улица Ленина, 25', to: 'улица Рыскулова, 2', order: { wish: PARCEL, status: 'IN_PROGRESS' } }, marks: { ...ROAD, paid: ['[role=button]', 'Оплата получена'], sum: ['div', '=100 сом', 0, true] },
    async before(f) { await f.run(film(`go(null,'улица Рыскулова, 2',3)`)); await f.run(film('jump(10)')); await f.skip(3000, 50); },
    async play(c) { await c.slide(W('parcel3', 'на') + 0.05); await c.slide(W('parcel3', 'получите') - 0.35); await c.tap(W('parcel3', 'подтвердите') + 0.25, '[role=button]', 'Оплата получена', 'paid'); } },
  offline: { start: '19:42', setup: ride('IN_PROGRESS', {}, { offline: true }), marks: { ...ROAD, saved: ['[data-testid=driver-pending-completion]'], sum: ['div', 'Наличные · Эконом', 1, true] },
    async before(f) { await f.run(film(`go(null,'улица Рыскулова, 2',3)`)); await f.run(film('jump(14)')); await f.skip(3500, 50); },
    async play(c) { await c.at(c.from + 0.3, film('setNetwork(false)')); c.f.mapWait = 30; await c.slide(W('trouble1', 'завершайте') + 0.1); await c.at(W('trouble1', 'вернётся') - 0.05, film('setNetwork(true)')); c.f.mapWait = 2500; } },
  cancel: { start: '19:50', setup: ride('ASSIGNED', { ...FAR, along: 1700 }), marks: { ...ROAD, cancel: ['[data-testid=driver-cancel-order]'], yes: ['[role=button]', '=Отменить заказ', 0, true], text: ['div', 'Пассажир увидит', 0, true] },
    async before(f) { await f.run(film(`go(null,'улица Ленина, 24',7)`)); await f.skip(3000, 50); },
    async play(c) { await c.quiet(c.from + 0.05); await c.tap(W('trouble2', 'откройте') + 0.2, '[aria-label="Раскрыть детали поездки"]', undefined, 'more'); await c.tap(W('trouble2', 'отмена') + 0.05, '[data-testid=driver-cancel-order]', undefined, 'cancel'); } },
  money: { start: '18:44', setup: ON, marks: { bars: ['[data-testid=history-chart-scroll]'], cash: ['div', 'Наличными', 0, true], bonus: ['div', 'Бонусы ·', 0, true], fee: ['div', 'Комиссия сервиса ·', 0, true], total: ['[data-testid=history-income]'], trip: ['div', '17:30', 1, true], deposit: ['div', 'Депозит для комиссии', 1, true], inform: ['div', 'Наличные вы получаете', 1, true], gifts: ['div', 'Бонусы300', 0, true], gifts2: ['div', 'Бонусы', 1, true], out: ['[role=button]', 'Вывести'], mbank: ['[role=button]', 'MBANK'], obank: ['[role=button]', 'O!Bank'], kompanion: ['[role=button]', 'Компаньон'], can: ['div', 'Вывести можно бонусы', 0, true], tab2: [TAB(2)], tab3: [TAB(3)] },
    async play(c) { await c.tap(W('money1', 'вкладке') + 0.1, TAB(2), undefined, 'tab2'); await c.tap(W('money2', 'вкладке') + 0.1, TAB(3), undefined, 'tab3'); await c.tap(W('money3', 'вывести') - 0.05, '[role=button]', 'Вывести', 'out'); } },
  settings: { start: '18:46', setup: ON, marks: { eco: ['[role=switch]', 'Эконом', 1], comfort: ['[role=switch]', 'Комфорт', 1], parcel: ['[role=switch]', 'Доставка на машине', 1], voice: ['[role=switch]', 'Озвучивать маршрут', 1], lang: ['[data-testid=driver-language-select]'], theme: ['[data-testid=driver-theme-select]'], dark: ['[role=button]', 'Тёмная', 0, true] },
    async before(f) { await f.tap(TAB(4), null, { record: false }); await f.skip(1200, 50); await f.tap('[role=button]', 'Настройки', { record: false, last: true }); await f.skip(1500, 50); },
    async play(c) { await c.tap(W('settings1', 'тёмная') - 0.15, '[data-testid=driver-theme-select]', undefined, 'theme'); if (look) { await c.to(c.beat('settings1').to); console.log(await c.f.run(LIST)); } await c.tap(c.beat('settings1').to + 0.2, '[role=menuitem],[role=option],[role=radio],[role=button]', 'Тёмная', 'dark', { last: true }); } },
  profile: { start: '18:47', setup: ON, marks: { docs: ['[role=button]', 'Документы и проверка'], help: ['[role=button]', 'Поддержка'], car: ['div', 'Toyota Camry', 2, true] },
    async before(f) { await f.tap(TAB(4), null, { record: false }); await f.skip(1500, 50); }, async play() {} },
};
const LIST = `[...document.querySelectorAll('[role],[data-testid],button')].filter(e=>{const b=e.getBoundingClientRect();return b.width>0&&b.height>0&&b.top<innerHeight&&b.bottom>0}).map(e=>(e.getAttribute('role')||e.tagName)+' '+(e.dataset.testid||'')+': '+(e.getAttribute('aria-label')||e.textContent).slice(0,50)).join('\\n')`;

for (const [turn, name] of names.split(',').entries()) {
  const clip = CLIPS[name], span = T.clips.find((c) => c.name === name), began = Date.now();
  const f = await shooter({ name, out: path.join(S, look ? 'look-driver' : 'shots-driver'), url: `http://127.0.0.1:${port}/`, port: +port + 1000 + turn, scale: look ? 1.2 : +scale, fps: 30, start: `2026-12-23T${clip.start}:00`, before: `window.__SETUP=${J(clip.setup)};` });
  if (look) { f.window = [Infinity, Infinity]; f.setFps(15); }
  const ms = (t) => (t - span.from) * 1000; let shots = 0;
  const still = async (why) => { if (!look) return; await f.still(path.join(S, 'look-driver', name, `${String(++shots).padStart(2, '0')}.png`)); f.pics = [...(f.pics ?? []), why]; for (const k of Object.keys(await f.run(`__marks(${J(clip.marks)})`))) (f.seenMarks ??= new Set()).add(k); };
  const c = {
    f, from: span.from, to: async (t) => { const left = ms(Math.min(t, span.to)) - f.now; if (left > 1) await f.film(left); }, beat: T.beat,
    /** В эту секунду что-то случилось: пришёл заказ, пропала связь. */
    async at(t, js) { await c.to(t); await still(`до ${js.slice(10, 30)} ${t.toFixed(1)}`); const n = js.match(/^atlasFilm\.(\w+)/)[1], k = Object.keys(f.cues).filter((x) => x.startsWith(n)).length; f.cue(k ? n + k : n); await f.run(js); },
    async tap(t, sel, text, label, more) { await c.to(t); await still(`${label} ${t.toFixed(1)}`); await f.tap(sel, text, { hold: 100, name: label, ...more }); },
    /** Касание карты, которого нет в ролике: приложение снова отсчитывает 9 секунд до сворачивания панели. */
    async quiet(t) { await c.to(t); await f.touch('touchStart', 60, 330); await f.film(34); await f.touch('touchEnd'); },
    /** Прожить `sec` секунд приложения до секунды `t` ролика. */
    async rush(t, sec) { const left = ms(t) - f.now; await f.film(left, null, sec * 1000 / left); },
    /** Провести ползунок: 0,6 с. */
    async slide(t) {
      await c.to(t); await still(`ползунок ${t.toFixed(1)}`);
      const [x, y, w, h] = await f.rect('[data-testid=driver-slider-thumb]', null, true), [X, , K] = await f.rect('[data-testid=driver-stage-slider]', null, true), a = x + w / 2, b = X + K - w / 2 - 3, Y = y + h / 2;
      const drag = { t: f.now, y: Y, path: [] }; await f.touch('touchStart', a, Y); await f.film(67); const go = (k) => (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2);
      await f.film(567, async (k) => { const p = a + (b - a) * go(k); drag.path.push([f.now, p]); await f.touch('touchMove', p, Y); });
      await f.touch('touchEnd'); drag.end = f.now; f.drags.push(drag);
    },
  };
  try {
    f.marks = clip.marks;
    for (let i = 0; i < 600 && !(await f.run('!!window.atlasFilm')); i++) await f.skip(16, 16);
    await f.skip(2200, 50); if (clip.before) await clip.before(f);
    await clip.play(c); await c.to(span.to); await still('конец');
    if (look) { console.log(name, 'снимки:', f.pics.join(' | ')); const all = await f.run(`__marks(${J(clip.marks)})`); if (process.argv.includes('--rects')) console.log(Object.entries(all).map(([k, r]) => `${k} ${r.map(Math.round)}`).join(' | ')); console.log('  не найдены части:', Object.keys(clip.marks).filter((k) => !f.seenMarks?.has(k)).join(' ') || 'нет таких'); }
  } catch (e) { console.log('ОШИБКА', name, e.stack.slice(0, 900)); await f.still(path.join(S, `fail-${name}.png`)); if (look) console.log(await f.run(LIST).catch(() => '')); }
  await f.done(); console.log(name, 'снято за', Math.round((Date.now() - began) / 1000), 'с');
  await new Promise((r) => setTimeout(r, 400));
}
server.close(); process.exit();
