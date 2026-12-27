// Съёмка: node shoot/shoot.mjs <папка> <порт> <клип>...   В папке ждёт web/ (npx expo export --platform web), кадры ложатся в shots/.
import path from 'node:path';
import { serve } from '../lib/chrome.mjs';
import { shooter } from './shooter.mjs';

const [S, base, ...names] = process.argv.slice(2);
const NAMED = { session: 'demo', 'push-asked': 'yes', 'demo.name': JSON.stringify({ firstName: 'Айбек', lastName: 'Токтосунов' }) };
const HOME = {
  who: ['[role=button]', 'Профиль'], map: ['[role=button]', 'Рестораны на карте'],
  all: ['[role=radio]', 'Все'], maanai: ['[role=radio]', 'Маанай Mood'], r2: ['[role=radio]', 'Чайхана'], r3: ['[role=radio]', 'Лагман'], r4: ['[role=radio]', 'Кофейня'],
  sum: ['[aria-label$="сом"]'], card: ['[role=button]', 'Открыть QR'], code: ['[aria-label="QR-код вашей карты"]'],
  tabs: ['[role=tablist]'], tabHome: ['[role=tab]', 'Главная'], tabHistory: ['[role=tab]', 'История'], tabRest: ['[role=tab]', 'Рестораны'], qr: ['[role=button]', 'Показать QR'],
};
const smooth = (x) => x * x * x * (x * (x * 6 - 15) + 10);

const clips = {
  /** Вход: вода поднимается, касание «Продолжить с Google», имя с опиской и крестиком, вход на главную. */
  async sign(f) {
    f.marks = {
      mark: ['[aria-label="ordo +"]'], svg: ['[aria-label="ordo +"] svg'], google: ['[role=button]', 'Продолжить с Google'],
      title: ['[role=heading]', 'Как вас зовут'], first: ['input[aria-label="Имя"]', undefined, 1], last: ['input[aria-label="Фамилия"]', undefined, 1],
      cross: ['[role=button]', 'Очистить'], born: ['[role=button]', 'День рождения', 1], next: ['[role=button]', 'Продолжить'],
    };
    for (let i = 0; i < 120 && !(await f.run(`!!document.querySelector('[aria-label="ordo +"]')`)); i++) await f.skip(17);
    await f.film(3400);
    await f.tap('[role=button]', 'Продолжить с Google', { hold: 130 });
    await f.film(1000); f.cue('name');
    await f.tap('input', 'Имя', { hold: 60 });
    await f.film(160);
    await f.type('Айбке', 85); await f.film(330); f.cue('typo');
    await f.tap('[role=button]', 'Очистить', { hold: 90 });
    await f.film(330);
    await f.type('Айбек', 80); await f.film(260);
    await f.tap('input', 'Фамилия', { hold: 60 });
    await f.film(140);
    await f.type('Токтосунов', 65); await f.film(360); f.cue('ready');
    // День рождения: год, месяц, день — касания стоят на долях музыки.
    const base = f.now; const beat = async (ms, ...tap) => { await f.until(base + ms); await f.tap(...tap); };
    f.cue('born');
    await f.tap('[role=button]', 'День рождения', { hold: 90 });
    f.addMarks({ dialog: ['[role=dialog]'], year: ['[role=button]', '=1998'], month: ['[role=button]', 'Май 1998'], day: ['[role=button]', '31 мая 1998'], pick: ['[role=button]', 'Выбрать: 31'] });
    await beat(1200, '[role=button]', '=1998', { hold: 90 });
    await beat(2100, '[role=button]', 'Май 1998', { hold: 90 });
    await beat(3000, '[role=button]', '31 мая 1998', { hold: 90 });
    await beat(3900, '[role=button]', 'Выбрать: 31', { hold: 90 });
    await beat(4800, '[role=button]', 'Продолжить', { hold: 110 });
    await f.film(60);
    f.marks = { bell: ['div', '=Уведомления', 1, true], title: ['[role=heading]', 'Разрешите'], allow: ['[role=button]', 'Разрешить'] };
    await beat(7200, '[role=button]', 'Разрешить', { hold: 110 });
    await f.film(200); f.addMarks(HOME); await f.film(1000);
  },

  /** Главная → «Маанай Mood» → карта гостя → оплата → чек. */
  async home(f) {
    f.marks = HOME;
    await f.skip(2600);
    await f.film(700); f.cue('switch');
    f.setFps(120);
    await f.tap('[role=radio]', 'Маанай Mood', { hold: 80 });
    await f.film(800);
    f.setFps(60);
    await f.film(700); f.cue('openQr');
    await f.tap('[role=button]', 'Показать QR', { hold: 110, last: true });
    f.addMarks({
      sheetCode: ['[aria-label="QR-код вашей карты"]', undefined, 0, true], number: ['div', '=4182 0937', 0, true],
      sheetPlace: ['div', '=Маанай Mood', 1, true], hint: ['div', 'Покажите QR кассиру', 0, true], balance: ['div', 'Покажите QR кассиру', 1, true],
    });
    await f.film(1900); f.cue('buy');
    // Кассира заменяет кнопка демо-режима: в кадре её нет, поэтому нажимается из страницы.
    await f.run(`[...document.querySelectorAll('[role=button]')].find((e) => e.textContent === 'Пробная покупка').click()`);
    f.marks = {
      place: ['div', '=Маанай Mood', 1, true], title: ['[role=heading]', 'Оплата прошла'], plus: ['[aria-label="+82 сом"]'],
      note: ['div', '=Кешбэк уже на вашей карте', 0, true], bill: ['div', 'Заказ №', 1, true], done: ['[role=button]', 'Готово'],
    };
    await f.film(5200); f.cue('printed');
    await f.film(500);
    await f.tap('[role=button]', 'Готово', { hold: 100 });
    f.marks = HOME;
    await f.film(700); f.cue('back');
    f.addMarks({ row: ['[role=button]', 'Маанай MoodСегодня'] });
    await f.film(500);
  },

  /** Оплата крупно: этот миг в ролике занимает весь кадр. */
  async paid(f) {
    f.marks = HOME;
    await f.skip(2300);
    await f.tap('[role=radio]', 'Маанай Mood', { record: false }); await f.skip(900);
    await f.tap('[role=button]', 'Показать QR', { record: false, last: true }); await f.skip(1300);
    f.marks = { place: ['div', '=Маанай Mood', 1, true], title: ['[role=heading]', 'Оплата прошла'], plus: ['[aria-label="+82 сом"]'], bill: ['div', 'Заказ №', 1, true] };
    await f.film(100); f.cue('buy');
    await f.run("[...document.querySelectorAll('[role=button]')].find((e) => e.textContent === 'Пробная покупка').click()");
    await f.film(2100);
  },

  /** Покупка и история: дома уже лежит новая покупка. */
  async purchase(f) {
    f.marks = HOME;
    await f.skip(2300);
    await f.tap('[role=radio]', 'Маанай Mood', { record: false }); await f.skip(700);
    await f.tap('[role=button]', 'Показать QR', { record: false, last: true }); await f.skip(900);
    await f.run(`[...document.querySelectorAll('[role=button]')].find((e) => e.textContent === 'Пробная покупка').click()`);
    await f.skip(5200);
    await f.tap('[role=button]', 'Готово', { record: false }); await f.skip(1000);
    f.addMarks({ row: ['[role=button]', 'Маанай MoodСегодня'] });
    await f.film(350);
    await f.tap('[role=button]', 'Маанай MoodСегодня', { hold: 110, name: 'row' });
    f.marks = { back: ['[role=button]', 'Назад'], total: ['div', '=1 630 сом', 0], name: ['div', '=Маанай Mood', 0, true], bought: ['div', '=Стейк из говядины', 2], paid: ['div', '=Картой', 2] };
    await f.film(1100); f.cue('details');
    await f.film(700);
    await f.film(500); f.cue('bottom');
    await f.tap('[role=button]', 'Назад', { hold: 90 });
    f.marks = HOME;
    await f.film(700); f.cue('home');
    await f.tap('[role=tab]', 'История', { hold: 90 });
    f.addMarks({
      views: ['[role=radiogroup]', undefined], earlier: ['[role=button]', 'Предыдущий период'], later: ['[role=button]', 'Следующий период'],
      period: ['[role=button]', 'Выбрать период:'], menu: ['[role=radiogroup]', 'Выбрать период'],
    });
    await f.film(1000); f.cue('history');
    await f.tap('[role=button]', 'Предыдущий период', { hold: 90 });
    await f.film(800); f.cue('november');
    await f.tap('[role=button]', 'Выбрать период:', { hold: 90, name: 'period' });
    await f.film(900); f.cue('menu');
    await f.tap('[role=radio]', '=Год', { hold: 100, name: 'year' }).catch(async (e) => { console.log(e.message, await f.run(`[...document.querySelectorAll('[role]')].map((e) => e.getAttribute('role') + ':' + (e.getAttribute('aria-label') || e.textContent).slice(0, 24)).join(' | ')`)); });
    await f.film(1100); f.cue('year');

    // Страница кафе: список, шапка, акции, меню, блюдо. Отсчёт — от касания «Год».
    const base = f.now - 1200; const beat = (ms) => f.until(base + ms);
    await beat(1800);
    await f.tap('[role=tab]', 'Рестораны', { hold: 90 });
    f.marks = { first: ['[role=button]', 'Маанай Mood', 0, true], tabs: HOME.tabs, qr: HOME.qr };
    await beat(3000);
    await f.tap('[role=button]', 'Маанай Mood', { hold: 100, last: true, name: 'cafe' });
    const dish = (name) => ['[role=button]', name];
    f.marks = {
      name: ['[role=heading]', 'Маанай Mood', 0, true], logo: ['img[src^="data:"]', undefined, 1, true], fact: ['div', '=Кешбэк 5%', 2, true], about: ['[role=button]', 'О заведении'], chosen: ['[role=button]', 'Получать кешбэк: Маанай', 0, true],
      sale: ['div', '=Счастливые часы', 1, true], gift: ['div', '=Подарок имениннику', 1, true], parts: ['[role=tablist]', undefined, 0, true],
      steak: dish('Стейк'), chicken: dish('Шашлык из курицы'), plov: dish('Плов'), manty: dish('Манты'), fries: dish('Картофель'), hot: ['[role=tab]', 'Горячее', 0, true], call: ['[role=button]', 'Позвонить'],
    };
    // Палец ведёт ряд акций влево.
    await beat(6600); f.cue('swipe');
    await f.run(`(() => { let e = [...document.querySelectorAll('div')].filter((x) => x.textContent === 'Подарок имениннику').pop(); while (e && e.scrollWidth <= e.clientWidth + 4) e = e.parentElement; window.__row = e; window.__far = e.scrollWidth - e.clientWidth; })()`);
    await f.film(800, (k) => f.run(`__row.scrollLeft = __far * ${smooth(k)}`));
    await beat(9600);
    await f.tap('[role=tab]', 'Горячее', { hold: 90, last: true });
    await beat(12000);
    await f.tap('[role=button]', 'Стейк', { hold: 100, name: 'steak' });
    f.marks = { title: ['[role=heading]', 'Стейк из говядины', 0, true], price: ['div', '=690 сом', 0, true], told: ['div', '=Мраморная говядина, печёный перец и соус демиглас.', 0, true], more: ['[role=heading]', 'Вам может понравиться', 0, true] };
    await beat(15900);
  },

  /** Палец ведёт каплю по стеклянной панели. */
  bar: (f) => drag(f),
  barDark: (f) => drag(f),
  dark: (f) => still(f),
  ky: (f) => still(f),
};

async function still(f) {
  f.marks = { ...HOME, who: ['[role=button]', undefined], tabs: ['[role=tablist]'], sum: ['[aria-label$="сом"]'] };
  await f.skip(2300);
  await f.tap('[role=radio]', 'Маанай Mood', { record: false }); await f.skip(900);
  await f.film(50);
}

async function drag(f) {
  f.marks = HOME;
  await f.skip(2300);
  await f.tap('[role=radio]', 'Маанай Mood', { record: false }); await f.skip(900);
  await f.film(200);
  const [x, y, w, h] = await f.rect('[role=tab]', 'Главная');
  const far = await f.rect('[role=tab]', 'Рестораны');
  const mid = y + h / 2;
  const from = x + w / 2; const to = far[0] + far[2] / 2 + 4;
  f.note('hold', from, mid); f.cue('down');
  await f.touch('touchStart', from, mid);
  await f.film(260);
  const path = [];
  const move = (a, b, ms) => f.film(ms, async (k) => { const px = a + (b - a) * smooth(k); path.push([f.now, px]); await f.touch('touchMove', px, mid); });
  await move(from, to, 1100);
  await f.film(160);
  await move(to, from, 1000);
  await f.film(120); f.cue('up'); f.cues.path = path;
  await f.touch('touchEnd');
  await f.film(900);
}

// После поздравления на экране утро дня рождения, поэтому и данные приложения — на тот день.
const MORNING = { start: '2027-05-31T10:00:00' };
const SETUP = {
  sign: {}, paid: { storage: NAMED, scale: 5 }, home: { storage: NAMED }, purchase: { storage: NAMED }, bar: { storage: NAMED, scale: 4, ...MORNING }, barDark: { storage: NAMED, scale: 4, theme: 'dark', ...MORNING },
  dark: { storage: NAMED, theme: 'dark', ...MORNING }, ky: { storage: NAMED, theme: 'dark', lang: 'ky', ...MORNING },
};

const server = await serve({ '/': path.join(S, 'web') }, +base);
for (const [i, name] of names.entries()) {
  const began = Date.now();
  const f = await shooter({ warm: name === 'purchase', name, out: path.join(S, 'shots'), url: `http://127.0.0.1:${base}/`, port: +base + 1000 + i, ...SETUP[name] });
  try { await clips[name](f); await f.done(); } catch (e) { console.log(name, 'ОШИБКА', e.stack); await f.still(path.join(S, `fail-${name}.png`)); f.close(); }
  console.log(name, 'снято за', Math.round((Date.now() - began) / 1000), 'с');
}
server.close();
process.exit();
