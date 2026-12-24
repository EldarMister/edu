import { spawn } from 'child_process';
import { createCipheriv, pbkdf2, randomBytes } from 'crypto';
import { existsSync } from 'fs';
import { mkdtemp, readFile, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { promisify } from 'util';

/** pg_dump той же версии, что и база, вместе со своими библиотеками: их кладёт в сборку railpack.json. */
const TOOLS = '/opt/postgres-tools';

export type DatabaseCopy = { content: Buffer; tables: number };

/** Снимает копию всей базы, убеждается, что она читается, и шифрует её паролем. */
export async function copyDatabase(databaseUrl: string, password: string): Promise<DatabaseCopy> {
  const folder = await mkdtemp(join(tmpdir(), 'edu-pos-backup-'));
  const file = join(folder, 'database.dump');
  try {
    await runTool('pg_dump', ['--format=custom', '--compress=9', '--no-owner', '--no-acl', '--file', file], connectionOf(databaseUrl));
    const contents = await runTool('pg_restore', ['--list', file]);
    const tables = contents.split('\n').filter((line) => line.includes(' TABLE DATA ')).length;
    if (!tables) throw new Error('в копии нет таблиц');
    return { content: await encrypt(await readFile(file), password), tables };
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

/** Пароль уходит программе через окружение: аргументы видны в списке процессов. */
function connectionOf(databaseUrl: string): NodeJS.ProcessEnv {
  const url = new URL(databaseUrl);
  return {
    PGHOST: url.hostname,
    PGPORT: url.port || '5432',
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: decodeURIComponent(url.pathname.slice(1)),
    PGSSLMODE: url.searchParams.get('sslmode') ?? 'prefer',
    PGCONNECT_TIMEOUT: '30',
  };
}

function runTool(name: 'pg_dump' | 'pg_restore', args: string[], env: NodeJS.ProcessEnv = {}): Promise<string> {
  // Свой загрузчик и свои библиотеки: программа не зависит от того, на какой системе собран сервер.
  const bundled = existsSync(`${TOOLS}/${name}`);
  const command = bundled ? `${TOOLS}/lib/ld-linux-x86-64.so.2` : name;
  const prefix = bundled ? ['--library-path', `${TOOLS}/lib`, `${TOOLS}/${name}`] : [];
  return new Promise((resolve, reject) => {
    const child = spawn(command, [...prefix, ...args], {
      env: { PATH: process.env.PATH, ...env }, stdio: ['ignore', 'pipe', 'pipe'], timeout: 15 * 60_000,
    });
    let output = '';
    let complaint = '';
    child.stdout!.on('data', (part) => { output += part; });
    child.stderr!.on('data', (part) => { complaint = (complaint + part).slice(-500); });
    child.on('error', (error) => reject(new Error(`${name}: ${error.message}`)));
    child.on('close', (code) => (code === 0 ? resolve(output) : reject(new Error(`${name}: ${complaint.trim() || `код ${code}`}`))));
  });
}

/** Формат `openssl enc -aes-256-cbc -pbkdf2 -iter 200000`: копию можно открыть без EDU POS. */
export async function encrypt(content: Buffer, password: string) {
  const salt = randomBytes(8);
  const key = await promisify(pbkdf2)(password, salt, 200_000, 48, 'sha256');
  const cipher = createCipheriv('aes-256-cbc', key.subarray(0, 32), key.subarray(32));
  return Buffer.concat([Buffer.from('Salted__'), salt, cipher.update(content), cipher.final()]);
}
