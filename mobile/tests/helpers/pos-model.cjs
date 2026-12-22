const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const source = path.join(__dirname, '../../src');

/** Loads a source file with the real modules it is built on; anything else it asks for has to be named in `stubs`. */
function loadSource(file, stubs) {
  const module = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync(path.join(source, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  vm.runInNewContext(code, { module, exports: module.exports, require: (name) => {
    if (!(name in stubs)) throw new Error(`Unexpected dependency: ${name}`);
    return stubs[name];
  } }, { filename: file });
  return module.exports;
}

/** pos/posModel.ts over the real status colours, order kinds and number format. */
function loadPosModel() {
  const format = loadSource('utils/format.ts', new Proxy({}, { has: () => true, get: () => ({}) }));
  const status = loadSource('theme/status.ts', { './index': { colors: new Proxy({}, { get: (_, key) => String(key) }) } });
  const permissions = loadSource('lib/order-permissions.ts', new Proxy({}, { has: () => true, get: () => ({}) }));
  const rules = loadSource('screens/waiter/orderRules.ts', { '@/lib/order-permissions': permissions, '@/utils/format': format });
  return loadSource('screens/waiter/pos/posModel.ts', { '@/theme/status': status, '@/utils/format': format, '../orderRules': rules });
}

const table = (number, name = null) => ({ id: `table-${number}`, number, name, status: 'free', occupiedBy: null, seats: 4, hall: { name: 'Зал' } });
const order = (values = {}) => ({
  id: 'order', orderNumber: '0001', status: 'cooking', source: 'waiter', createdAt: '2026-12-22T09:00:00Z', finalAmount: '100', items: [],
  requiresWaiterDecision: false, waiter: { id: 'anna', name: 'Анна' }, orderSourceNameSnapshot: null, table: table(1), ...values,
});

module.exports = { loadPosModel, loadSource, order, table };
