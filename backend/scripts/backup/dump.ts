import { spawn } from 'child_process';
import { withRetries, type Logger } from './log';

type Connection = { host: string; port: string; database: string; user: string; password: string };

export function parseDatabaseUrl(rawUrl: string): Connection {
  // The address is a secret, and the error of `new URL` repeats it.
  const url = URL.canParse(rawUrl) ? new URL(rawUrl) : null;
  const database = decodeURIComponent(url?.pathname.replace(/^\//, '') ?? '');
  if (!url?.hostname || !database || !url.username) {
    throw new Error('BACKUP_DATABASE_URL must include host, user, and database name');
  }
  return {
    host: url.hostname,
    port: url.port || '5432',
    database,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
  };
}

/** pg_dump names the server in its errors, and the log of the workflow is open to everyone. */
export function withoutAddress(text: string, { host, port, password }: Connection) {
  let safe = text.split(host).join('***');
  if (password) safe = safe.split(password).join('***');
  return safe
    .replace(/\b\d{1,3}(\.\d{1,3}){3}\b/g, '***')
    .replace(/\((?:[0-9a-f]*:){2,}[0-9a-f]*\)/gi, '(***)')
    .replace(new RegExp(`port ${port}\\b`, 'g'), 'port ***');
}

/** Runs a program to its end and returns what it printed; its complaint becomes the error. */
export function run(command: string, args: string[], env: NodeJS.ProcessEnv = process.env): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    let complaint = '';
    child.stdout.on('data', (chunk) => { output += chunk; });
    child.stderr.on('data', (chunk) => { complaint += chunk; });
    child.on('error', reject);
    child.on('close', (code) => (code === 0
      ? resolve(output)
      : reject(new Error(`${command.split(/[\\/]/).pop()} exited with code ${code}: ${complaint.trim().slice(-500)}`))));
  });
}

/** Copies the whole database into a file and makes sure the file can be read back. */
export async function dumpDatabase(databaseUrl: string, filePath: string, logger: Logger, waitMs?: number) {
  const connection = parseDatabaseUrl(databaseUrl);
  const env = {
    ...process.env,
    PGPASSWORD: connection.password,
    PGSSLMODE: process.env.BACKUP_PGSSLMODE ?? 'require',
    PGCONNECT_TIMEOUT: '30',
  };
  await withRetries('pg_dump', async () => {
    try {
      await run(process.env.PG_DUMP_BIN ?? 'pg_dump', [
        '--format=custom', '--compress=9', '--no-owner', '--no-acl',
        '--host', connection.host, '--port', connection.port,
        '--username', connection.user, '--dbname', connection.database,
        '--file', filePath,
      ], env);
    } catch (error) {
      throw new Error(withoutAddress((error as Error).message, connection));
    }
  }, logger, { waitMs });

  const contents = await run(process.env.PG_RESTORE_BIN ?? 'pg_restore', ['--list', filePath]);
  const tables = contents.split('\n').filter((line) => / TABLE DATA /.test(line)).length;
  if (tables === 0) throw new Error('the copy has no tables in it');
  return tables;
}
