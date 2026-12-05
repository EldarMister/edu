const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

function load(relative) {
  const filename = path.join(__dirname, '..', relative);
  const compiled = new Module(filename, module);
  compiled.filename = filename;
  compiled.paths = Module._nodeModulePaths(path.dirname(filename));
  compiled._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText, filename);
  return compiled.exports;
}

const { loginCountry, formatLoginPhone, parseLoginPhone, loginPhoneValue } = load('src/lib/loginPhone.ts');
const kg = loginCountry('KG');
const ru = loginCountry('RU');

test('the local number takes the country mask as it is typed', () => {
  assert.equal(formatLoginPhone('', kg), '');
  assert.equal(formatLoginPhone('5', kg), '(5');
  assert.equal(formatLoginPhone('555', kg), '(555');
  assert.equal(formatLoginPhone('5551', kg), '(555) 1');
  assert.equal(formatLoginPhone('555123456', kg), '(555) 123 456');
  assert.equal(formatLoginPhone('9123456789', ru), '(912) 345-67-89');
  assert.equal(formatLoginPhone('91234567', ru), '(912) 345-67');
});

test('typing keeps the chosen country and stops at its length', () => {
  assert.deepEqual(parseLoginPhone('(555) 123 4567', kg), { country: kg, digits: '555123456' });
  assert.deepEqual(parseLoginPhone('(912', ru), { country: ru, digits: '912' });
  // Deleting the last digit through a mask symbol still removes digits.
  assert.deepEqual(parseLoginPhone('(555) ', kg), { country: kg, digits: '555' });
});

test('a pasted full number picks its country', () => {
  assert.deepEqual(parseLoginPhone('+996 555 123 456', ru), { country: kg, digits: '555123456' });
  assert.deepEqual(parseLoginPhone('996555123456', kg), { country: kg, digits: '555123456' });
  assert.deepEqual(parseLoginPhone('+7 (912) 345-67-89', kg), { country: ru, digits: '9123456789' });
  assert.deepEqual(parseLoginPhone('89123456789', kg), { country: ru, digits: '9123456789' });
  assert.deepEqual(parseLoginPhone('0555123456', kg), { country: kg, digits: '555123456' });
  // Ten Russian digits that begin with 7 are a local number, not a code.
  assert.deepEqual(parseLoginPhone('7123456789', ru), { country: ru, digits: '7123456789' });
});

test('the server gets the full international number, or the digits alone while incomplete', () => {
  assert.equal(loginPhoneValue('555123456', kg), '+996555123456');
  assert.equal(loginPhoneValue('9123456789', ru), '+79123456789');
  assert.equal(loginPhoneValue('1234', kg), '1234');
});
