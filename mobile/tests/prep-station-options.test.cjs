const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../src/services/api/prepStations.ts'), 'utf8');
const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const moduleValue = { exports: {} };
const modules = { '@tanstack/react-query': {}, '@/lib/api': { api: {} } };
vm.runInNewContext(output, { module: moduleValue, exports: moduleValue.exports, require: name => modules[name] });
const plain = value => JSON.parse(JSON.stringify(value));
const prepStationOptions = (...args) => plain(moduleValue.exports.prepStationOptions(...args));

const stations = [
  { id: 'kitchen', name: 'Кухня', isActive: true, isBuiltIn: true },
  { id: 'grill', name: 'Гриль', isActive: false, isBuiltIn: false },
];

test('station options mirror PWA routingOptions: archived and unavailable selections stay visible', () => {
  assert.deepEqual(prepStationOptions(stations).map(({ value }) => value), ['kitchen', 'none']);
  const archived = prepStationOptions(stations, 'grill');
  assert.deepEqual(archived.map(({ label }) => label), ['Кухня', 'Гриль (архив)', 'Без отправки']);
  const missing = prepStationOptions(stations, 'removed');
  assert.deepEqual(missing.map(({ value, label }) => [value, label]),
    [['kitchen', 'Кухня'], ['removed', 'Недоступная станция'], ['none', 'Без отправки']]);
  assert.deepEqual(prepStationOptions(stations, 'none').map(({ value }) => value), ['kitchen', 'none']);
});
