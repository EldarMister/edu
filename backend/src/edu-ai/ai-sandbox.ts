import { Worker } from 'node:worker_threads';

/**
 * Песочница для расчётов помощника: маленький JavaScript-движок QuickJS (WebAssembly) в отдельном потоке.
 *
 * Код пишет модель, а на модель могут влиять чужие тексты из базы (комментарии гостей, названия товаров), поэтому
 * он считается недоверенным. Внутри есть только язык и переданные таблицы: ни сети, ни файлов, ни модулей Node,
 * ни переменных окружения. Поток отдельный, чтобы долгий расчёт не задержал кассу, и останавливается по времени.
 */
const CODE_LIMIT = 12_000;
const RESULT_LIMIT = 400_000;
const TIME_MS = 4_000;
const MEMORY_BYTES = 96 * 1024 * 1024;
/** Сколько расчётов идёт одновременно на весь сервер: остальные ждут очереди. */
const PARALLEL = 2;

/** Готовые функции: модель реже ошибается, когда не пишет статистику заново. */
const HELPERS = `
const num = (v) => { const n = typeof v === 'number' ? v : v == null || v === '' ? NaN : Number(v); return Number.isFinite(n) ? n : null; };
const pick = (rows, key) => rows.map((r) => num(typeof key === 'function' ? key(r) : key == null ? r : r[key])).filter((v) => v != null);
const sum = (rows, key) => pick(rows, key).reduce((a, b) => a + b, 0);
const avg = (rows, key) => { const v = pick(rows, key); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
const median = (rows, key) => quantile(rows, 0.5, key);
const quantile = (rows, q, key) => { const v = pick(rows, key).sort((a, b) => a - b); if (!v.length) return null; const p = (v.length - 1) * q, i = Math.floor(p); return v[i] + (v[Math.min(i + 1, v.length - 1)] - v[i]) * (p - i); };
const stdev = (rows, key) => { const v = pick(rows, key); if (v.length < 2) return null; const m = v.reduce((a, b) => a + b, 0) / v.length; return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1)); };
const min = (rows, key) => { const v = pick(rows, key); return v.length ? v.reduce((a, b) => a < b ? a : b) : null; };
const max = (rows, key) => { const v = pick(rows, key); return v.length ? v.reduce((a, b) => a > b ? a : b) : null; };
const round = (v, d = 2) => { const n = num(v); return n == null ? null : Math.round((n + Number.EPSILON * Math.sign(n)) * 10 ** d) / 10 ** d; };
const group = (rows, key) => { const m = new Map(); for (const r of rows) { const k = typeof key === 'function' ? key(r) : r[key]; if (!m.has(k)) m.set(k, []); m.get(k).push(r); } return [...m].map(([key, rows]) => ({ key, rows })); };
const sortBy = (rows, key, desc = false) => [...rows].sort((a, b) => { const x = typeof key === 'function' ? key(a) : a[key], y = typeof key === 'function' ? key(b) : b[key]; if (x == null) return 1; if (y == null) return -1; return (x < y ? -1 : x > y ? 1 : 0) * (desc ? -1 : 1); });
const index = (rows, key) => { const m = {}; for (const r of rows) m[r[key]] = r; return m; };
const growth = (now, before) => before ? round((now - before) / Math.abs(before) * 100, 1) : null;
const trend = (values) => { const n = values.length; if (n < 2) return null; const mx = (n - 1) / 2, my = values.reduce((a, b) => a + b, 0) / n; let a = 0, b = 0, c = 0; values.forEach((y, x) => { a += (x - mx) * (y - my); b += (x - mx) ** 2; c += (y - my) ** 2; }); const slope = a / b; return { slope, intercept: my - slope * mx, r2: c ? a * a / (b * c) : 1, at: (x) => my - slope * mx + slope * x }; };
const correlation = (xs, ys) => { const n = Math.min(xs.length, ys.length); if (n < 2) return null; const mx = xs.slice(0, n).reduce((a, b) => a + b, 0) / n, my = ys.slice(0, n).reduce((a, b) => a + b, 0) / n; let a = 0, b = 0, c = 0; for (let i = 0; i < n; i++) { a += (xs[i] - mx) * (ys[i] - my); b += (xs[i] - mx) ** 2; c += (ys[i] - my) ** 2; } return b && c ? a / Math.sqrt(b * c) : null; };
const date = (v) => new Date(String(v).slice(0, 10) + 'T00:00:00Z');
const addDays = (v, n) => new Date(date(v).getTime() + n * 86400000).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((date(b) - date(a)) / 86400000);
const weekday = (v) => (date(v).getUTCDay() + 6) % 7 + 1;
`;

const WORKER = `
const { parentPort, workerData } = require('node:worker_threads');
(async () => {
  const { newQuickJSWASMModuleFromVariant, shouldInterruptAfterDeadline } = require(workerData.core);
  const variant = require(workerData.variant);
  const QuickJS = await newQuickJSWASMModuleFromVariant(variant.default ?? variant);
  const runtime = QuickJS.newRuntime();
  runtime.setMemoryLimit(workerData.memory);
  runtime.setMaxStackSize(512 * 1024);
  runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + workerData.time));
  const vm = runtime.newContext();
  const input = vm.newString(workerData.input);
  vm.setProp(vm.global, '__input', input);
  input.dispose();
  const result = vm.evalCode(workerData.program);
  if (result.error) {
    const error = vm.dump(result.error);
    parentPort.postMessage({ error: error && error.message ? String(error.name || 'Error') + ': ' + error.message : String(error) });
  } else {
    parentPort.postMessage({ value: vm.dump(result.value) });
  }
})().catch((error) => parentPort.postMessage({ error: String(error && error.message || error) }));
`;

export class SandboxError extends Error {}

let running = 0;
const queue: (() => void)[] = [];
async function slot() {
  if (running >= PARALLEL) await new Promise<void>((resolve) => queue.push(resolve));
  else running++;
}
/** Место сразу передаётся следующему в очереди, поэтому счётчик меняется, только когда ждать некому. */
function release() {
  const next = queue.shift();
  if (next) next(); else running--;
}

/** Выполняет код с таблицами data и возвращает значение, которое он вернул через return. */
export async function runSandbox(code: string, data: Record<string, unknown>, timeMs = TIME_MS): Promise<unknown> {
  if (code.length > CODE_LIMIT) throw new SandboxError('Код слишком длинный. Раздели расчёт на части.');
  const names = Object.keys(data).filter((name) => /^[a-z][a-z0-9_]*$/.test(name));
  const program = `"use strict";(() => { ${HELPERS}
const __data = JSON.parse(__input);
${names.map((name) => `const ${name} = __data.${name};`).join('\n')}
const __result = (() => { ${code}
})();
return JSON.stringify(__result === undefined ? null : __result); })()`;
  await slot();
  try {
    return await new Promise<unknown>((resolve, reject) => {
      const worker = new Worker(WORKER, {
        eval: true, env: {}, stdout: false, stderr: false, resourceLimits: { maxOldGenerationSizeMb: 128 },
        workerData: { program, input: JSON.stringify(data), time: timeMs, memory: MEMORY_BYTES,
          core: require.resolve('quickjs-emscripten-core'), variant: require.resolve('@jitl/quickjs-wasmfile-release-sync') },
      });
      // Запуск потока и движка занимает доли секунды; сам расчёт ограничен внутри, это — страховка от зависания.
      const timer = setTimeout(() => done(new SandboxError('Расчёт идёт слишком долго. Упрости его.')), timeMs + 4_000);
      let settled = false;
      const done = (error: Error | null, value?: unknown) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        void worker.terminate();
        if (error) reject(error); else resolve(value);
      };
      worker.on('error', (error) => done(new SandboxError(error instanceof Error ? error.message : String(error))));
      worker.on('exit', () => done(new SandboxError('Расчёт остановлен: не хватило памяти.')));
      worker.on('message', (message: { error?: string; value?: unknown }) => {
        if (message.error) return done(new SandboxError(/interrupted/.test(message.error) ? 'Расчёт идёт слишком долго. Упрости его.' : message.error.slice(0, 400)));
        const text = typeof message.value === 'string' ? message.value : 'null';
        if (text.length > RESULT_LIMIT) return done(new SandboxError('Результат слишком большой. Верни итоги, а не все строки.'));
        try { done(null, JSON.parse(text)); } catch { done(new SandboxError('Результат нельзя передать как JSON.')); }
      });
    });
  } finally {
    release();
  }
}
