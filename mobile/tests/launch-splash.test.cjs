// Launch animation: the frame math against the PWA's renderFrame and the controller lifecycle on a fake clock.
// Visual checks (Reanimated, images, native splash) need a device; these only cover the logic.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(file, modules = {}) {
  const source = fs.readFileSync(path.join(__dirname, '../src/features/splash', file), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const moduleValue = { exports: {} };
  vm.runInNewContext(outputText, {
    module: moduleValue, exports: moduleValue.exports, setTimeout, clearTimeout, Math,
    require(name) {
      if (name in modules) return modules[name];
      throw new Error(`Unexpected dependency: ${name}`);
    },
  });
  return moduleValue.exports;
}

const timeline = load('timeline.ts');
const { createLaunchSplash } = load('controller.ts', { './timeline': timeline });

/** PWA renderFrame (frontend/src/features/splash/edu-splash.js), returning the CSS values it sets. */
function pwaFrame(milliseconds) {
  const time = Math.max(0, Math.min(2200, milliseconds));
  const ease = (x) => 1 - Math.pow(1 - Math.max(0, Math.min(1, x)), 3);
  const segment = (start, end) => ease((time - start) / (end - start));
  const grow = segment(150, 550);
  const expand = segment(950, 1600);
  const size = 6 + 66 * grow;
  const badgeLeft = 103 * (1 - expand);
  return {
    width: size, left: badgeLeft + (72 - size) / 2, top: (72 - size) / 2, radius: size / 2 * (1 - grow) + 22 * grow,
    eBottomInset: 100 * (1 - segment(400, 720)), pTopInset: 100 * (1 - segment(650, 1000)),
    wordLeft: badgeLeft + 72 + 18 * expand, wordShift: -188 * (1 - expand),
  };
}

const close = (actual, expected, label) => assert.ok(Math.abs(actual - expected) < 1e-9, `${label}: ${actual} != ${expected}`);

// The app plays the PWA timeline faster: 1.5 s instead of 2.2 s.
const SPEED = 2200 / 1500;

test('every frame matches the PWA timeline played in 1.5 s: tile, letters and wordmark', () => {
  assert.equal(timeline.SPLASH_ANIMATION_MS, 1500);
  for (let ms = -50; ms <= 1600; ms += 5) {
    const f = timeline.splashFrame(ms);
    const css = pwaFrame(ms * SPEED);
    close(f.size, css.width, `size @${ms}`);
    close(f.slotLeft + f.inset, css.left, `tile left @${ms}`);
    close(f.inset, css.top, `tile top @${ms}`);
    close(f.radius, css.radius, `radius @${ms}`);
    // clip-path inset(0 49% B% 0): the visible share of E from the top is 1 - B/100.
    close(f.e, 1 - css.eBottomInset / 100, `E @${ms}`);
    // clip-path inset(T% 0 0 51%): the visible share of P from the bottom is 1 - T/100.
    close(f.p, 1 - css.pTopInset / 100, `P @${ms}`);
    close(f.wordLeft, css.wordLeft, `wordmark window @${ms}`);
    close(f.wordShift, css.wordShift, `wordmark shift @${ms}`);
  }
});

test('key frames: a 6 px dot, the 72 px tile, letters, then the lockup', () => {
  const start = timeline.splashFrame(0);
  assert.deepEqual([start.size, start.radius, start.slotLeft, start.e, start.p, start.wordShift], [6, 3, 103, 0, 0, -188]);
  // PWA times (ms) at app speed.
  const at = (pwaMs) => timeline.splashFrame(pwaMs / SPEED);
  close(at(150).size, 6, 'grow starts at 150');
  const tile = at(550);
  close(tile.size, 72, 'tile size');
  close(tile.radius, 22, 'tile radius');
  close(tile.inset, 0, 'tile inset');
  close(at(400).e, 0, 'E starts');
  close(at(720).e, 1, 'E done');
  close(at(650).p, 0, 'P starts');
  close(at(1000).p, 1, 'P done');
  close(at(950).slotLeft, 103, 'slide starts');
  const end = at(1600);
  for (const [key, value] of Object.entries({ slotLeft: 0, wordLeft: 90, wordShift: 0 })) close(end[key], value, `end ${key}`);
  assert.deepEqual(timeline.splashFrame(1500), end);
  assert.deepEqual(timeline.splashFrame(99999), end);
  // 72 + 18 + 188 = the 278 × 72 composition.
  assert.equal(timeline.LOCKUP.tile + timeline.LOCKUP.gap + timeline.WORDMARK.width, timeline.LOCKUP.width);
  // ep-mark.png 684 × 414 and the wordmark 966 × 162 keep their proportions.
  assert.ok(Math.abs(timeline.MARK.width / timeline.MARK.height - 684 / 414) < 1e-3);
  assert.ok(Math.abs(timeline.WORDMARK.width / timeline.WORDMARK.height - 966 / 162) < 1e-3);
});

test('the splash images are the PWA files', () => {
  const crypto = require('node:crypto');
  const hash = (file) => crypto.createHash('sha1').update(fs.readFileSync(path.join(__dirname, '../assets/splash', file))).digest('hex');
  assert.equal(hash('ep-mark.png'), 'f6c113ed215515c7af37eb8be2fe2560dd192506');
  assert.equal(hash('edu-pos-wordmark.webp'), 'ae89e1651e223accf059ed587c5c4b1f8a9b0a16');
});

class Clock {
  now = 0; next = 1; jobs = new Map();
  timers = {
    setTimeout: (fn, ms) => { const id = this.next++; this.jobs.set(id, { at: this.now + ms, fn }); return id; },
    clearTimeout: (id) => { this.jobs.delete(id); },
  };
  advance(ms) {
    const end = this.now + ms;
    for (;;) {
      const due = [...this.jobs].filter(([, job]) => job.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) { this.now = end; return; }
      this.jobs.delete(due[0]);
      this.now = due[1].at;
      due[1].fn();
    }
  }
}

function setup(options = {}) {
  const clock = new Clock();
  const splash = createLaunchSplash({ timers: clock.timers, ...options });
  const phases = [];
  splash.subscribe(() => phases.push(splash.getSnapshot().phase));
  return { clock, splash, phases, phase: () => splash.getSnapshot().phase };
}

test('ready before the animation ends: the last frame stays, then a 180 ms fade, once per process', () => {
  const { clock, splash, phase, phases } = setup();
  assert.equal(phase(), 'idle');
  assert.equal(splash.start(), true);
  clock.advance(120);
  assert.equal(phase(), 'animating', 'ready waits for the animation');
  clock.advance(2080);
  splash.visualDone();
  assert.equal(phase(), 'exiting');
  clock.advance(179);
  assert.equal(phase(), 'exiting');
  clock.advance(1);
  assert.equal(phase(), 'done');
  assert.deepEqual(phases, ['animating', 'waiting', 'exiting', 'done']);
  assert.equal(clock.jobs.size, 0, 'no timers left');
  assert.equal(splash.start(), false, 'never shown twice in one process');
  assert.equal(phase(), 'done');
  splash.hold()();
  assert.equal(clock.jobs.size, 0, 'holds after the splash do nothing');
});

test('a full-screen loader keeps the splash until a screen stays without one for 120 ms', () => {
  const { clock, splash, phase } = setup();
  const intro = splash.hold(); // IntroSplash commits before the overlay starts.
  splash.start();
  splash.visualDone();
  clock.advance(5000);
  assert.equal(phase(), 'waiting');
  // Same commit: the intro goes, the navigator's linking fallback comes.
  intro();
  const fallback = splash.hold();
  clock.advance(500);
  assert.equal(phase(), 'waiting');
  fallback();
  clock.advance(60);
  const shiftCheck = splash.hold(); // The waiter's shift check renders a loader right after the first screen.
  clock.advance(300);
  assert.equal(phase(), 'waiting');
  shiftCheck();
  clock.advance(119);
  assert.equal(phase(), 'waiting');
  clock.advance(1);
  assert.equal(phase(), 'exiting');
  clock.advance(180);
  assert.equal(phase(), 'done');
  assert.equal(clock.jobs.size, 0);
});

test('reduced motion: no animation wait and no fade', () => {
  const { clock, splash, phase, phases } = setup();
  splash.start();
  splash.setReducedMotion(true);
  splash.visualDone();
  clock.advance(120);
  assert.equal(phase(), 'done');
  assert.ok(clock.now < 2200);
  assert.deepEqual(phases, ['animating', 'waiting', 'done']);
});

test('reduced motion switched on during the fade ends the splash at once', () => {
  const { clock, splash, phase } = setup();
  splash.start();
  splash.visualDone();
  clock.advance(120);
  assert.equal(phase(), 'exiting');
  splash.setReducedMotion(true);
  assert.equal(phase(), 'done');
  assert.equal(clock.jobs.size, 0);
});

test('6 s status, 12 s retry screen; retry waits again and a late ready still ends it', () => {
  let timeouts = 0;
  let retries = 0;
  const { clock, splash, phase } = setup({ onTimeout: () => { timeouts += 1; } });
  splash.setRetryHandler(() => { retries += 1; });
  const loader = splash.hold();
  splash.start();
  clock.advance(2200);
  splash.visualDone();
  clock.advance(3799);
  assert.equal(splash.getSnapshot().slow, false);
  clock.advance(1);
  assert.equal(splash.getSnapshot().slow, true);
  clock.advance(6000);
  assert.equal(phase(), 'timeout');
  assert.equal(splash.getSnapshot().slow, false);
  assert.equal(timeouts, 1);
  splash.retry();
  assert.equal(retries, 1);
  assert.equal(phase(), 'waiting');
  clock.advance(6000);
  assert.equal(splash.getSnapshot().slow, true, 'the clock starts over after a retry');
  clock.advance(6000);
  assert.equal(phase(), 'timeout');
  assert.equal(timeouts, 2);
  loader();
  clock.advance(120);
  assert.equal(phase(), 'done', 'ready after the timeout screen removes it without a fade');
  assert.equal(clock.jobs.size, 0);
});

test('retry followed by a ready fades out normally', () => {
  const { clock, splash, phase } = setup();
  const loader = splash.hold();
  splash.start();
  splash.visualDone();
  clock.advance(12000);
  assert.equal(phase(), 'timeout');
  splash.retry();
  loader();
  clock.advance(120);
  assert.equal(phase(), 'exiting');
  clock.advance(180);
  assert.equal(phase(), 'done');
});

test('fail() removes it immediately, before or after start', () => {
  const early = setup();
  early.splash.fail();
  assert.equal(early.phase(), 'done');
  assert.equal(early.splash.start(), false);
  const late = setup();
  late.splash.hold();
  late.splash.start();
  late.clock.advance(300);
  late.splash.fail();
  assert.equal(late.phase(), 'done');
  assert.equal(late.clock.jobs.size, 0);
});

test('an unmounted, unfinished splash starts over on the next mount', () => {
  const { clock, splash, phase } = setup();
  splash.hold();
  splash.start();
  clock.advance(7000);
  assert.equal(splash.getSnapshot().slow, true);
  splash.dispose();
  assert.equal(phase(), 'idle');
  assert.equal(splash.getSnapshot().slow, false);
  assert.equal(clock.jobs.size, 0);
  assert.equal(splash.start(), true);
  assert.equal(phase(), 'animating');
  splash.dispose();
  splash.dispose();
  assert.equal(phase(), 'idle');
});

test('start() twice (effects run again) keeps one lifecycle', () => {
  const { clock, splash } = setup();
  splash.start();
  const timers = clock.jobs.size;
  assert.equal(splash.start(), true);
  assert.equal(clock.jobs.size, timers);
});
