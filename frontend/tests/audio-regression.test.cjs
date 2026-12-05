const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(relativePath, globals = {}, requireMock = require) {
  const source = fs.readFileSync(path.join(__dirname, '..', relativePath), 'utf8');
  const code = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const exports = {};
  vm.runInNewContext(code, { exports, require: requireMock, console, ...globals });
  return exports;
}
const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

test('waiter signal and speech preferences are independent and saved per account', () => {
  const storage = new Map();
  const window = { localStorage: {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
  } };
  const loadSettings = () => load('src/services/kitchenVoiceSettings.ts', { window });
  const settings = loadSettings();
  settings.saveWaiterVoiceSettings('first', { notificationsEnabled: false });
  settings.saveWaiterVoiceSettings('second', { voiceEnabled: false });
  const restored = loadSettings();
  assert.equal(restored.waiterNotificationSoundEnabled('first'), false);
  assert.equal(restored.getWaiterVoiceSettings('first').voiceEnabled, true);
  assert.equal(restored.waiterNotificationSoundEnabled('second'), true);
  assert.equal(restored.getWaiterVoiceSettings('second').voiceEnabled, false);
  assert.equal(restored.getKitchenVoiceSettings().notificationsEnabled, true);
});

function audioHarness() {
  const elements = [];
  const timers = new Map();
  const listeners = new Map();
  let timerId = 0;
  let gesture = false;
  class Audio {
    paused = true;
    allowed = false;
    duration = 2;
    src = '';
    calls = [];
    constructor() { elements.push(this); }
    setAttribute() {}
    removeAttribute(name) { if (name === 'src') this.src = ''; }
    pause() { this.paused = true; }
    play() {
      this.calls.push(this.src);
      if (gesture) this.allowed = true;
      if (!this.allowed) return Promise.reject(Object.assign(new Error('blocked'), { name: 'NotAllowedError' }));
      this.paused = false;
      this.onplaying?.();
      return Promise.resolve();
    }
  }
  const session = { type: 'auto' };
  const window = {
    setTimeout(fn, delay) { timers.set(++timerId, { fn, delay }); return timerId; },
    addEventListener(type, fn) { listeners.set(type, fn); },
  };
  const document = { visibilityState: 'visible', addEventListener(type, fn) { listeners.set(type, fn); } };
  const api = load('src/lib/audio.ts', {
    Audio, Blob, window, document, navigator: { audioSession: session },
    clearTimeout: (id) => timers.delete(id), btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
  });
  const radioElement = elements.shift();
  return {
    ...api, elements, radioElement, timers, session, listeners,
    gesture(fn) { gesture = true; try { fn(); } finally { gesture = false; } },
  };
}

test('gesture unlock uses valid PCM and reuses the same player after an async TTS response', async () => {
  const h = audioHarness();
  const player = new h.AudioPlayer();
  h.gesture(() => h.unlockAudio());
  const wav = Buffer.from(h.elements[0].src.split(',')[1], 'base64');
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.ok(wav.readUInt32LE(40) > 0);
  assert.equal(wav.readUInt32LE(40), wav.length - 44);
  await flush();
  const playing = player.play('blob:tts', 1.2);
  await flush();
  assert.equal(h.elements.length, 1);
  assert.equal(h.elements[0].paused, false);
  assert.equal(h.elements[0].playbackRate, 1.2);
  h.elements[0].onended();
  await playing;
  assert.equal(h.timers.size, 0);
});

test('blocked notification exposes recovery and retries the real sound on a gesture', async () => {
  const h = audioHarness();
  const player = new h.AudioPlayer();
  const playing = player.play('/sounds/notify.mp3');
  await flush();
  assert.equal(h.audioNeedsGesture(), true);
  h.gesture(() => h.unlockAudio());
  await flush();
  assert.equal(h.audioNeedsGesture(), false);
  assert.equal(h.elements[0].src, '/sounds/notify.mp3');
  assert.equal(h.elements[0].paused, false);
  h.elements[0].onended();
  await playing;
});

test('blocked or interrupted audio cannot leave the voice queue pending forever', async () => {
  const h = audioHarness();
  const player = new h.AudioPlayer();
  const playing = player.play('blob:blocked');
  const rejected = assert.rejects(playing, /Коснитесь/);
  await flush();
  [...h.timers.values()][0].fn();
  await rejected;
  assert.equal(h.elements[0].src, '');
  h.gesture(() => h.unlockAudio());
  await flush();
  const next = player.play('blob:next');
  h.elements[0].onended();
  await next;
});

test('foreground restores paused playback and gestures do not override recording mode', async () => {
  const h = audioHarness();
  h.installAudioUnlock();
  const player = new h.AudioPlayer();
  h.gesture(() => h.unlockAudio());
  await flush();
  h.setAudioRecording(true);
  h.gesture(() => h.unlockAudio());
  assert.equal(h.session.type, 'play-and-record');
  h.setAudioRecording(false);
  assert.equal(h.session.type, 'playback');
  const playing = player.play('blob:voice');
  h.elements[0].pause();
  h.listeners.get('visibilitychange')();
  assert.equal(h.elements[0].paused, false);
  player.stop();
  await playing;
});

test('replacing audio settles the old playback and ignores its delayed rejection', async () => {
  const h = audioHarness();
  const player = new h.AudioPlayer();
  let rejectOld;
  h.elements[0].play = () => new Promise((_, reject) => { rejectOld = reject; });
  const old = player.play('blob:old');
  h.elements[0].play = () => Promise.resolve();
  const next = player.play('blob:next');
  rejectOld(new Error('old decode failure'));
  await flush();
  await old;
  assert.equal(h.elements[0].src, 'blob:next');
  h.elements[0].onended();
  await next;
});

test('quiet radio speech is amplified without clipping, while silence stays silent', () => {
  const h = audioHarness();
  const buffer = (samples) => ({ numberOfChannels: 1, getChannelData: () => samples });
  assert.equal(h.speechGain(buffer([0, 0, 0])), 1);
  assert.equal(h.speechGain(buffer([0.00001, -0.00001])), 1);
  const quiet = h.speechGain(buffer([0.01, -0.02, 0.01]));
  assert.ok(quiet > 1 && quiet <= 8);
  const peaked = h.speechGain(buffer([0.9, 0.01, -0.02]));
  assert.ok(peaked * 0.9 <= 0.95);
});

test('normalized radio WAV preserves sample rate, stereo order, and amplitude headroom', async () => {
  const h = audioHarness();
  const channels = [new Float32Array([0.01, -0.02]), new Float32Array([-0.01, 0.02])];
  const blob = h.normalizedRadioWav({
    numberOfChannels: 2, sampleRate: 16000, length: 2, getChannelData: (i) => channels[i],
  });
  assert.equal(blob.type, 'audio/wav');
  const bytes = new DataView(await blob.arrayBuffer());
  assert.equal(bytes.getUint16(22, true), 2);
  assert.equal(bytes.getUint32(24, true), 16000);
  assert.equal(bytes.getUint32(40, true), 8);
  assert.ok(bytes.getInt16(44, true) > 0.01 * 32767);
  assert.ok(bytes.getInt16(46, true) < 0);
  assert.ok(bytes.getInt16(48, true) < 0);
  assert.ok(bytes.getInt16(50, true) > 0);
  for (let i = 44; i < 52; i += 2) assert.ok(Math.abs(bytes.getInt16(i, true)) < 32767);
});

function cueHarness(mode) {
  const calls = [];
  const timers = new Map();
  let next = 0;
  class AudioPlayer {
    play(url) {
      calls.push(url);
      if (mode === 'fail') return Promise.reject(new Error('missing cue'));
      if (mode === 'stalled') return new Promise(() => {});
      return Promise.resolve();
    }
    stop() { calls.push('stop'); }
  }
  const api = load('src/features/ptt/sounds.ts', {
    console: { warn() {} },
    window: { setTimeout(fn) { timers.set(++next, fn); return next; }, clearTimeout(id) { timers.delete(id); } },
  }, id => { if (id === '@/lib/audio') return { AudioPlayer }; throw new Error(id); });
  return { ...api, calls, timers };
}

test('incoming radio messages play start, speech, end sequentially, including queued messages', async () => {
  const h = cueHarness();
  for (let i = 0; i < 2; i++) await h.playPttMessage(async () => { h.calls.push('voice'); });
  assert.deepEqual(h.calls, ['/sounds/ptt1.mp3', 'voice', '/sounds/ptt2.mp3', '/sounds/ptt1.mp3', 'voice', '/sounds/ptt2.mp3']);
  assert.equal(h.timers.size, 0);
});

test('missing cues do not swallow speech; voice failure still ends the transmission', async () => {
  const h = cueHarness('fail');
  await h.playPttMessage(async () => { h.calls.push('voice'); });
  assert.deepEqual(h.calls, ['/sounds/ptt1.mp3', 'voice', '/sounds/ptt2.mp3']);
  const ok = cueHarness();
  await assert.rejects(ok.playPttMessage(async () => { throw new Error('voice error'); }), /voice error/);
  assert.deepEqual(ok.calls, ['/sounds/ptt1.mp3', '/sounds/ptt2.mp3']);
});

test('a stalled cue is stopped within its bound and its timer is cleared', async () => {
  const h = cueHarness('stalled');
  const pending = h.playPttCue('start');
  [...h.timers.values()][0]();
  await pending;
  assert.deepEqual(h.calls, ['/sounds/ptt1.mp3', 'stop']);
  assert.equal(h.timers.size, 0);
});

