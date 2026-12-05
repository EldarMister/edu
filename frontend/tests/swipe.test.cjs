const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const ts = require('typescript');

const source = readFileSync(resolve(__dirname, '../src/lib/swipe.ts'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } });
const swipe = {};
new Function('exports', compiled.outputText)(swipe);

test('the distance is a quarter of the area, between 90 and 180 px', () => {
  assert.equal(swipe.swipeThreshold(200), 90);
  assert.equal(swipe.swipeThreshold(480), 120);
  assert.equal(swipe.swipeThreshold(1200), 180);
});

test('a long swipe counts, a short or reversed one does not, a quick flick counts from 60%', () => {
  assert.equal(swipe.swipeDirection(130, 200, 400), 1);
  assert.equal(swipe.swipeDirection(-130, -200, 400), -1);
  assert.equal(swipe.swipeDirection(80, 200, 400), 0);
  // Went far, then came back fast: not a swipe.
  assert.equal(swipe.swipeDirection(130, -900, 400), 0);
  assert.equal(swipe.swipeDirection(60, 1000, 400), 1);
  assert.equal(swipe.swipeDirection(60, 500, 400), 0);
});

test('left to right goes to the next section, right to left to the previous one, without wrapping', () => {
  const tabs = ['new', 'in_work', 'ready', 'rejected'];
  assert.equal(swipe.swipeTarget(tabs, 'new', 1), 'in_work');
  assert.equal(swipe.swipeTarget(tabs, 'in_work', -1), 'new');
  assert.equal(swipe.swipeTarget(tabs, 'rejected', 1), null);
  assert.equal(swipe.swipeTarget(tabs, 'new', -1), null);
  assert.equal(swipe.swipeTarget(tabs, 'missing', 1), null);
  assert.equal(swipe.swipeTarget(tabs, 'new', 0), null);
});
