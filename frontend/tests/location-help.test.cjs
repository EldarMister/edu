const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const ts = require('typescript');

const file = join(__dirname, '../src/lib/location-help.ts');
const code = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const module_ = { exports: {} };
new Function('module', 'exports', code)(module_, module_.exports);
const { locationProblem, locationSteps, deviceOf } = module_.exports;

const DENIED = 1, UNAVAILABLE = 2, TIMEOUT = 3;

test('a refusal is a question while the browser can still ask, and the settings after that', () => {
  assert.equal(locationProblem(DENIED, 'prompt', null), 'ask');
  assert.equal(locationProblem(DENIED, 'prompt', 'ask'), 'blocked');
  assert.equal(locationProblem(DENIED, 'denied', null), 'blocked');
  assert.equal(locationProblem(DENIED, null, null), 'blocked');
});

test('allowed for the site but not found: the device has its location switched off', () => {
  assert.equal(locationProblem(DENIED, 'granted', null), 'off');
  assert.equal(locationProblem(UNAVAILABLE, 'granted', null), 'off');
  assert.equal(locationProblem(TIMEOUT, 'granted', 'blocked'), 'off');
  assert.equal(locationProblem(UNAVAILABLE, null, null), 'off');
});

test('the device is told by its browser, an iPad too', () => {
  assert.equal(deviceOf('Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)'), 'ios');
  assert.equal(deviceOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5), 'ios');
  assert.equal(deviceOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'), 'other');
  assert.equal(deviceOf('Mozilla/5.0 (Linux; Android 15; Pixel 9)'), 'android');
  assert.equal(deviceOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 'windows');
});

test('every device has steps for both settings, and the site is named where it is looked for', () => {
  for (const device of ['ios', 'android', 'windows', 'other']) {
    assert.deepEqual(locationSteps('ask', device, 'cafe.test'), []);
    for (const problem of ['blocked', 'off']) assert.ok(locationSteps(problem, device, 'cafe.test').length >= 2, `${device} ${problem}`);
  }
  assert.ok(locationSteps('blocked', 'android', 'cafe.test').some((step) => step.includes('cafe.test')));
});
