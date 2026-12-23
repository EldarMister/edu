// Stands in for what the backup needs from outside: pg_dump, pg_restore and Google Drive. The scenario comes from env.
const childProcess = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = childProcess;
const state = process.env.FAKE_STATE;
const count = (name) => {
  const file = path.join(state, name);
  const next = (fs.existsSync(file) ? Number(fs.readFileSync(file, 'utf8')) : 0) + 1;
  fs.writeFileSync(file, String(next));
  return next;
};

childProcess.spawn = (command, args, options) => {
  if (command !== 'pg_dump' && command !== 'pg_restore') return spawn(command, args, options);
  let script;
  if (command === 'pg_restore') {
    script = `console.log(${JSON.stringify(process.env.FAKE_EMPTY ? '; Archive' : '; Archive\n4001; 0 16400 TABLE DATA public orders postgres\n4002; 0 16401 TABLE DATA public users postgres')})`;
  } else if (count('dumps') <= Number(process.env.FAKE_DUMP_FAILURES ?? 0)) {
    script = `console.error('connection to server at "db.secret-host.net" (10.20.30.40), port 45678 failed: server closed the connection'); process.exit(1)`;
  } else {
    script = `require('fs').writeFileSync(${JSON.stringify(args[args.indexOf('--file') + 1])}, 'PGDMP' + 'x'.repeat(200000))`;
  }
  return spawn(process.execPath, ['-e', script], options);
};

const drive = path.join(state, 'drive.json');
const files = () => (fs.existsSync(drive) ? JSON.parse(fs.readFileSync(drive, 'utf8')) : []);
const save = (list) => fs.writeFileSync(drive, JSON.stringify(list));
const answer = () => { if (process.env.FAKE_DRIVE === 'revoked') { count('drive-tries'); throw new Error('invalid_grant'); } };
const google = {
  auth: { OAuth2: class { setCredentials() {} }, JWT: class {} },
  drive: () => ({
    files: {
      async create({ requestBody: { name }, media: { body } }) {
        answer();
        let size = 0;
        for await (const part of body) size += part.length;
        if (process.env.FAKE_DRIVE_ROOM && files().length >= Number(process.env.FAKE_DRIVE_ROOM)) {
          throw new Error("The user's Drive storage quota has been exceeded.");
        }
        save([...files(), { id: name, name, createdTime: new Date().toISOString() }]);
        return { data: { id: name, size: String(size) } };
      },
      async list() { answer(); return { data: { files: files() } }; },
      async delete({ fileId }) { save(files().filter(({ id }) => id !== fileId)); return {}; },
    },
  }),
};
require.cache[require.resolve('googleapis')] = { id: 'googleapis', loaded: true, exports: { google } };
