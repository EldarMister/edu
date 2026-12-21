const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../src/screens/admin/qr/customColor.ts'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const color = {};
vm.runInNewContext(compiled, { exports: color });
const HEX = /^#[0-9a-f]{6}$/;

test('the «Свой цвет» swatch follows the PWA conic gradient stops', () => {
  assert.equal(color.conicColor(0), '#e11d48');
  assert.equal(color.conicColor(0.2), '#f59e0b');
  assert.equal(color.conicColor(1), '#e11d48');
  assert.match(color.conicColor(0.1), HEX);
});

test('palette colours are lower-case #rrggbb the server accepts as an accent', () => {
  assert.equal(color.hslToHex(0, 100, 50), '#ff0000');
  assert.equal(color.hslToHex(120, 100, 25), '#008000');
  assert.equal(color.hslToHex(0, 0, 100), '#ffffff');
  const palette = color.customColorPalette().flat();
  assert.ok(palette.length > 50);
  for (const value of palette) assert.match(value, HEX);
  assert.equal(new Set(palette).size, palette.length);
});
