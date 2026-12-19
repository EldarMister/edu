const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

// The setup program is the bundled text of print-station-setup.cmd with this deployment's address inside.
const dir = path.join(__dirname, '../src/features/print-station');
const template = fs.readFileSync(path.join(dir, 'print-station-setup.cmd'), 'utf8');
const keeper = fs.readFileSync(path.join(dir, 'print-station-keeper.ps1'), 'utf8');
const code = ts.transpileModule(fs.readFileSync(path.join(dir, 'setup.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const setup = {};
new Function('exports', 'require', code)(setup, (name) => {
  if (name.endsWith('.cmd?raw')) return { default: template };
  if (name.endsWith('.ps1?raw')) return { default: keeper };
  if (name === '@/lib/workspaces') return { PRINT_STATION_PATH: '/print-station' };
  return require(name);
});

test('the setup program opens the station of the deployment it was downloaded from', () => {
  const script = setup.printStationSetupScript('https://edu-pos.up.railway.app');
  assert.match(script, /^\$StationUrl = 'https:\/\/edu-pos\.up\.railway\.app\/print-station\?bg=1'\r$/m);
  assert.doesNotMatch(script, /__EDU_POS_STATION_URL__/);
});

/** The background program the setup writes to disk, decoded from the setup program. */
function bundledKeeper(script) {
  const base64 = script.match(/^\$KeeperBase64 = '([A-Za-z0-9+/=]+)'\r$/m);
  assert.ok(base64, 'the background program is inside');
  return Buffer.from(base64[1], 'base64');
}

test('the background program is written as UTF-8 with a byte order mark, CRLF lines, unchanged', () => {
  const bytes = bundledKeeper(setup.printStationSetupScript('http://localhost:5173'));
  assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'Windows PowerShell 5.1 reads Cyrillic only with the mark');
  const text = bytes.subarray(3).toString('utf8');
  assert.equal(text, keeper.replace(/\r?\n/g, '\r\n'));
});

test('the background program starts the browser past the print dialog, in a profile of its own', () => {
  assert.match(keeper, /'--kiosk-printing'/, 'printing goes past the dialog');
  assert.match(keeper, /--user-data-dir="\{0\}"/, 'a profile of its own keeps the flags and the sign-in apart from the till');
  assert.match(keeper, /'--disable-backgrounding-occluded-windows'/, 'a hidden window keeps working');
  // The page ends its title with the same mark the program looks for.
  const page = fs.readFileSync(path.join(dir, 'PrintStationApp.tsx'), 'utf8');
  const mark = keeper.match(/^\$Mark = '([^']+)'/m)[1];
  assert.ok(page.includes(`const TITLE_MARK = '${mark}';`));
});

test('sign-in starts the background program, the desktop shortcut opens its window', () => {
  const script = setup.printStationSetupScript('http://localhost:5173');
  assert.match(script, /GetFolderPath\('Startup'\); Arguments = \$keeperArguments;/);
  assert.match(script, /GetFolderPath\('Desktop'\); Arguments = \(\$keeperArguments \+ ' -Show'\)/);
  assert.match(script, /-WindowStyle Hidden -File "\{0\}"/);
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
  assert.match(script, /^\$StationUrl = 'http:\/\/localhost:5173\/print-station\?bg=1'\r$/m);
  assert.throws(() => setup.printStationSetupScript('javascript:alert(1)'));
});
