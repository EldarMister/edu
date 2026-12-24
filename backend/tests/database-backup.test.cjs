require('ts-node/register/transpile-only');
const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const { EventEmitter } = require('node:events');
const { writeFileSync } = require('node:fs');
const { test, beforeEach } = require('node:test');

// pg_dump и Telegram подменены: проверяется всё, что между ними.
const tools = { failure: null, tables: 2, size: 1000, seen: [] };
const { spawn, spawnSync } = childProcess;
childProcess.spawn = (command, args, options) => {
  if (command !== 'pg_dump' && command !== 'pg_restore') return spawn(command, args, options);
  tools.seen.push({ command, args, env: options.env });
  const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter() });
  setImmediate(() => {
    if (command === 'pg_dump' && tools.failure) child.stderr.emit('data', tools.failure);
    else if (command === 'pg_dump') writeFileSync(args[args.indexOf('--file') + 1], Buffer.alloc(tools.size, 'PGDMP'));
    else child.stdout.emit('data', '; Archive\n' + '4001; 0 16400 TABLE DATA public orders postgres\n'.repeat(tools.tables));
    child.emit('close', command === 'pg_dump' && tools.failure ? 1 : 0);
  });
  return child;
};
const telegram = { sent: [], answers: [] };
global.fetch = async (address, { body }) => {
  const document = body.get('document');
  const sent = { method: address.split('/').at(-1), chat: body.get('chat_id'), text: body.get('text') ?? body.get('caption') };
  if (document) Object.assign(sent, { name: document.name, content: Buffer.from(await document.arrayBuffer()) });
  const answer = telegram.answers.shift();
  if (answer === 'offline') throw new TypeError('fetch failed');
  if (answer) return { ok: false, status: answer.status, json: async () => ({ ok: false, description: answer.description }) };
  telegram.sent.push(sent);
  return { ok: true, status: 200, json: async () => ({ ok: true, result: { document: { file_size: sent.content?.length } } }) };
};

const { DatabaseBackupService, lastNight } = require('../src/backup-bot/database-backup.service.ts');
const { BackupBotService } = require('../src/backup-bot/backup-bot.service.ts');
const { sendFile } = require('../src/backup-bot/telegram.ts');
const { PrismaClient } = require('@prisma/client');

const url = process.env.ORDER_FEATURE_TEST_DATABASE_URL;
if (url && (!['localhost', '127.0.0.1'].includes(new URL(url).hostname) || !new URL(url).pathname.includes('test'))) {
  throw new Error('Only a dedicated local test database is allowed');
}
const HOUR = 3_600_000;

beforeEach(() => {
  Object.assign(tools, { failure: null, tables: 2, size: 1000, seen: [] });
  Object.assign(telegram, { sent: [], answers: [] });
  Object.assign(process.env, {
    TELEGRAM_BOT_TOKEN: 'bot', TELEGRAM_ALLOWED_CHAT_ID: '77,88', BACKUP_ENCRYPTION_PASSWORD: 'long password',
    DATABASE_URL: 'postgresql://owner:p%40ss@db.internal:5433/railway?connection_limit=5',
  });
});

async function service(t, state = {}) {
  const db = new PrismaClient({ datasourceUrl: url });
  t.after(() => db.$disconnect());
  await db.databaseBackupState.update({ where: { id: 1 }, data: { startedAt: null, sentAt: null, failedAt: null, ...state } });
  return { backup: new DatabaseBackupService(db), state: () => db.databaseBackupState.findUnique({ where: { id: 1 } }) };
}

test('the night begins at 03:10 in Bishkek', () => {
  assert.equal(lastNight(new Date('2026-12-23T21:09:59Z')).toISOString(), '2026-12-22T21:10:00.000Z');
  assert.equal(lastNight(new Date('2026-12-23T21:10:00Z')).toISOString(), '2026-12-23T21:10:00.000Z');
  assert.equal(lastNight(new Date('2027-01-01T05:00:00Z')).toISOString(), '2026-12-31T21:10:00.000Z');
});

test('a copy goes to the first allowed chat once a night and opens with openssl', { skip: !url }, async (t) => {
  const { backup, state } = await service(t);
  await backup.scheduled();
  await backup.scheduled();
  assert.equal(telegram.sent.length, 1);
  const [{ method, chat, name, text, content }] = telegram.sent;
  assert.deepEqual([method, chat], ['sendDocument', '77']);
  assert.match(name, /^edu-pos-\d{4}-\d\d-\d\d-\d\d-\d\d\.dump\.enc$/);
  assert.match(text, /^✅ Копия базы от \d\d\.\d\d\.\d{4} в \d\d:\d\d\nТаблиц: 2, 0,0 МБ, под паролем$/);
  assert.ok((await state()).sentAt);
  const [{ args, env }] = tools.seen;
  assert.ok(!args.join(' ').includes('p@ss'));
  assert.deepEqual([env.PGHOST, env.PGPORT, env.PGUSER, env.PGPASSWORD, env.PGDATABASE], ['db.internal', '5433', 'owner', 'p@ss', 'railway']);
  if (spawnSync('openssl', ['version']).status === 0) {
    const opened = spawnSync('openssl', ['enc', '-d', '-aes-256-cbc', '-pbkdf2', '-iter', '200000', '-pass', 'pass:long password'], { input: content });
    assert.deepEqual(opened.stdout, Buffer.alloc(1000, 'PGDMP'));
  }
});

test('two servers at once make one copy', { skip: !url }, async (t) => {
  const { backup } = await service(t);
  const { backup: other } = await (async () => {
    const db = new PrismaClient({ datasourceUrl: url });
    t.after(() => db.$disconnect());
    return { backup: new DatabaseBackupService(db) };
  })();
  await Promise.all([backup.scheduled(), other.scheduled(), backup.scheduled()]);
  assert.equal(telegram.sent.length, 1);
});

test('a copy cut short by a restart is made again half an hour later', { skip: !url }, async (t) => {
  const { backup } = await service(t, { startedAt: new Date(Date.now() - 10 * 60_000) });
  await backup.scheduled();
  assert.equal(telegram.sent.length, 0);
  const { backup: later } = await service(t, { startedAt: new Date(Date.now() - 31 * 60_000) });
  await later.scheduled();
  assert.equal(telegram.sent.length, 1);
});

test('a failure is reported once a night, tried again every hour, and the copy still comes', { skip: !url }, async (t) => {
  const { backup, state } = await service(t, { sentAt: new Date('2026-11-21T02:05:00Z') });
  tools.failure = 'server closed the connection unexpectedly';
  await backup.scheduled();
  await backup.scheduled();
  assert.equal(tools.seen.length, 1, 'not sooner than in an hour');
  assert.equal(telegram.sent.length, 1);
  assert.match(telegram.sent[0].text, /^❌ Копия базы не сделана\npg_dump: server closed the connection unexpectedly\n\nПоследняя копия: 21\.11\.2026 в 08:05\. Пробую снова каждый час\.$/);
  const night = lastNight(new Date());
  await backup.make({ night, silent: true });
  assert.equal(telegram.sent.length, 1, 'the second failure of the night is silent');
  tools.failure = null;
  await backup.scheduled(new Date(Date.now() + HOUR));
  assert.equal(telegram.sent.at(-1).method, 'sendDocument');
  assert.equal((await state()).failedAt, null);
});

test('a copy without tables is a failure', { skip: !url }, async (t) => {
  const { backup, state } = await service(t);
  tools.tables = 0;
  await backup.scheduled();
  assert.match(telegram.sent[0].text, /в копии нет таблиц\n\nГотовых копий ещё не было/);
  assert.equal((await state()).sentAt, null);
});

test('a copy over the limit of Telegram goes in parts that join back', { skip: !url }, async (t) => {
  const { backup } = await service(t);
  tools.size = 50_000_000;
  await backup.scheduled();
  assert.deepEqual(telegram.sent.map(({ name }) => name.slice(-6)), ['.enc.1', '.enc.2']);
  assert.match(telegram.sent[1].text, /Часть 2 из 2$/);
  assert.equal(telegram.sent.reduce((sum, { content }) => sum + content.length, 0) % 16, 0);
});

test('Telegram is tried again after a blink but not after a refusal', async () => {
  telegram.answers = ['offline', { status: 502 }];
  await sendFile(1, 'a', Buffer.from('abc'), '', 1);
  assert.equal(telegram.sent.length, 1);
  telegram.answers = [{ status: 400, description: 'Bad Request: chat not found' }];
  await assert.rejects(sendFile(1, 'a', Buffer.from('abc'), '', 1), /chat not found/);
  assert.equal(telegram.sent.length, 1);
});

test('without a password nothing leaves the server, and /backup says what is missing', { skip: !url }, async (t) => {
  const { backup } = await service(t);
  const bot = new BackupBotService(backup);
  delete process.env.BACKUP_ENCRYPTION_PASSWORD;
  await backup.scheduled();
  assert.equal(telegram.sent.length + tools.seen.length, 0);
  await bot.handleBackupCommand({ chat: { id: 88 } });
  assert.match(telegram.sent[0].text, /BACKUP_ENCRYPTION_PASSWORD/);
});

test('/backup makes a copy at once for an allowed chat only', { skip: !url }, async (t) => {
  const { backup } = await service(t, { sentAt: new Date() });
  const bot = new BackupBotService(backup);
  await bot.handleBackupCommand({ chat: { id: 5 } });
  assert.equal(tools.seen.length, 0);
  await bot.handleBackupCommand({ chat: { id: 88 } });
  assert.deepEqual(telegram.sent.map(({ method, chat }) => [method, chat]), [['sendMessage', '5'], ['sendMessage', '88'], ['sendDocument', '77']]);
});
