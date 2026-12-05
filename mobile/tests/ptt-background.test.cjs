const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function loadSource(file, modules, globals = {}) {
  const output = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(output, {
    module, exports: module.exports, setTimeout, clearTimeout, AbortController, ...globals,
    require: name => { assert.ok(name in modules, `Unexpected dependency: ${name}`); return modules[name]; },
  });
  return module.exports;
}
const deferred = () => {
  let resolve;
  const promise = new Promise(done => resolve = done);
  return { promise, resolve };
};
const settle = () => new Promise(resolve => setImmediate(resolve));

test('logout cancels a background runtime waiting for native audio initialization', async () => {
  const configuring = deferred();
  const auth = { user: { id: 'staff' }, accessToken: 'token' };
  const listeners = new Map(), flags = [];
  let starts = 0;
  const noop = () => {};
  const { startPttBackgroundRuntime, stopPttBackgroundRuntime } = loadSource('src/features/ptt/backgroundRuntime.ts', {
    'react-native': { AppState: { currentState: 'active' }, Platform: { OS: 'android' }, Vibration: { vibrate: noop } },
    '@react-native-async-storage/async-storage': { getItem: async () => null, setItem: async () => {} },
    'react-native-background-actions': { isRunning: () => false, start: async () => { starts++; }, stop: async () => {} },
    '@/services/socket': { getSocket: () => ({ on: (event, callback) => listeners.set(event, callback), off: event => listeners.delete(event) }) },
    '@/services/socket/events': { SERVER_EVENTS: {} },
    '@/services/kitchenVoice': { kitchenVoice: { enqueue: noop } },
    '@/services/kitchenVoiceSettings': { getKitchenVoiceSettings: () => ({}) },
    '@/services/waiterVoice': { waiterVoice: { enqueue: noop } },
    '@/services/adminVoice': {},
    '@/services/realtimeVoice': {}, '@/services/push': {},
    '@/store/auth': { useAuth: { getState: () => auth } },
    '@/lib/sound': { configureAudioPlayback: () => configuring.promise },
    '@/utils/format': { displayOrderNumber: String },
    './types': { PTT_CHANNELS: [{ key: 'general' }], PTT_EVENTS: { AUDIO_MESSAGE: 'audio' } },
    './backgroundFlag': { setPttBackgroundRuntimeActive: value => flags.push(value) },
  });
  const pending = startPttBackgroundRuntime('general');
  auth.user = null; auth.accessToken = null;
  await stopPttBackgroundRuntime();
  configuring.resolve();
  await pending;
  assert.equal(starts, 0);
  assert.equal(listeners.size, 0);
  assert.ok(!flags.includes(true));
});

