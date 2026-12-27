// Chrome через DevTools и простой сервер файлов: этим пользуются и съёмка экранов, и сборка ролика.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import WebSocket from 'ws';

const EXE = process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export async function openChrome({ profile, port, size = [800, 800], args = [] }) {
  fs.mkdirSync(profile, { recursive: true });
  const proc = spawn(EXE, [
    '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--mute-audio', '--hide-scrollbars',
    `--window-size=${size.join(',')}`, '--enable-gpu', '--ignore-gpu-blocklist', '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding', '--force-color-profile=srgb', ...args, 'about:blank',
  ], { stdio: 'ignore' });
  const kill = () => proc.kill();
  process.on('exit', kill);
  let target;
  for (let i = 0; i < 60 && !target; i++) {
    await wait(200);
    target = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).then((l) => l.find((x) => x.type === 'page')).catch(() => undefined);
  }
  if (!target) { proc.kill(); throw new Error('Chrome не ответил'); }
  const ws = new WebSocket(target.webSocketDebuggerUrl, { maxPayload: 1 << 30 });
  await new Promise((r) => ws.on('open', r));
  let id = 0;
  const waiting = new Map();
  const errors = [];
  ws.on('message', (m) => {
    const d = JSON.parse(m);
    if (d.id) { waiting.get(d.id)?.(d); waiting.delete(d.id); return; }
    if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text);
    if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errors.push(d.params.args.map((a) => a.value ?? a.description).join(' '));
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const i = ++id;
    waiting.set(i, (d) => (d.error ? reject(new Error(`${method}: ${d.error.message}`)) : resolve(d.result)));
    ws.send(JSON.stringify({ id: i, method, params }));
  });
  const run = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception?.description ?? r.exceptionDetails.text).slice(0, 800));
    return r.result.value;
  };
  await send('Page.enable');
  await send('Runtime.enable');
  return { send, run, errors, close: () => { ws.close(); proc.kill(); } };
}

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.mp3': 'audio/mpeg', '.css': 'text/css', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.wav': 'audio/wav', '.jpeg': 'image/jpeg', '.ico': 'image/x-icon',
};
/** `roots` — откуда отдавать: { '/': папка, '/shots/': папка }. Неизвестный путь без расширения отдаёт index.html. */
export function serve(roots, port) {
  const list = Object.entries(roots).sort((a, b) => b[0].length - a[0].length);
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    const [at, root] = list.find(([p]) => url.startsWith(p));
    let file = path.join(root, url.slice(at.length));
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(root, 'index.html');
    if (!fs.existsSync(file)) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((r) => server.listen(port, '127.0.0.1', () => r(server)));
}
