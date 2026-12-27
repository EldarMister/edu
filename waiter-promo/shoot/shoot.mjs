// Съёмка обучения: node shoot/shoot.mjs <папка> <порт> <съёмки через запятую> [крупность] [--look]
// Каждая съёмка — своё состояние кафе. Действия стоят под словами диктора (film/time.mjs). --look — только пробные снимки, без кадров.
import fs from 'node:fs';
import path from 'node:path';
import { serve } from '../../atlas-promo/lib/chrome.mjs';
import { shooter } from '../../atlas-promo/shoot/shooter.mjs';
import { timeline } from '../film/time.mjs';
import { SETUPS } from './data.mjs';
import { before } from './session.mjs';

const [S, port, names, scale = '2.4'] = process.argv.slice(2).filter((x) => !x.startsWith('--')), look = process.argv.includes('--look');
const T = timeline(JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../voice/words.json'), 'utf8'))), W = T.word;
const server = await serve({ '/': path.join(S, 'site') }, +port);
const B = '[role=button]', TAB = '[role=tab]', ANY = '[role],[aria-label],div,input', ICON = 'button,[role],[aria-label]';
const edu = (js) => `eduFilm.${js}`, t = (n) => [B, `Стол ${n}`];
const BAR = { orders: [TAB, 'Заказы'], menu: [TAB, 'Меню'], tables: [TAB, 'Столы'], profile: [TAB, 'Профиль'] };
const open = async (f, ...steps) => { for (const s of steps) { const [sel, text] = Array.isArray(s) ? s : [ANY, s]; await f.run(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(sel)})].filter((e) => (e.getAttribute('aria-label') || e.textContent).startsWith(${JSON.stringify(text)})).at(-1); e?.scrollIntoViewIfNeeded(); })()`); await f.skip(120, 40); await f.tap(sel, text, { record: false, last: true }); await f.skip(900, 50); } };
const order = (n = 5) => async (f) => { await open(f, [TAB, 'Заказы'], `Стол ${n}`); await f.skip(3000, 60); };
const menu = (...more) => async (f) => { await open(f, t(3), ...more); await f.skip(3400, 60); };

const CLIPS = {
  login: { start: '08:56', setup: 'first', marks: { phone: ['input', 'Номер телефона', 1], pass: ['input', 'Пароль', 1], enter: [B, 'Войти'], allow: [B, 'Включить уведомления'], mic: [B, 'Разрешить доступ'], battery: [B, 'Открыть настройки'], begin: [B, 'Начать смену'] },
    async play(c) {
      await c.tap(W('start1', 'номеру') - 0.25, 'input', 'Номер телефона', 'phone'); await c.type('700000001', 70);
      await c.tap(W('start1', 'паролю') + 0.45, 'input', 'Пароль', 'pass'); await c.type('film2026', 60);
      await c.tap(c.beat('start1').to + 0.35, B, 'Войти', 'enter');
      await c.tap(W('start2', 'чтобы') + 0.2, B, 'Включить уведомления', 'allow'); await c.tap(W('start2', 'рации') + 0.1, B, 'Разрешить доступ', 'mic');
      await c.at(W('start2', 'энергосбережение') + 0.3, 'window.__POWER=true', 'power'); await c.tap(W('start2', 'энергосбережение') + 0.5, B, 'Открыть настройки', 'battery'); await c.at(W('start2', 'энергосбережение') + 0.8, '__resume()', 'back');
      await c.tap(W('start3', 'начать') + 0.35, B, 'Начать смену', 'begin');
    } },
  tables: { start: '12:40', setup: 'day', marks: { ...BAR, halls: ['[role=tablist]', 'Залы'], green: t(1), orange: t(5), blue: t(7), pink: t(9), red: t(2), hall2: ['[role=togglebutton]', 'Терраса'] },
    async play(c) {
      await c.tap(W('tables1', 'кнопками') + 0.1, '[role=togglebutton]', 'Терраса', 'hall2'); await c.swipe(W('tables1', 'движением') + 0.1, 330, 70, 480);
      await c.tap(W('tables3', 'открыть') + 0.1, ...t(2), 'red');
    } },
  order: { start: '12:41', setup: 'off', marks: { free: t(3), ...BAR, plov: ['div', 'Плов праздничный', 2, true], minus: [B, 'Убрать одну порцию: Плов'], cats: ['[role=tablist]', 'Категории'], find: ['input', 'Поиск блюда', 1], all: ['[role=togglebutton]', 'Все'], none: ['div', 'Салат «Цезарь»', 2, true] },
    async play(c) {
      await c.tap(W('order1', 'свободного') + 0.1, ...t(3), 'free'); await c.tap(W('order2', 'касание') + 0.2, 'div', '=Плов праздничный', 'plov'); await c.tap(W('order2', 'порцию') + 0.1, 'div', '=Плов праздничный', 'plov2');
      await c.tap(W('order2', 'кружка') + 0.35, B, 'Убрать одну порцию: Плов', 'minus'); await c.tap(W('order3', 'категории') + 0.1, '[role=togglebutton]', 'Лапша', 'cat');
      await c.tap(W('order3', 'названию') + 0.1, 'input', 'Поиск блюда', 'find'); await c.type('манты', 95); await c.tap(W('order3', 'все') + 0.1, '[role=togglebutton]', 'Все', 'all');
      await c.tap(c.beat('order4').at - 0.45, B, 'Очистить поиск', 'clear'); await c.tap(c.beat('order4').at + 0.15, '[role=togglebutton]', 'Салаты', 'salads');
    } },
  size: { start: '12:42', setup: 'empty', before: menu(['[role=togglebutton]', 'Напитки']), marks: { drink: ['div', 'Лимонад домашний', 2, true], sizes: ['[role=radiogroup]'], big: ['[role=radio]', 'Кувшин'], add: [B, 'Добавить'] },
    async play(c) { await c.tap(W('spec1', 'если') + 0.35, 'div', '=Лимонад домашний', 'drink'); await c.tap(W('spec1', 'нужный') + 0.05, ANY, 'Кувшин', 'big'); await c.tap(c.beat('spec1').to - 0.1, B, 'Добавить', 'add'); } },
  weight: { start: '12:43', setup: 'empty', before: menu(), marks: { fish: ['div', 'Форель на гриле', 2, true], wheel: ['[aria-label]', 'Выбор веса'], more: [B, '+100'], less: [B, '−100', 1], cost: ['div', 'Стоимость', 1, true], add: [B, 'Добавить'] },
    async play(c) { await c.tap(W('spec2', 'весового') + 0.2, 'div', '=Форель на гриле', 'fish'); await c.tap(W('spec2', 'добавляют') - 0.1, ANY, '+100', 'plus'); await c.tap(W('spec2', 'убавляют'), ANY, '+50', 'plus2'); await c.tap(c.beat('spec2').to + 0.3, B, 'Добавить', 'add'); } },
  extras: { start: '12:44', setup: 'empty', before: menu(), marks: { steak: ['div', 'Стейк из говядины', 2, true], sauce: ['[aria-label]', 'Добавить Соус'], extra: ['div', 'Добавки', 1, true], onion: ['[role=checkbox]', 'Без Лук'], garlic: ['[role=checkbox]', 'Без Чеснок'], add: [B, 'Добавить в чек'] },
    async play(c) {
      await c.tap(W('spec3', 'есть') + 0.1, 'div', '=Стейк из говядины', 'steak'); await c.tap(W('spec3', 'отметьте') + 0.25, '[role=radio]', 'Средняя', 'medium'); await c.tap(W('spec3', 'хочет') + 0.25, '[aria-label]', 'Добавить Соус', 'sauce');
      await c.tap(W('spec3', 'лук') + 0.05, '[role=checkbox]', 'Без Лук', 'onion'); await c.tap(c.beat('spec3').to + 0.35, B, 'Добавить в чек', 'add');
    } },
  set: { start: '12:45', setup: 'empty', before: menu(['[role=togglebutton]', 'Сеты']), marks: { row: ['div', 'Бизнес-ланч', 2, true], eye: ['[role=dialog] [tabindex]', '=', 0, true], drop: [B, 'Убрать'], swap: [B, 'Заменить'], add: [B, 'Добавить'] },
    async play(c) { await c.tap(W('spec4', 'откройте') + 0.1, '[role=dialog] [tabindex]', '=', 'eye'); await c.tap(W('spec4', 'уберите') + 0.1, ANY, 'Убрать', 'drop'); await c.tap(W('spec4', 'выберите') + 0.05, ANY, 'Заменить', 'swap', { last: false }); await c.tap(c.beat('spec4').to + 0.25, ANY, 'Босо-лагман', 'boso'); } },
  cart: { start: '12:46', setup: 'empty', before: menu('Плов праздничный', 'Манты', ['[role=togglebutton]', 'Напитки'], 'Чай зелёный', ['[role=togglebutton]', 'Все']), marks: { basket: ['div', '3 позиции', 1, true], plus: [B, 'Увеличить'], minus: [B, 'Уменьшить'], away: ['[role=switch]', undefined, 1], note: ['input', 'Комментарий к заказу'], hide: ['div', 'Скрыть комментарий', 0, true], comment: ['div', '=Комментарий', 0, true], send: [B, 'Отправить'], tag: ['[aria-label]', 'Снять «с собой»'], ...BAR },
    async play(c) {
      await c.tap(W('cart1', 'корзину') + 0.05, 'div', '3 позиции', 'basket'); await c.tap(W('cart1', 'плюс') + 0.15, B, 'Увеличить', 'plus', { last: false }); await c.tap(W('cart1', 'меняют') + 0.1, B, 'Уменьшить', 'minus', { last: false });
      await c.tap(W('cart2', 'включите') + 0.3, '[role=switch]', undefined, 'away'); await c.tap(W('cart2', 'снимите') + 0.3, '[aria-label]', 'Снять «с собой»', 'tag', { last: false });
      await c.tap(W('cart3', 'напишите') - 0.1, ANY, '=Комментарий', 'comment'); await c.type('Манты без лука', 85); await c.tap(W('cart4', 'отправляйте') + 0.15, B, 'Отправить', 'send');
    } },
  more: { start: '12:58', setup: 'cook', marks: { mine: t(5), ...BAR, dish: ['div', 'Гюро-лагман', 2, true], send: [B, 'Добавить'] },
    async play(c) { await c.tap(W('cart5', 'откройте') + 0.2, ...t(5), 'mine'); await c.tap(W('cart5', 'меню') + 0.05, TAB, 'Меню', 'menu'); await c.tap(W('cart5', 'добавьте') + 0.3, 'div', '=Гюро-лагман', 'dish'); await c.tap(c.beat('cart5').to + 0.15, B, 'Добавить', 'send'); } },
  guests: { start: '13:02', setup: 'guests', before: menu(), marks: { bar: ['[role=tablist]', 'Гости'], two: [B, 'Добавить гостя'], first: ['[role=togglebutton]', 'Гость 1'], plov: ['div', 'Плов праздничный', 2, true], send: [B, 'Отправить'] },
    async play(c) {
      await c.tap(W('cart6', 'сначала') + 0.05, 'div', '=Плов праздничный', 'plov'); await c.tap(W('cart6', 'выберите') + 0.25, B, 'Добавить гостя', 'two'); await c.tap(W('cart6', 'потом') + 0.35, 'div', '=Манты', 'manty');
      await c.tap(W('cart6', 'так') - 0.05, 'div', '2 позиции', 'basket');
    } },
  offline: { start: '13:05', setup: 'empty', before: menu('Плов праздничный', 'Манты'), marks: { send: [B, 'Отправить'], basket: ['div', '2 позиции', 1, true], lost: ['div', 'Нет соединения', 1, true] },
    async play(c) { await c.at(W('cart7', 'пропал') + 0.15, edu('setNetwork(false)')); await c.tap(W('cart7', 'отправится') - 0.1, B, 'Отправить', 'try'); await c.at(W('cart7', 'связи') - 0.1, edu('setNetwork(true)')); await c.tap(W('cart7', 'снова') + 0.25, B, 'Отправить', 'send'); } },
  ready: { start: '13:08', setup: 'warm', marks: { ...BAR, five: ['div', 'Стол 5', 2, true], serve: [B, 'Вынес гостям'], badge: [TAB, 'Заказы'], lock: [B, 'Перейти к оплате'] },
    async play(c) {
      await c.tap(W('cook1', 'вкладке') + 0.2, TAB, 'Заказы', 'orders'); await c.at(W('cook2', 'закончила') + 0.1, edu(`kitchen('ready',5)`));
      await c.tap(W('cook3', 'отнесли') + 0.15, 'div', 'Стол 5', 'five'); await c.tap(W('cook3', 'гостям') + 0.1, B, 'Вынес гостям', 'serve');
    } },
  reject: { start: '13:12', setup: 'cook', before: order(), marks: { bad: ['div', 'Манты', 2, true], swap: [B, 'Заменить'], drop: [B, 'Убрать'] },
    async play(c) { await c.at(W('cook4', 'отказала') + 0.05, edu(`reject('manty','Нет ингредиентов',5)`)); await c.tap(c.beat('cook4').to - 0.45, ANY, 'Заменить', 'swap'); } },
  qr: { start: '13:15', setup: 'cook', async before(f) { await open(f, [TAB, 'Заказы']); }, marks: { take: [B, 'Взять'], card: ['div', 'Стол 8', 2, true] },
    async play(c) { await c.at(W('cook5', 'сам') + 0.1, edu(`guestOrder(8,[{dishId:'guiru',quantity:1},{dishId:'latte',quantity:1}])`)); await c.tap(W('cook5', 'взять') + 0.15, B, 'Взять', 'take'); } },
  dish: { start: '13:18', setup: 'served', before: order(), marks: { plov: ['div', 'Плов праздничный', 2, true], a1: [B, 'Поменять статус'], a2: [B, 'Упаковать'], a3: [B, 'Перенести'], a4: [B, 'Отменить'], here: [ANY, 'В заведении'], away: [ANY, '=С собой'] },
    async play(c) { await c.tap(W('dish1', 'коснитесь') + 0.1, 'div', '=Плов праздничный', 'plov'); await c.tap(W('dish2', 'статус') + 0.05, B, 'Поменять статус', 'a1'); await c.tap(c.beat('dish2').to - 0.1, ANY, '=С собой', 'away'); } },
  pack: { start: '13:19', setup: 'served', before: async (f) => { await order()(f); await open(f, 'Манты'); }, marks: { a2: [B, 'Упаковать'], box: ['div', 'Контейнер', 1, true], go: [B, 'Упаковать'] },
    async play(c) { await c.tap(W('dish3', 'упаковать') + 0.25, B, 'Упаковать', 'a2'); await c.tap(c.beat('dish3').to + 0.1, B, '=Упаковать', 'go'); } },
  carry: { start: '13:20', setup: 'served', before: async (f) => { await order()(f); await open(f, 'Манты'); }, marks: { a3: [B, 'Перенести'], six: [B, 'Стол 6'], go: [B, 'Перенести'] },
    async play(c) { await c.tap(W('dish4', 'перенести') + 0.2, B, 'Перенести', 'a3'); await c.tap(W('dish4', 'стол') - 0.05, B, 'Стол 6', 'six'); await c.tap(c.beat('dish4').to + 0.35, B, 'Перенести', 'go'); } },
  many: { start: '13:21', setup: 'served', before: order(), marks: { plov: ['div', 'Плов праздничный', 2, true], tea: ['div', 'Чай зелёный', 2, true], bar: ['div', 'Выбрано', 1, true] },
    async play(c) { await c.tap(W('dish5', 'удерживайте') + 0.1, 'div', '=Плов праздничный', 'plov', { hold: 620 }); await c.tap(W('dish5', 'отметьте') + 0.25, 'div', '=Чай зелёный, чайник', 'tea'); } },
  edit: { start: '13:24', setup: 'cook', before: order(), marks: { change: [B, 'Изменить'], inside: [B, 'Изменить состав'] },
    async play(c) { await c.tap(W('change1', 'нажмите') + 0.35, ANY, 'Изменить', 'change'); await c.tap(W('change1', 'состав') + 0.1, ANY, 'Изменить состав', 'inside'); } },
  cancel: { start: '13:26', setup: 'sent', async before(f) { await open(f, [TAB, 'Заказы']); }, marks: { dots: ['[aria-label]', 'Действия с заказом'], stop: [ANY, 'Отменить заказ'], why: ['div', 'Клиент передумал', 0, true], undo: [B, 'Вернуть'] },
    async play(c) { await c.tap(W('change2', 'три') + 0.1, ICON, 'Действия с заказом', 'dots'); await c.tap(W('change2', 'отменить') + 0.2, ANY, 'Отменить заказ', 'stop'); await c.tap(W('change2', 'причину') - 0.1, ANY, 'Клиент передумал', 'why'); await c.tap(W('change2', 'есть') + 0.05, B, 'Отменить заказ', 'yes'); await c.tap(c.beat('change2').to + 0.2, ANY, 'Вернуть', 'undo'); } },
  ask: { start: '13:28', setup: 'ready', before: async (f) => { await order(7)(f); await open(f, 'Стейк из говядины'); }, marks: { a4: [B, 'Отменить'], why: ['input,textarea', 'Причина отмены'], send: [B, 'Отправить заявку'] },
    async play(c) { await c.tap(W('change3', 'обычно') - 0.05, B, 'Отменить', 'a4'); await c.tap(W('change3', 'причину') - 0.25, 'input,textarea', 'Причина отмены', 'why'); await c.type('Гость передумал', 55); await c.tap(c.beat('change3').to + 0.05, ANY, 'Отправить заявку', 'send'); } },
  pencil: { start: '13:31', setup: 'cook', marks: { mine: t(5), ...BAR, pen: [B, 'Редактировать'], close: ['div', 'Закрыть стол', 0, true], carry: ['div', 'Перенести стол', 0, true], give: ['div', 'Передать стол', 0, true], eight: [B, '8'], go: [B, 'Перенести'] },
    async play(c) {
      await c.tap(W('move1', 'откройте') + 0.2, ...t(5), 'mine'); await c.tap(W('move1', 'вернитесь') + 0.3, TAB, 'Столы', 'tables'); await c.tap(W('move1', 'карандаш') + 0.05, B, 'Редактировать', 'pen');
      await c.tap(c.beat('move2').to + 0.15, ANY, 'Перенести стол', 'carry'); await c.tap(c.beat('move2').to + 1.2, ANY, '=8', 'eight'); await c.tap(c.beat('move2').to + 1.95, B, 'Перенести', 'go');
    } },
  join: { start: '13:33', setup: 'join', before: order(), marks: { change: [B, 'Изменить'], all: [ANY, 'Выбрать все'], other: [ANY, 'Перенести на другой стол'], six: [B, 'Стол 6'], hint: ['div', 'Все блюда добавятся', 0, true], go: [B, 'Перенести'] },
    async play(c) { await c.tap(W('move3', 'откройте') + 0.25, ANY, 'Изменить', 'change'); await c.tap(W('move3', 'выберите') - 0.05, ANY, 'Выбрать все', 'all'); await c.tap(W('move3', 'блюда') + 0.15, ANY, 'Перенести на другой стол', 'other'); await c.tap(c.beat('move3').to + 0.15, B, 'Стол 6', 'six'); await c.tap(c.beat('move3').to + 1.0, B, 'Перенести', 'go'); } },
  bill: { start: '13:40', setup: 'served', before: order(), marks: { bill: [B, 'Счёт'], wait: ['div', 'Ожидаем подтверждение', 0, true], done: ['div', 'Ваш счёт распечатан', 0, true] },
    async play(c) { await c.tap(W('pay1', 'нажмите') + 0.3, B, 'Счёт', 'bill'); await c.at(W('pay1', 'увидите') + 0.05, edu('printed()')); } },
  pay: { start: '13:44', setup: 'sale', before: order(), marks: { pay: [B, 'Перейти к оплате'], sale: ['div', 'Счастливые часы', 1, true], sum: ['div', 'К оплате', 1, true], code: [B, 'QR-код'], picture: ['img', undefined, 0, true], done: [B, 'Оплачено'] },
    async play(c) { await c.tap(W('pay2', 'перейти') + 0.3, B, 'Перейти к оплате', 'pay'); await c.tap(c.beat('pay3').to + 0.1, B, 'Оплачено', 'done'); } },
  cash: { start: '13:46', setup: 'served', before: async (f) => { await order()(f); await open(f, 'Перейти к оплате'); }, marks: { cash: [B, 'Наличные'], take: [B, 'Принять оплату'], ok: ['div', 'Оплата принята', 0, true], ready: [B, 'Готово'] },
    async play(c) { await c.tap(W('pay4', 'наличные'), B, 'Наличные', 'cash'); await c.tap(W('pay4', 'принять') + 0.3, B, 'Принять оплату', 'take'); await c.tap(W('pay4', 'стол') + 0.15, B, 'Готово', 'ready'); await c.tap(c.beat('pay4').to + 0.05, TAB, 'Столы', 'tables'); } },
  mixed: { start: '13:48', setup: 'served', before: async (f) => { await order()(f); await open(f, 'Перейти к оплате'); }, marks: { mixed: [B, 'Смешанная'], cash: ['input', 'Наличные'], card: ['input', 'Карта'], left: ['div', 'Осталось', 1, true], done: [B, 'Оплачено'] },
    async play(c) { await c.tap(W('pay5', 'смешанная') + 0.1, B, 'Смешанная', 'mixed'); await c.tap(W('pay5', 'введите') + 0.2, 'input', 'Наличные', 'cash'); await c.type('700', 190); await c.tap(c.beat('pay5').to + 0.1, B, 'Оплачено', 'done'); } },
  split: { start: '13:50', setup: 'served', before: order(), marks: { split: [B, 'Разделить счёт'], s1: ['[role=menuitem]', 'По позициям'], s2: ['[role=menuitem]', 'По сумме'], s3: ['[role=menuitem]', 'Поровну'], one: [B, 'Оплатить'] },
    async play(c) { await c.tap(W('pay6', 'разделите') + 0.2, B, 'Разделить счёт', 'split'); await c.tap(c.beat('pay6').to + 0.05, '[role=menuitem]', 'Поровну', 's3'); } },
  register: { start: '13:52', setup: 'register', before: order(), marks: { bill: [B, 'Счёт'], state: ['div', 'Итого', 1, true] }, async play(c) { await c.tap(W('pay7', 'отправьте') + 0.25, B, 'Счёт', 'bill'); } },
  closed: { start: '14:05', setup: 'paid', marks: { ...BAR, last: ['[aria-label]', 'Последний закрытый заказ'], card: ['div', 'Стол 5', 2, true], again: [B, 'Повторить печать чека'] },
    async play(c) { await c.tap(c.beat('after1').at - 0.2, TAB, 'Заказы', 'orders'); await c.tap(W('after1', 'из') + 0.1, 'div', 'Стол 5', 'card'); await c.tap(c.beat('after1').to - 0.5, ANY, 'Повторить печать', 'again'); } },
  refund: { start: '14:07', setup: 'paid', before: order(), marks: { change: [B, 'Изменить'], back: [ANY, 'Возврат'], manty: ['[role=checkbox]', 'Манты', 0, true], reason: ['textarea'], send: [ANY, '=Запросить возврат', 0, true] },
    async play(c) { await c.tap(c.beat('after2').at - 0.1, ANY, 'Изменить', 'change'); await c.tap(W('after2', 'выберите') - 0.05, ANY, 'Манты', 'manty'); await c.tap(W('after2', 'блюдо') + 0.25, ANY, '=Возврат', 'back');
      await c.tap(W('after2', 'отправьте') - 0.1, 'textarea', undefined, 'reason'); await c.type('Гость не дождался', 45); await c.tap(W('after2', 'это') + 0.45, ANY, '=Запросить возврат', 'send');
    } },
  radio: { start: '14:20', setup: 'day', marks: { radio: ['[aria-label]', 'Рация'], who: ['[role=tablist]', 'Каналы рации'], talk: [B, 'Нажмите и удерживайте'] },
    async play(c) { await c.tap(W('fin1', 'рация') + 0.1, '[aria-label]', 'Рация', 'radio', { dx: -18 }); await c.tap(W('fin1', 'удерживайте') + 0.05, B, 'Нажмите и удерживайте', 'talk', { hold: 2300 }); } },
  cabinet: { start: '17:40', setup: 'cabinet', async before(f) { await open(f, [TAB, 'Профиль']); await open(f, 'Айгерим'); }, marks: { lang: ['div', 'Язык', 1, true], theme: ['[role=switch]', 'Тема', 1], voice: [B, 'Настройки озвучки'], stats: ['div', 'Выручка', 1, true], asks: ['div', 'Заявки', 1, true] },
    async play(c) { await c.tap(W('fin2', 'тёмная') + 0.2, '[role=switch]', 'Тема', 'dark'); await c.scroll(W('fin2', 'ниже') - 0.1, 330, 0.8); await c.scroll(W('fin2', 'выручка') + 0.15, 330, 0.8); } },
  finish: { start: '18:20', setup: 'finish', marks: { ...BAR, end: [B, 'Завершить смену'], time: ['div', 'Отработано', 1, true], count: ['div', 'Закрыто заказов', 1, true], sum: ['div', 'Сумма', 1, true] },
    async play(c) { await c.tap(W('fin3', 'закройте'), TAB, 'Профиль', 'profile'); await c.tap(W('fin3', 'завершить') + 0.4, B, 'Завершить смену', 'end'); } },
};

for (const [turn, name] of names.split(',').entries()) {
  const clip = CLIPS[name], span = T.clips.find((c) => c.name === name), began = Date.now(), J = JSON.stringify;
  const f = await shooter({ name, out: path.join(S, look ? 'look' : 'shots'), url: `http://127.0.0.1:${port}/`, port: +port + 1000 + turn, scale: look ? 1.2 : +scale, fps: 30, start: `2026-12-24T${clip.start}:00`, before: before(SETUPS[clip.setup]) });
  if (look) { f.window = [Infinity, Infinity]; f.setFps(15); }
  const ms = (x) => (x - span.from) * 1000; let shots = 0;
  const still = async (why) => { if (!look) return; await f.still(path.join(S, 'look', name, `${String(++shots).padStart(2, '0')}.png`)); f.pics = [...(f.pics ?? []), why]; for (const k of Object.keys(await f.run(`__marks(${J(clip.marks)})`))) (f.seenMarks ??= new Set()).add(k); };
  const smooth = (k) => (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2);
  const c = {
    f, from: span.from, beat: T.beat, to: async (x) => { const left = ms(Math.min(x, span.to)) - f.now; if (left > 1) await f.film(left); if (left < -120) (f.late ??= []).push(`${Math.round(-left)} мс к ${x.toFixed(1)}`); },
    /** В эту секунду что-то случилось: кухня приготовила, пропала связь. */
    async at(x, js, label) { await c.to(x); await still(`до ${js.slice(8, 30)}`); const n = label ?? js.match(/^eduFilm\.(\w+)/)[1]; f.cue(f.cues[n] === undefined ? n : `${n}1`); await f.run(js); },
    async tap(x, sel, text, label, more) { await c.to(x); await still(label); await f.tap(sel, text, { hold: 100, name: label, last: true, ...more }); },
    async type(text, gap) { await f.type(text, gap); },
    /** Провести пальцем вбок: перелистнуть зал. */
    async swipe(x, a, b, y) { await c.to(x); await still('свайп'); const d = { t: f.now, y, path: [] }; await f.touch('touchStart', a, y); await f.film(34); await f.film(330, async (k) => { const p = a + (b - a) * smooth(k); d.path.push([f.now, p]); await f.touch('touchMove', p, y); }); await f.touch('touchEnd'); d.end = f.now; f.drags.push(d); },
    /** Прокрутить открытый экран на столько-то точек за столько-то секунд. */
    async scroll(x, by, sec) { await c.to(x); await still('прокрутка'); await f.run(`(() => { let e = document.elementFromPoint(195, 420); while (e && !(e.scrollHeight > e.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(e).overflowY))) e = e.parentElement; window.__scroller = e; window.__scrollFrom = e?.scrollTop ?? 0; })()`); await f.film(sec * 1000, async (k) => { await f.run(`__scroller && (__scroller.scrollTop = __scrollFrom + ${by * smooth(k)})`); }); },
  };
  try {
    f.marks = clip.marks;
    for (let i = 0; i < 600 && !(await f.run('!!window.eduFilm')); i++) await f.skip(16, 16);
    await f.skip(3600, 60); if (clip.before) await clip.before(f);
    await clip.play(c); await c.to(span.to); await still('конец');
    if (look) { console.log(name, 'снимки:', f.pics.join(' | ')); console.log('  не найдены части:', Object.keys(clip.marks).filter((k) => !f.seenMarks.has(k)).join(' ') || 'нет таких', f.late ? `| опоздания: ${f.late.join(', ')}` : ''); }
  } catch (e) { console.log('ОШИБКА', name, e.message.slice(0, 200)); await still('ошибка'); if (look) console.log('  ', (await f.run('__texts()').catch(() => '')).slice(0, 700)); }
  const lost = await f.run('JSON.stringify([...new Set(window.__MISSING??[])])').catch(() => ''); if (lost && lost !== '[]') console.log('  без ответа:', lost);
  await f.done(); if (!look) console.log(name, 'снято за', Math.round((Date.now() - began) / 1000), 'с');
  await new Promise((r) => setTimeout(r, 300));
}
server.close(); process.exit();
