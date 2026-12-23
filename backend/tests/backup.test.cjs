require('ts-node/register/transpile-only');
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { expiredCopies } = require('../scripts/backup/retention.ts');
const { parseDatabaseUrl, withoutAddress } = require('../scripts/backup/dump.ts');

const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (days) => new Date(Date.now() - days * DAY).toISOString();
const copy = (days) => ({ id: `edu-pos-prod-${days}`, name: `edu-pos-prod-${days}.dump`, createdAt: daysAgo(days) });

/** An S3 storage in memory that also receives the notifications. */
async function storage(t, { damage = false, down = 0 } = {}) {
  const objects = new Map();
  const messages = [];
  let failures = down;
  const server = http.createServer(async (request, response) => {
    const parts = [];
    for await (const part of request) parts.push(part);
    const body = Buffer.concat(parts);
    const url = new URL(request.url, 'http://localhost');
    if (url.pathname === '/webhook') { messages.push(JSON.parse(body)); response.end(); return; }
    if (failures > 0) { failures--; response.writeHead(400, { 'content-type': 'application/xml' }); response.end('<Error><Code>Busy</Code><Message>busy</Message></Error>'); return; }
    const key = decodeURIComponent(url.pathname.replace(/^\/copies\/?/, ''));
    if (request.method === 'PUT') objects.set(key, { body: damage ? body.subarray(1) : body, at: new Date().toISOString() });
    else if (request.method === 'DELETE') { objects.delete(key); response.writeHead(204); }
    else if (key) { response.end(objects.get(key).body); return; }
    else {
      response.setHeader('content-type', 'application/xml');
      response.end(`<?xml version="1.0"?><ListBucketResult><IsTruncated>false</IsTruncated>${[...objects]
        .filter(([name]) => name.startsWith(url.searchParams.get('prefix')))
        .map(([name, { at }]) => `<Contents><Key>${name}</Key><LastModified>${at}</LastModified></Contents>`).join('')}</ListBucketResult>`);
      return;
    }
    response.end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const address = `http://127.0.0.1:${server.address().port}`;
  return {
    objects, messages, address,
    env: { BACKUP_S3_ENDPOINT: address, BACKUP_S3_BUCKET: 'copies', BACKUP_S3_ACCESS_KEY_ID: 'key', BACKUP_S3_SECRET_ACCESS_KEY: 's3-secret-key', BACKUP_S3_PATH_STYLE: '1' },
  };
}

const drive = { GOOGLE_DRIVE_FOLDER_ID: 'folder', GOOGLE_DRIVE_CLIENT_ID: 'id', GOOGLE_DRIVE_CLIENT_SECRET: 'secret', GOOGLE_DRIVE_REFRESH_TOKEN: 'token' };

async function backup(t, place, env) {
  const state = env.FAKE_STATE ?? fs.mkdtempSync(path.join(os.tmpdir(), 'edu-pos-backup-test-'));
  t.after(() => fs.rmSync(state, { recursive: true, force: true }));
  const child = spawn(process.execPath, [
    '-r', 'ts-node/register/transpile-only', '-r', path.join(__dirname, 'backup/preload.cjs'), path.join(__dirname, '../scripts/backup-postgres.ts'),
  ], {
    cwd: path.join(__dirname, '..'),
    env: {
      PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: os.tmpdir(), TMPDIR: os.tmpdir(),
      BACKUP_DATABASE_URL: 'postgresql://owner:p%40ss-word@db.secret-host.net:45678/railway',
      BACKUP_FAILURE_WEBHOOK_URL: `${place.address}/webhook`, BACKUP_NOTIFY_ON_SUCCESS: '1', BACKUP_RETRY_WAIT_MS: '1',
      ...env, FAKE_STATE: state,
    },
  });
  let log = '';
  child.stdout.on('data', (part) => { log += part; });
  child.stderr.on('data', (part) => { log += part; });
  const code = await new Promise((resolve) => child.on('close', resolve));
  for (const secret of ['secret-host', '10.20.30.40', '45678', 'p@ss-word', 'p%40ss-word', 's3-secret-key']) {
    assert.ok(!log.includes(secret), `the log is open to everyone and must not show ${secret}:\n${log}`);
  }
  const counted = (name) => Number(fs.existsSync(path.join(state, name)) ? fs.readFileSync(path.join(state, name), 'utf8') : 0);
  const inDrive = () => (fs.existsSync(path.join(state, 'drive.json')) ? JSON.parse(fs.readFileSync(path.join(state, 'drive.json'), 'utf8')) : []);
  return { code, log, message: place.messages.at(-1), counted, inDrive };
}

test('copies older than the term go, the seven newest stay whatever their age', () => {
  const daily = Array.from({ length: 40 }, (_, day) => copy(day + 0.5));
  assert.deepEqual(expiredCopies(daily, 30).map(({ id }) => id), daily.slice(30).map(({ id }) => id));
  const afterOutage = [copy(0), ...Array.from({ length: 10 }, (_, day) => copy(40 + day))];
  assert.deepEqual(expiredCopies(afterOutage, 30).map(({ id }) => id), afterOutage.slice(7).map(({ id }) => id));
});

test('the address of the database is cut out of errors and never repeated for a broken one', () => {
  const connection = parseDatabaseUrl('postgresql://owner:hush@db.host.net:5433/railway');
  assert.equal(
    withoutAddress('server at "db.host.net" (2a02:6b8::2:242), port 5433 failed: hush', connection),
    'server at "***" (***), port *** failed: ***',
  );
  assert.throws(() => parseDatabaseUrl('hidden-address'), (error) => !error.message.includes('hidden-address'));
});

test('the copy is saved in both places and the message says so', async (t) => {
  const place = await storage(t);
  const { code, message, inDrive } = await backup(t, place, { ...place.env, ...drive });
  assert.equal(code, 0);
  assert.equal(message.status, 'ok');
  assert.match(message.message, /^✅ Копия базы сохранена\nedu-pos-prod-.*\.dump, 0,2 МБ\nХранилище Railway, Google Диск$/);
  assert.deepEqual([...place.objects.keys()], inDrive().map(({ name }) => name));
  assert.equal([...place.objects.values()][0].body.length, 200005);
});

test('a revoked Google key costs only the Google copy and is not tried again', async (t) => {
  const place = await storage(t);
  const { code, message, counted } = await backup(t, place, { ...place.env, ...drive, FAKE_DRIVE: 'revoked' });
  assert.equal(code, 0);
  assert.equal(place.objects.size, 1);
  assert.equal(message.status, 'partial');
  assert.match(message.message, /✅ Хранилище Railway\n❌ Google Диск: invalid_grant\nКлюч Google истёк/);
  assert.equal(counted('drive-tries'), 1);
});

test('without a second place a revoked Google key fails the run', async (t) => {
  const place = await storage(t);
  const { code, message } = await backup(t, place, { ...drive, FAKE_DRIVE: 'revoked' });
  assert.equal(code, 1);
  assert.equal(message.status, 'failed');
});

test('a full Google Drive gives up expired copies for the new one', async (t) => {
  const place = await storage(t);
  const state = fs.mkdtempSync(path.join(os.tmpdir(), 'edu-pos-backup-test-'));
  const old = Array.from({ length: 9 }, (_, day) => copy(35 + day));
  fs.writeFileSync(path.join(state, 'drive.json'), JSON.stringify(old.map(({ id, name, createdAt }) => ({ id, name, createdTime: createdAt }))));
  const { code, message, inDrive } = await backup(t, place, { ...drive, FAKE_DRIVE_ROOM: '9', FAKE_STATE: state });
  assert.equal(code, 0, message.message);
  assert.equal(message.status, 'ok');
  assert.equal(inDrive().length, 7);
});

test('a dropped connection to the database is tried again', async (t) => {
  const place = await storage(t);
  const { code, message, counted } = await backup(t, place, { ...place.env, FAKE_DUMP_FAILURES: '2' });
  assert.equal(code, 0);
  assert.equal(message.status, 'ok');
  assert.equal(counted('dumps'), 3);
});

test('a database that does not answer, or a copy without tables, is a failure and saves nothing', async (t) => {
  const place = await storage(t);
  const [dead, empty] = await Promise.all([
    backup(t, place, { ...place.env, FAKE_DUMP_FAILURES: '9' }), backup(t, place, { ...place.env, FAKE_EMPTY: '1' }),
  ]);
  assert.deepEqual([dead.code, empty.code, place.objects.size], [1, 1, 0]);
  assert.equal(place.messages.length, 2);
  for (const { status, message } of place.messages) {
    assert.equal(status, 'failed');
    assert.ok(!message.includes('secret-host'));
  }
});

test('the storage is tried again after a blink, and a damaged copy is not called saved', async (t) => {
  const [blink, damaged] = await Promise.all([storage(t, { down: 1 }), storage(t, { damage: true })]);
  const [passed, failed] = await Promise.all([backup(t, blink, blink.env), backup(t, damaged, damaged.env)]);
  assert.equal(passed.code, 0);
  assert.equal(failed.code, 1);
  assert.match(failed.message.message, /Хранилище Railway: the stored copy differs from the file/);
});

test('half-set keys of one place do not cost the copy in the other', async (t) => {
  const place = await storage(t);
  const { code, message } = await backup(t, place, { ...drive, BACKUP_S3_BUCKET: 'copies' });
  assert.equal(code, 0);
  assert.equal(message.status, 'partial');
  assert.match(message.message, /✅ Google Диск\n❌ Хранилище Railway: BACKUP_S3_ENDPOINT/);
});

test('an encrypted copy opens with the command from the instructions', { skip: spawnSync('openssl', ['version']).status !== 0 }, async (t) => {
  const place = await storage(t);
  await backup(t, place, { ...place.env, BACKUP_ENCRYPTION_PASSWORD: 'long' });
  const [[name, { body }]] = place.objects;
  assert.match(name, /\.dump\.enc$/);
  const opened = spawnSync('openssl', ['enc', '-d', '-aes-256-cbc', '-pbkdf2', '-iter', '200000', '-pass', 'pass:long'], { input: body });
  assert.equal(opened.stdout.subarray(0, 5).toString(), 'PGDMP');
});
