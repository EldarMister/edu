const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const output = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/features/appUpdate/version.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const moduleValue = { exports: {} };
const constants = { __esModule: true, default: { expoConfig: { version: '2.0.0', android: { package: 'edu.pos' } } } };
vm.runInNewContext(output, { module: moduleValue, exports: moduleValue.exports, require: (name) => {
  if (name === 'expo-constants') return constants;
  throw new Error('unexpected import ' + name);
} });
const { compareVersions, updateState, currentAppVersion } = moduleValue.exports;
const release = (latestVersion, minVersion) => ({ latestVersion, minVersion, storeUrl: 'https://apps.apple.com/app/id1', notes: null });

test('versions compare part by part, with missing parts as zeros', () => {
  assert.equal(currentAppVersion, '2.0.0');
  assert.equal(compareVersions('2.0.10', '2.0.9'), 1);
  assert.equal(compareVersions('2.1', '2.1.0'), 0);
  assert.equal(compareVersions('1.9.9', '2.0.0'), -1);
  assert.equal(compareVersions('10.0.0', '9.9.9'), 1);
});

test('an older build is offered the latest version, below the minimum it must update', () => {
  assert.equal(updateState(null).kind, 'none');
  assert.equal(updateState(release(null, null)).kind, 'none');
  assert.equal(updateState(release('2.0.0', null)).kind, 'none');
  assert.equal(updateState(release('1.9.0', '1.0.0')).kind, 'none');
  assert.deepEqual({ ...updateState(release('2.1.0', '1.0.0')), release: undefined }, { kind: 'optional', version: '2.1.0', release: undefined });
  const required = updateState(release('2.2.0', '2.1.0'));
  assert.equal(required.kind, 'required');
  assert.equal(required.version, '2.2.0');
  assert.equal(updateState(release(null, '2.0.1')).version, '2.0.1');
});
