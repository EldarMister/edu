// Съёмка заказа такси: node shoot/shoot.mjs <папка> <порт> <с какой секунды> <по какую> [крупность]
// Время съёмки и есть время ролика: каждое касание стоит под своё слово диктора (sound/voice.json) и на удар музыки (0,6 с).
import path from 'node:path';
import { serve } from '../lib/chrome.mjs';
import { shooter } from './shooter.mjs';

const [S, port, from, to, scale = '3'] = process.argv.slice(2);
export const START = 1.0; // В эту секунду ролика начинается съёмка: на телефоне заставка Atlas.
const server = await serve({ '/': path.join(S, 'atlas-web') }, +port);
const began = Date.now();
const f = await shooter({ name: `take-${from}`, out: path.join(S, 'shots'), url: `http://127.0.0.1:${port}/`, port: +port + 1000, scale: +scale, start: '2026-12-23T19:30:00',
  before: 'window.__HERE={latitude:41.1709,longitude:72.1883};' });
f.window = [(+from - START) * 1000, (+to - START) * 1000];
const place = (a) => `atlasFilm.places.find((p) => p.address === ${JSON.stringify(a)})`;
/** Снимать до секунды `t` ролика. */
const until = (t, rate) => f.film((t - START) * 1000 - f.now, null, rate);
/** Нажать в секунду `t`: касание длится 0,1 с. */
const press = async (t, sel, text, name, more) => { await until(t); await f.tap(sel, text, { hold: 100, name, ...more }); };

const HOME = { taxi: ['[role=button]', '=Такси'], delivery: ['[role=button]', '=Доставка'], truck: ['[role=button]', '=Грузовой'], food: ['[role=button]', '=Еда'], ask: ['[role=button]', '=Куда едем?'], logo: ['[aria-label=Atlas]'],
  home: ['[role=button]', 'Дом:'], work: ['[role=button]', 'Работа:'], star: ['[role=button]', 'Избранное:'] };
const TRIP = { plate: ['[data-testid=client-vehicle-plate]'], car: ['[data-testid=client-trip-vehicle-image]'], who: ['[data-testid=client-open-driver-profile]'], call: ['[role=button]', 'Связаться'], more: ['[role=button]', 'Детали'],
  soon: ['div', 'Белый Toyota Camry', 0, true], title: ['div', 'Белый Toyota Camry', 1, true] };

try {
  f.marks = HOME;
  for (let i = 0; i < 80 && !(await f.run('!!window.atlasFilm')); i++) await f.skip(16, 16);
  await f.skip(330 - (await f.run('__now()')), 16);
  await press(4.8, '[role=button]', '=Такси', 'taxi');
  f.marks = { ask: ['[role=button]', '=Куда едем?', 0, true], where: ['[role=button]', 'Место подачи'], brand: ['div', '=Такси', 0, true] };
  await press(7.8, '[role=button]', '=Куда едем?', 'ask', { last: true });
  f.marks = { field: ['[data-testid=address-search]', undefined, 4], input: ['[data-testid=address-search]'], first: ['[role=button]', 'Дом культуры'], second: ['[role=button]', 'Тешик дом'] };
  await until(8.75); await f.run(`document.querySelector('[data-testid=address-search]').focus()`);
  await until(9.0);
  for (const [i, c] of [...'дом'].entries()) { await until(9.0 + i * 0.2); f.cue('key' + i); await f.run(`document.execCommand('insertText', false, ${JSON.stringify(c)})`); }
  await press(10.8, '[role=button]', 'Дом культуры', 'first');
  f.marks = { economy: ['[role=radio]', 'Эконом'], comfort: ['[role=radio]', 'Комфорт'], order: ['[role=button]', '=Заказать'], km: ['div', '=Ехать', 1, true], from: ['[role=button]', 'Откуда'], to: ['[role=button]', '=Куда'], pay: ['[role=button]', 'Наличные'] };
  await until(12.0);
  await f.run(`atlasFilm.cars([{ from: ${place('улица Рыскулова, 2')}, to: ${place('улица Осмонова, 6')}, speed: 5, at: 20 },
    { from: ${place('Кулатова 3-я улица, 12')}, to: ${place('Кулатова 1-я улица, 2/4')}, speed: 8, at: 20 }, { from: ${place('улица Осмонова, 24')}, to: ${place('Кулатова 1-я улица, 8/1')}, speed: 7, at: 0 },
    { from: ${place('улица Кулатова, 9')}, to: ${place('улица Осмонова, 11')}, speed: 6, at: 0 }])`);
  await press(15.0, '[role=radio]', 'Комфорт', 'comfort');
  await press(16.2, '[role=radio]', 'Эконом', 'economy');
  await press(17.4, '[role=button]', '=Заказать', 'order');
  f.marks = { near: ['div', 'Есть машины рядом', 1, true], wait: ['div', 'Ждём ответ', 1, true], ...TRIP };
  await until(18.7); await f.run('atlasFilm.ask(0)');
  await until(20.4); f.cue('found'); await f.run('atlasFilm.accept(16)');
  f.marks = TRIP;
  // Водитель едет: время на телефоне разгоняется и снова становится обычным.
  await until(24.1);
  const left = (await f.run('atlasFilm.state().left')) - 14; const ramp = (sec, long = 3.4) => (k) => 1 + (sec / long - 1) * (Math.sin(Math.PI * k) ** 1.2 / 0.6);
  await f.film(3400, null, ramp(left / 16));
  f.cue('near');
  await until(27.6); f.cue('arrived'); await f.run('atlasFilm.arrive()');
  f.marks = { ...TRIP, coming: ['[data-testid=client-coming]'], waits: ['[data-testid=client-waiting]'] };
  await press(30.0, '[data-testid=client-coming]', undefined, 'coming');
  await until(31.8); f.cue('ride'); await f.run('atlasFilm.start(32)');
  f.marks = TRIP;
  await f.film(3000, null, ramp(((await f.run('atlasFilm.state().left')) - 60) / 32, 3)); console.log('осталось до места, м', await f.run('atlasFilm.state().left'));
  await f.film(600, null, 3.2); // карта на телефоне догоняет машину
  await until(35.4); f.cue('done'); await f.run('atlasFilm.complete()');
  f.marks = { rate: ['[role=button]', 'Оценить'], sum: ['div', '=120 сом', 0, true], title: ['div', 'Заказ успешно', 0, true], pay: ['div', 'Наличные · Эконом', 1, true] };
  await press(36.6, '[role=button]', 'Оценить', 'rate');
  f.marks = Object.fromEntries([1, 2, 3, 4, 5].map((n) => [`star${n}`, ['[role=button]', `Оценка ${n}`]]).concat([['send', ['[role=button]', '=Отправить']], ['title', ['div', '=Оцените поездку', 0, true]]]));
  await press(37.8, '[role=button]', 'Оценка 5', 'star');
  await press(39.0, '[role=button]', '=Отправить', 'send');
  f.marks = { ok: ['[role=button]', '=Понятно'], thanks: ['div', 'Спасибо', 0, true] };
  await until(Math.min(+to, 41.6));
} catch (e) { if (!e.enough) console.log('ОШИБКА', e.stack); if (!e.enough) await f.still(path.join(S, `fail-${from}.png`)); }
await f.done(); server.close();
console.log('снято за', Math.round((Date.now() - began) / 1000), 'с'); process.exit();
