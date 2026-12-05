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
