const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

// The setup program is the bundled text of print-station-setup.cmd with this deployment's address inside.
const dir = path.join(__dirname, '../src/features/print-station');
const template = fs.readFileSync(path.join(dir, 'print-station-setup.cmd'), 'utf8');
const code = ts.transpileModule(fs.readFileSync(path.join(dir, 'setup.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const setup = {};
new Function('exports', 'require', code)(setup, (name) => {
  if (name.endsWith('?raw')) return { default: template };
  if (name === '@/lib/workspaces') return { PRINT_STATION_PATH: '/print-station' };
  return require(name);
});

test('the setup program opens the station of the deployment it was downloaded from', () => {
  const script = setup.printStationSetupScript('https://edu-pos.up.railway.app');
  assert.match(script, /^\$StationUrl = 'https:\/\/edu-pos\.up\.railway\.app\/print-station'\r$/m);
  assert.doesNotMatch(script, /__EDU_POS_STATION_URL__/);
  assert.match(script, /--kiosk-printing --app=\{1\}/, 'printing goes past the dialog');
  assert.match(script, /--user-data-dir="\{0\}"/, 'a profile of its own keeps the flags and the sign-in apart from the till');
});

test('Windows can run it: CRLF lines, no byte order mark, an ASCII batch head that hands over to PowerShell', () => {
  const script = setup.printStationSetupScript('http://localhost:5173');
  assert.notEqual(script.charCodeAt(0), 0xfeff);
  assert.equal(script.replace(/\r\n/g, '').includes('\n'), false);
  const head = script.slice(0, script.indexOf('#>'));
  assert.ok(head.startsWith('<# :\r\n'), 'the batch part is a PowerShell comment');
  assert.match(head, /^[\x00-\x7f]*$/, 'cmd.exe reads the batch part in the OEM code page');
  assert.match(head, /WindowsPowerShell\\v1\.0\\powershell\.exe/);
});

test('only the origin of the address is used, so nothing can break out of the quotes', () => {
  const script = setup.printStationSetupScript("http://localhost:5173/x?y='a b\"");
  assert.match(script, /^\$StationUrl = 'http:\/\/localhost:5173\/print-station'\r$/m);
  assert.throws(() => setup.printStationSetupScript('javascript:alert(1)'));
});
