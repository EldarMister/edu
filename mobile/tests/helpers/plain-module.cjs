const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

/** Loads a pure TypeScript module of src/ with its imports given as `stubs`. */
exports.loadModule = (file, stubs = {}) => {
  const compiled = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../../src', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(compiled, {
    module: mod, exports: mod.exports,
    require: (name) => {
      if (!(name in stubs)) throw new Error(`Unexpected dependency: ${name}`);
      return stubs[name];
    },
  });
  return mod.exports;
};

/** Values of another realm compared by content; the undefined fields go, as in the request's JSON. */
exports.plain = (value) => JSON.parse(JSON.stringify(value));
