// Разведка: node shoot/try.mjs <папка> <порт> <сценарий.js> — снимки по шагам, без записи кадров. В сценарии: await T('Плов'); await still('1').
import fs from 'node:fs';
import path from 'node:path';
import { serve } from '../../atlas-promo/lib/chrome.mjs';
import { shooter } from '../../atlas-promo/shoot/shooter.mjs';
import { before } from './session.mjs';
import { SETUPS } from './data.mjs';
const [S, port, script] = process.argv.slice(2), text = fs.readFileSync(script, 'utf8'), setup = SETUPS[text.match(/^\/\/ (\w+)/)?.[1] ?? 'day'];
const server = await serve({ '/': path.join(S, 'site') }, +port);
const f = await shooter({ name: `try-${port}`, out: path.join(S, 'try'), url: `http://127.0.0.1:${port}/`, port: +port + 1000, scale: 1.2, start: process.env.START ?? '2026-12-24T12:40:00', before: before(setup) });
const still = (n) => f.still(path.join(S, 'try', `${n}.png`)), texts = async () => console.log('•', await f.run('__texts()'));
/** Коснуться того, что начинается с этих слов, и подождать. */
const T = async (t, wait = 900, sel = '[role],[aria-label],div,input', last = true) => { await f.tap(sel, t, { record: false, last }); await f.skip(wait, 50); };
const O = (js, wait = 900) => f.run(js).then(() => f.skip(wait, 50));
const L = async (t, ms = 700, sel = '[role],[aria-label],div') => { await f.tap(sel, t, { record: false, last: true, hold: ms }); await f.skip(700, 50); };
for (let i = 0; i < 400 && !(await f.run('!!window.eduFilm')); i++) await f.skip(16, 16);
await f.skip(3600, 60);
try { await (new Function('f', 'still', 'texts', 'T', 'L', 'O', `return (async()=>{${text}})()`))(f, still, texts, T, L, O); } catch (e) { console.log(e.message.slice(0, 300), e.stack.match(/<anonymous>:(\d+)/)?.[1]); await still(`fail-${port}`); await texts().catch(() => ''); }
console.log('без ответа:', await f.run('JSON.stringify([...new Set(window.__MISSING??[])])'));
if (f.errors?.length) console.log('ошибки:', JSON.stringify(f.errors.slice(0, 6)).slice(0, 600));
f.close(); server.close(); process.exit();
