// Разведка: снимки экранов без съёмки.  node shoot/look.mjs <папка> <порт> <что>...
import path from 'node:path';
import { serve } from '../lib/chrome.mjs';
import { shooter } from './shooter.mjs';
const [S, base, ...names] = process.argv.slice(2);
const NAMED = { session: 'demo', 'push-asked': 'yes', 'demo.name': JSON.stringify({ firstName: 'Айбек', lastName: 'Токтосунов', birthday: '1998-05-31' }) };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const LOOK = {
  async name(f, s) {
    for (let i = 0; i < 120 && !(await f.run(`!!document.querySelector('[aria-label="ordo +"]')`)); i++) await f.skip(17);
    await f.skip(2500); await s('sign');
    await f.tap('[role=button]', 'Продолжить с Google', { record: false }); await f.skip(1000); await s('name');
    await f.tap('input', 'Имя', { record: false }); await f.run('1'); for (const c of 'Айбек') { await f.key(c); await f.skip(60); }
    await f.tap('input', 'Фамилия', { record: false }); for (const c of 'Токтосунов') { await f.key(c); await f.skip(60); }
    await f.tap('[role=button]', 'День рождения', { record: false }); await f.skip(700); await s('year');
    await f.tap('[role=button]', '=1998', { record: false }); await f.skip(500); await s('month');
    await f.tap('[role=button]', 'Май 1998', { record: false }); await f.skip(500); await s('day');
    await f.tap('[role=button]', '31 мая 1998', { record: false }); await f.skip(400); await s('picked');
    await f.tap('[role=button]', 'Выбрать: 31', { record: false }); await f.skip(700); await s('born');
    await f.tap('[role=button]', 'Продолжить', { record: false }); await f.skip(1800); await s('notify');
    await f.tap('[role=button]', 'Разрешить', { record: false }); await f.skip(1500); await s('home');
  },
  async place(f, s) {
    await f.skip(2300); await s('home');
    await f.tap('[role=tab]', 'Рестораны', { record: false }); await f.skip(1000); await s('list');
    await f.tap('[role=button]', 'Маанай Mood', { record: false, last: true }); await f.skip(700); await wait(4000); await f.skip(900); await s('place');
    await f.wheel(195, 600, 420); await f.skip(600); await s('scroll1');
    await f.wheel(195, 600, 420); await f.skip(600); await s('scroll2');
    await f.wheel(195, 600, 900); await f.skip(600); await s('scroll3');
    await f.wheel(195, 600, -1300); await f.skip(800); await s('back');
    await f.tap('[role=button]', 'Стейк из говядины', { record: false }); await f.skip(900); await wait(1500); await f.skip(500); await s('dish');
  },
};
const server = await serve({ '/': path.join(S, 'web') }, +base);
await Promise.all(names.map(async (name, i) => {
  const f = await shooter({ name: `look-${name}`, out: path.join(S, 'shots'), url: `http://127.0.0.1:${base}/`, port: +base + 1000 + i, scale: 1.5, storage: name === 'name' ? {} : NAMED });
  let n = 0;
  try { await LOOK[name](f, (as) => f.still(path.join(S, 'look', `${name}-${++n}-${as}.png`))); } catch (e) { console.log(name, e.message); await f.still(path.join(S, 'look', `${name}-fail.png`)); }
  console.log(name, f.errors().slice(0, 4)); f.close();
}));
server.close(); process.exit();
