const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load() {
  const { outputText } = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/screens/kitchen/readyLock.ts'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  vm.runInNewContext(outputText, { module, exports: module.exports, Date, Math, Map, setTimeout, clearTimeout,
    require: name => { if (name === 'react') return {}; throw new Error(`Unexpected dependency: ${name}`); } });
  return module.exports;
}

test('«Готово» of an accepted order stays locked for five seconds whichever card shows it', () => {
  const { lockReady, readyLockLeft } = load();
  assert.equal(readyLockLeft('a', 1000), 0);
  lockReady('a', 1000);
  assert.equal(readyLockLeft('a', 1000), 5);
  assert.equal(readyLockLeft('a', 1001), 5);
  assert.equal(readyLockLeft('a', 2000), 4);
  assert.equal(readyLockLeft('a', 5999), 1);
  assert.equal(readyLockLeft('a', 6000), 0);
  assert.equal(readyLockLeft('b', 1000), 0, 'another order is free');
});

test('starting another dish of the order begins the five seconds again', () => {
  const { lockReady, readyLockLeft } = load();
  lockReady('a', 0);
  lockReady('b', 1000);
  lockReady('a', 4000);
  assert.equal(readyLockLeft('a', 5000), 4);
  assert.equal(readyLockLeft('b', 5000), 1);
});
