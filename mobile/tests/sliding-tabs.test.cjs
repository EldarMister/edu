const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../src/components/SlidingTabs.tsx'), 'utf8');

test('the pill animates by transforms only and every shared value it moves by is read in its own worklet', () => {
  // Reanimated subscribes a style to the shared values in its own closure only; a helper function hides them
  // and the pill froze mid-move (0.3.15). The layout size must not animate either (squashed pill on Android).
  const styles = [...source.matchAll(/useAnimatedStyle\(\(\) => \{([\s\S]*?)\n  \}\);/g)].map((match) => match[1]);
  const pill = styles.filter((body) => /translateX/.test(body));
  assert.ok(pill.length >= 3, 'middle and both caps');
  for (const body of pill) {
    assert.doesNotMatch(body, /\b(width|height)\s*:/, 'no animated layout size');
    assert.doesNotMatch(body, /\b[a-z]\w*\(\)/, 'no helper calls that hide shared values');
  }
  const derived = source.match(/const geometry = useDerivedValue\(\(\) => \{([\s\S]*?)\n  \}\);/);
  assert.ok(derived, 'geometry is a derived value');
  for (const value of ['center', 'width', 'velocity', 'targetCenter', 'compression', 'trackWidth', 'targetHeight']) {
    assert.match(derived[1], new RegExp(String.raw`\b${value}\.value`), value);
  }
});

const vm = require('node:vm');
const ts = require('typescript');

function loadPill() {
  const output = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/components/slidingPill.ts'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(output, { module, exports: module.exports });
  return module.exports;
}

test('the strip between the caps keeps the pill the width of its tab whatever width the layout gave it', () => {
  const { pillStrip, PILL_STRIP } = loadPill();
  // «Администрация» on a tablet: a tab 198 wide with caps of 24.5. The strip must paint 149 + the seam.
  const painted = 198;
  const cap = 24.5;
  // Yoga gives the strip whole device pixels: the same request comes out a little narrower or wider.
  for (const real of [PILL_STRIP, 63.85, 64.6, 1, 0.75, 1.5]) {
    const { scaleX, offset } = pillStrip(painted, cap, real);
    const width = real * scaleX;
    assert.ok(Math.abs(width - (painted - 2 * cap + 0.5)) < 1e-9, `strip ${real} paints ${width}`);
    // The strip is laid out at the left of the row and scales about its centre: its middle is the pill's middle.
    assert.ok(Math.abs(offset + real / 2 - painted / 2) < 1e-9, `strip ${real} is centred`);
  }
  // A pill no wider than its caps has only the seam; a pill without round corners is all strip.
  assert.ok(Math.abs(pillStrip(40, 24.5, 64).scaleX * 64 - 0.5) < 1e-9);
  assert.ok(Math.abs(pillStrip(120, 0, 64).scaleX * 64 - 120) < 1e-9);
  // Before the layout reports, the asked width stands in.
  assert.equal(pillStrip(198, 24.5, 0).scaleX, pillStrip(198, 24.5, PILL_STRIP).scaleX);
});

test('the strip is not a one-point view: its size is whole pixels and its real width is measured', () => {
  // A 1-point strip is 0.75 or 1.5 points on a 1.33× tablet; scaled by the tab's width it made the pill a
  // rectangle half as wide again («Рация», kitchen tabs).
  assert.doesNotMatch(source, /width:\s*1\s*,\s*height:\s*pillHeight/);
  assert.match(source, /const stripWidth = PixelRatio\.roundToNearestPixel\(PILL_STRIP\)/);
  assert.match(source, /onLayout=\{\(event\) => \{ strip\.value = event\.nativeEvent\.layout\.width; \}\}/);
  assert.match(source, /pillStrip\(g\.painted, capValue\.value, strip\.value\)/);
});

test('a column of tabs measures its slots and follows the finger along y, and never scrolls a row into view', () => {
  // PWA SlidingTabs `vertical` (the period calendar's presets): the same pill turned upright.
  assert.match(source, /vertical = false,/);
  assert.match(source, /const slot = vertical \? \{ center: y \+ h \/ 2, width: h, top: x, height: w \}/);
  assert.match(source, /const along = touch \? \(vertical \? touch\.y : touch\.x\) : 0;/);
  assert.match(source, /if \(!vertical && slot && trackWidthJs\.current > 0/);
  assert.match(source, /const length = vertical \? event\.nativeEvent\.layout\.height : event\.nativeEvent\.layout\.width;/);
});
