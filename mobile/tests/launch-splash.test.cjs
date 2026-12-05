// Launch animation: the spec's timeline and geometry, the hand-over from the system splash, and the controller
// lifecycle on a fake clock. Visual checks (Reanimated, SVG, the native splash) need a device.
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

const brand = load('brand.ts');
const timeline = load('timeline.ts', { './brand': brand });
const { createLaunchSplash } = load('controller.ts', { './timeline': timeline });
const root = path.join(__dirname, '..');

const near = (actual, expected, tolerance, label) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: ${actual} is not ${expected} ± ${tolerance}`);

test('spec timeline and geometry: 23.5% → 11.18% at 22.09%, word 67% at 46%, captions at 53.2%', () => {
  assert.equal(timeline.SPLASH_MS, 2000);
  const layout = timeline.splashLayout(390, 844);
  const at = (ms) => timeline.splashFrame(layout, ms);
  near(layout.wordWidth / 390, 0.67, 1e-9, 'word width');
  near((layout.wordTop + layout.wordHeight / 2) / 844, 0.46, 1e-9, 'word centre');
  near(at(0).eWidth / 390, 0.235, 1e-9, 'e width at the start');
  near(at(0).eX / 390, 0.5, 1e-9, 'e centred');
  near(at(0).eY / 844, 0.49, 0.001, 'e height at the start');
  assert.equal(at(0).eOpacity, 0);
  assert.equal(at(125).eOpacity, 1);
  assert.deepEqual({ ...at(300) }, { ...at(125), time: 300 }, 'the e holds until 300 ms');
  near(at(800).eWidth / 390, 0.1118, 0.0015, 'e width in the word');
  near(at(800).eX / 390, 0.2209, 0.001, 'e centre in the word');
  near(at(550).eWidth, (at(300).eWidth + at(800).eWidth) / 2, 1e-9, 'cubic in-out is symmetric');
  assert.ok(at(690).revealEdge < 0.18 && at(1190).revealEdge === 1, 'mask opens from the d to the end over 690–1190 ms');
  assert.equal(at(1190).captionOpacity, 0);
  assert.equal(at(1460).captionOpacity, 1);
  assert.ok(at(1300).captionShift > 0);
  assert.equal(at(1460).captionShift, 0);
  assert.equal(at(1390).footerOpacity, 0);
  assert.equal(at(1640).footerOpacity, 1);
  near(layout.captionY / 844, 0.532, 0.001, 'caption centre');
  assert.deepEqual({ ...at(99999) }, { ...at(2000) });
  // Landscape: a narrower composition with the same proportions.
  const wide = timeline.splashLayout(844, 390);
  assert.ok(wide.wordWidth < 0.67 * 844);
  near(wide.wordWidth / wide.eStart.width, layout.wordWidth / layout.eStart.width, 1e-9, 'proportions');
});

test('hand-over: the e starts where the system splash draws it, fully visible, then joins the word', () => {
  const mark = { x: 196, y: 400 };
  const layout = timeline.splashLayout(392, 800, mark);
  const start = timeline.splashFrame(layout, 0);
  assert.deepEqual([start.eX, start.eY, start.eWidth, start.eOpacity], [196, 400, timeline.SYSTEM_MARK_WIDTH, 1]);
  assert.equal(layout.markWidth, timeline.SYSTEM_MARK_WIDTH);
  const plain = timeline.splashLayout(392, 800);
  assert.deepEqual(timeline.splashFrame(layout, 800).eX, timeline.splashFrame(plain, 800).eX);
  assert.ok(timeline.SYSTEM_SPLASH_FADE_MS < 300, 'the system splash is gone before the e moves');
  // app.json: expo-splash-screen draws splash-mark.png imageWidth dp wide; the e is 92% of that square.
  const app = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8')).expo;
  const plugin = app.plugins.find((entry) => Array.isArray(entry) && entry[0] === 'expo-splash-screen')[1];
  assert.equal(plugin.backgroundColor, brand.BRAND.background);
  assert.equal(app.androidStatusBar.backgroundColor, brand.BRAND.background, 'no seam between the status bar and the splash');
  const png = fs.readFileSync(path.join(root, plugin.image));
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1000, 1000]);
  near(plugin.imageWidth * 0.92, timeline.SYSTEM_MARK_WIDTH, 1e-9, 'system mark width');
});

test('the outlines are the brand files', () => {
  const d = (file) => fs.readFileSync(path.join(root, 'assets/brand', file), 'utf8').match(/\sd="([^"]+)"/)[1];
  assert.equal(brand.E_PATH, d('edupos-mark.svg'));
  assert.equal(brand.REST_PATH, d('edupos-rest.svg'));
  const word = fs.readFileSync(path.join(root, 'assets/brand/edupos-wordmark-dark.svg'), 'utf8');
  assert.ok(word.includes(brand.E_PATH) && word.includes(brand.REST_PATH), 'same outlines as the wordmark');
  assert.ok(word.includes('translate(0 58)') && word.includes(`translate(${brand.WORD.restX} 0)`));
});

test('app icons: adaptive layers on the brand background, the opaque master for iOS', () => {
  const app = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8')).expo;
  assert.equal(app.android.adaptiveIcon.backgroundColor, '#090A0C');
  for (const file of [app.icon, app.android.adaptiveIcon.foregroundImage, app.android.adaptiveIcon.monochromeImage]) {
    const png = fs.readFileSync(path.join(root, file));
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1024, 1024], file);
  }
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

test('gone when the animation reaches 2000 ms, ready or not, once per process', () => {
  const { clock, splash, phase, phases } = setup();
  assert.equal(phase(), 'idle');
  assert.equal(splash.start(), true);
  splash.elapsed();
  assert.equal(phase(), 'animating', 'no animation end before the first frame');
  clock.advance(200);
  splash.begin();
  splash.ready();
  clock.advance(1999);
  assert.equal(phase(), 'animating', 'ready early still plays the full 2 s');
  splash.elapsed();
  assert.equal(phase(), 'done');
  assert.deepEqual(phases, ['animating', 'done']);
  assert.equal(clock.jobs.size, 0, 'no timers left');
  assert.equal(splash.start(), false, 'never shown twice in one process');
  splash.hold()();
  assert.equal(clock.jobs.size, 0, 'holds after the splash do nothing');
});

test('a slow app is uncovered when the animation ends: its loader is the loading state', () => {
  const { splash, phase } = setup();
  splash.start();
  splash.hold();
  splash.begin();
  splash.elapsed();
  assert.equal(phase(), 'done');
});

test('frames too slow for the clock: gone 4 s after the first frame anyway', () => {
  const { clock, splash, phase } = setup();
  splash.start();
  splash.begin();
  clock.advance(timeline.SPLASH_MAX_MS - 1);
  assert.equal(phase(), 'animating');
  clock.advance(1);
  assert.equal(phase(), 'done');
  assert.equal(clock.jobs.size, 0);
});

test('frame clock: a stalled frame moves the animation 50 ms at most, so no phase is skipped', () => {
  assert.equal(timeline.advanceClock(0, null), 0, 'the first frame shows 0 ms');
  assert.equal(timeline.advanceClock(100, 16), 116);
  assert.equal(timeline.advanceClock(100, 800), 100 + timeline.MAX_FRAME_STEP_MS);
  assert.equal(timeline.advanceClock(100, -5), 100);
  assert.equal(timeline.advanceClock(1990, 16), 2000);
  // 60 Hz with the app underneath taking 800 ms to draw right after the hand-over (the emulator showed this).
  const frames = [null, 800, 16.7, 600, ...Array(200).fill(16.7)];
  const times = [];
  let t = 0;
  for (const dt of frames) { t = timeline.advanceClock(t, dt); times.push(t); if (t === 2000) break; }
  const layout = timeline.splashLayout(390, 844, { x: 195, y: 422 });
  const shrinking = times.filter((ms) => ms > 300 && ms < 800).length;
  assert.ok(shrinking >= 25, `the e shrinks over ${shrinking} frames`);
  assert.ok(times.some((ms) => timeline.splashFrame(layout, ms).revealEdge > 0.3 && timeline.splashFrame(layout, ms).revealEdge < 0.7));
  assert.equal(times.at(-1), 2000);
});

test('begin() that never comes: the clock starts anyway', () => {
  const { clock, splash, phase } = setup();
  splash.start();
  clock.advance(1500 + 1999);
  assert.equal(phase(), 'animating');
  clock.advance(1);
  assert.equal(phase(), 'done');
});

test('reduced motion: the still logo until the first screen settles, at most 2 s', () => {
  const late = setup();
  late.splash.start();
  late.splash.hold();
  late.splash.begin();
  late.clock.advance(1000);
  late.splash.setReducedMotion(true);
  late.splash.elapsed();
  assert.equal(late.phase(), 'still', 'a still logo has no animation end');
  late.clock.advance(1999);
  assert.equal(late.phase(), 'still');
  late.clock.advance(1);
  assert.equal(late.phase(), 'done', 'switched on mid-animation: 2 s from then, not the 4 s limit');

  const quick = setup();
  quick.splash.start();
  quick.splash.begin();
  quick.splash.setReducedMotion(true);
  assert.equal(quick.phase(), 'still');
  const release = quick.splash.hold();
  quick.clock.advance(500);
  assert.equal(quick.phase(), 'still', 'a full-screen loader is not a first screen');
  release();
  quick.clock.advance(119);
  assert.equal(quick.phase(), 'still');
  quick.clock.advance(1);
  assert.equal(quick.phase(), 'done');
  assert.ok(quick.clock.now < 2000);
  assert.equal(quick.clock.jobs.size, 0);

  const slow = setup();
  slow.splash.start();
  slow.splash.begin();
  slow.splash.hold();
  slow.splash.setReducedMotion(true);
  slow.clock.advance(2000);
  assert.equal(slow.phase(), 'done');

  const already = setup();
  already.splash.start();
  already.clock.advance(150);
  already.splash.setReducedMotion(true);
  assert.equal(already.phase(), 'done', 'switched on with the app ready: gone at once');
});

test('fail() removes it immediately, before or after start', () => {
  const early = setup();
  early.splash.fail();
  assert.equal(early.phase(), 'done');
  assert.equal(early.splash.start(), false);
  const late = setup();
  late.splash.start();
  late.splash.begin();
  late.clock.advance(300);
  late.splash.fail();
  assert.equal(late.phase(), 'done');
  assert.equal(late.clock.jobs.size, 0);
});

test('an unmounted, unfinished splash starts over on the next mount', () => {
  const { clock, splash, phase } = setup();
  splash.start();
  splash.begin();
  clock.advance(700);
  splash.dispose();
  assert.equal(phase(), 'idle');
  assert.equal(clock.jobs.size, 0);
  assert.equal(splash.start(), true);
  assert.equal(phase(), 'animating');
  splash.begin();
  clock.advance(1999);
  assert.equal(phase(), 'animating', 'the animation starts over');
  splash.dispose();
  splash.dispose();
  assert.equal(phase(), 'idle');
});

test('start() and begin() twice (effects run again) keep one lifecycle', () => {
  const { clock, splash } = setup();
  splash.start();
  splash.begin();
  const timers = clock.jobs.size;
  assert.equal(splash.start(), true);
  splash.begin();
  assert.equal(clock.jobs.size, timers);
});
