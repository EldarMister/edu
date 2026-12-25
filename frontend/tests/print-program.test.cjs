const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const root = path.join(__dirname, '../..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const code = ts.transpileModule(read('frontend/src/features/print-station/program.ts'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const page = { TextEncoder, Uint8Array, Error };

function load(context = {}) {
  const exports = {};
  vm.runInNewContext(code, { exports, ...page, ...context });
  return exports;
}
const bytes = (...values) => new Uint8Array(values).buffer;

test('the program from another site carries the address of that site at its end, with the mark the program looks for', () => {
  const file = Buffer.from(load().programForSite(bytes(0x4d, 0x5a, 1, 2, 3), 'https://test.example'));
  assert.deepEqual([...file.subarray(0, 5)], [0x4d, 0x5a, 1, 2, 3], 'the program itself is unchanged');
  assert.equal(file.subarray(5).toString('utf8'), '\nEDUPOS-PRINT-SITE:https://test.example');
  const mark = read('windows-print/src/SiteInfo.cs').match(/const string Mark = "(.*)";/)[1];
  assert.equal(JSON.parse(`"${mark}"`) + 'https://test.example', file.subarray(5).toString('utf8'), 'the program reads the same mark');
});

test('a page given instead of the missing program is not saved as a program', () => {
  assert.throws(() => load().programForSite(new TextEncoder().encode('<!doctype html>').buffer, 'https://test.example'), /нет на этом сайте/);
});

test('the main site gives the file as it is', async () => {
  const saved = [];
  const { downloadProgram, PRINT_PROGRAM, TILL_PROGRAM } = load({
    window: { location: { hostname: 'edu-pos.com', origin: 'https://edu-pos.com' } },
    fetch: () => assert.fail('nothing to change in the file'),
    document: {
      createElement: () => ({ click() { saved.push([this.href, this.download]); }, remove() {} }),
      body: { appendChild() {} },
    },
  });
  await downloadProgram(PRINT_PROGRAM);
  await downloadProgram(TILL_PROGRAM);
  assert.deepEqual(saved, [['/downloads/edu-pos-print.exe', 'EDU-POS-Print-Setup.exe'], ['/downloads/edu-pos-till.exe', 'EDU-POS-Till-Setup.exe']]);
});

for (const [source, name] of [['windows-print', 'edu-pos-print'], ['windows-pos', 'edu-pos-till']]) {
  test(`the site holds ${name} of the version in the source`, () => {
    const version = read(`${source}/src/AssemblyInfo.cs`).match(/AssemblyFileVersion\("([\d.]+)"\)/)[1];
    assert.equal(read(`frontend/public/downloads/${name}.version`).trim(), version, `run ${source}/build.ps1 -Publish`);
    const program = fs.readFileSync(path.join(root, `frontend/public/downloads/${name}.exe`));
    assert.equal(program.subarray(0, 2).toString(), 'MZ');
    assert.ok(!program.includes('EDUPOS-PRINT-SITE:http'), 'the published file belongs to no test site');
  });
}
