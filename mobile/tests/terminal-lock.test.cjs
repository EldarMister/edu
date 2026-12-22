const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const transpile = file => ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src', file), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true },
}).outputText;

function load(file, modules) {
  const module = { exports: {} };
  vm.runInNewContext(transpile(file), { module, exports: module.exports, require: name => {
    if (!(name in modules)) throw new Error(`unexpected import ${name}`);
    return modules[name];
  } });
  return module.exports;
}

/** lockTerminal.ts over the real till store; the server answer, the session and the side effects are stand-ins. */
function setup(lockAnswer) {
  const saved = new Map();
  const store = load('store/terminalLock.ts', {
    zustand: require('zustand'),
    'zustand/middleware': require('zustand/middleware'),
    'expo-secure-store': {
      getItemAsync: async key => saved.get(key) ?? null,
      setItemAsync: async (key, value) => { saved.set(key, value); },
      deleteItemAsync: async key => { saved.delete(key); },
    },
  });
  const calls = [];
  const session = { user: { id: 'waiter' }, logout: () => { calls.push('logout'); session.user = null; } };
  const lock = load('screens/waiter/lockTerminal.ts', {
    '@/lib/api': { api: { post: async url => { calls.push(`POST ${url}`); return lockAnswer(); } } },
    '@/services/socket': { disconnectSocket: () => calls.push('disconnectSocket') },
    '@/services/push': { unregisterPushDevice: async () => { calls.push('unregisterPushDevice'); } },
    '@/store/auth': { useAuth: { getState: () => session } },
    '@/store/terminalLock': store,
  });
  const till = store.useTerminalLock;
  till.getState().setRegister({ id: 'bar', number: 2, name: 'Бар' });
  return { lock, till, session, calls };
}

test('locking the till keeps the device token even when nobody has a PIN, then signs out', async () => {
  const env = setup(() => ({ data: { deviceToken: 'device-1', staff: [] } }));
  await env.lock.lockTerminal();
  assert.equal(env.till.getState().deviceToken, 'device-1');
  assert.deepEqual(env.till.getState().register, { id: 'bar', number: 2, name: 'Бар' });
  assert.equal(env.session.user, null);
  assert.deepEqual(env.calls, ['POST /auth/terminal/lock', 'unregisterPushDevice', 'disconnectSocket', 'logout']);
});

test('a failed lock leaves the session alone, so the menu can offer the plain exit', async () => {
  const env = setup(() => { throw new Error('offline'); });
  await assert.rejects(env.lock.lockTerminal(), /offline/);
  assert.equal(env.till.getState().deviceToken, null);
  assert.equal(env.session.user.id, 'waiter');
  assert.deepEqual(env.calls, ['POST /auth/terminal/lock']);
});

test('the plain exit forgets the device token and the PIN user but keeps the picked till', () => {
  const env = setup(() => assert.fail('the exit asks the server nothing'));
  env.till.getState().setDevice('device-1');
  env.till.getState().setPinUser('waiter');
  env.lock.leaveTerminal();
  const state = env.till.getState();
  assert.equal(state.deviceToken, null);
  assert.equal(state.pinUserId, null);
  assert.deepEqual(state.register, { id: 'bar', number: 2, name: 'Бар' });
  assert.equal(env.session.user, null);
  assert.deepEqual(env.calls, ['unregisterPushDevice', 'disconnectSocket', 'logout']);
});

test('the auto-lock leaves the till open when nobody has a PIN to come back with', async () => {
  const empty = setup(() => ({ data: { deviceToken: 'device-1', staff: [] } }));
  assert.equal(await empty.lock.lockTerminal(false), false);
  assert.equal(empty.till.getState().deviceToken, null);
  assert.equal(empty.session.user.id, 'waiter');
  const staffed = setup(() => ({ data: { deviceToken: 'device-1', staff: [{ id: 'anna', name: 'Анна', positionName: null }] } }));
  assert.equal(await staffed.lock.lockTerminal(false), true);
  assert.equal(staffed.till.getState().deviceToken, 'device-1');
  assert.equal(staffed.session.user, null);
});

test('the auto-lock time and the light theme belong to the device and outlive the exit', () => {
  const env = setup(() => assert.fail('the exit asks the server nothing'));
  env.till.getState().setAutoLock(5);
  env.till.getState().setLightTheme(true);
  env.lock.leaveTerminal();
  assert.equal(env.till.getState().autoLockMinutes, 5);
  assert.equal(env.till.getState().lightTheme, true);
});
