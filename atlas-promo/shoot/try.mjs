// Разведка: node shoot/try.mjs <папка> <порт> <сценарий.js>  — снимки по шагам, без записи кадров.
import fs from 'node:fs';
import path from 'node:path';
import { serve } from '../lib/chrome.mjs';
import { shooter } from './shooter.mjs';
const [S, port, script, theme = 'light'] = process.argv.slice(2);
const server = await serve({ '/': path.join(S, process.env.APP ?? 'atlas-web') }, +port);
const f = await shooter({ name: `try-${port}`, out: path.join(S, 'atlas-try'), url: `http://127.0.0.1:${port}/`, port: +port + 1000, theme, scale: 1.5, before: 'window.__HERE=' + (process.env.HERE ?? '{latitude:41.19885,longitude:72.1755}') + ';window.__SETUP=' + (process.env.SETUP ?? '{}') + ';' });
const look = path.join(S, 'atlas-look'); fs.mkdirSync(look, { recursive: true });
const still = (n) => f.still(path.join(look, `${n}.png`));
const texts = () => f.run(`[...document.querySelectorAll('[role=button],[role=radio],[role=tab],input')].filter(e=>{const b=e.getBoundingClientRect();return b.width>0&&b.height>0&&b.top<innerHeight&&b.bottom>0}).map(e=>(e.getAttribute('role')||e.tagName)+': '+(e.getAttribute('aria-label')||e.placeholder||e.textContent).slice(0,60)).join('\\n')`);
try { await (new Function('f', 'still', 'texts', `return (async()=>{${fs.readFileSync(script, 'utf8')}})()`))(f, still, texts); } catch (e) { console.log(e.stack); await still('fail'); console.log(await texts().catch(() => '')); }
if (f.errors?.length) console.log('ошибки:', f.errors.slice(0, 6));
f.close(); server.close(); process.exit();
