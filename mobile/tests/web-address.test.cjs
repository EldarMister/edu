const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const root = path.join(__dirname, '..');
const PREVIOUS = 'edu-pos.up.railway.app';

/** src/config/env.ts as a build with these variables sees it. */
function env(variables = {}) {
  const output = ts.transpileModule(fs.readFileSync(path.join(root, 'src/config/env.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(output, { module, exports: module.exports, process: { env: variables } });
  return module.exports;
}

/** Hosts whose links Android offers to open in the app. */
function linkHosts(webUrl) {
  const saved = process.env.EXPO_PUBLIC_WEB_URL;
  if (webUrl) process.env.EXPO_PUBLIC_WEB_URL = webUrl; else delete process.env.EXPO_PUBLIC_WEB_URL;
  try {
    const { android } = require('../app.config.js')({ config: { android: {} } });
    const { data } = android.intentFilters.at(-1);
    const hosts = [...new Set(data.map((item) => item.host))];
    for (const host of hosts) assert.deepEqual(data.filter((item) => item.host === host).map((item) => item.pathPrefix), ['/menu/', '/m/', '/q/', '/queue', '/platform']);
    return hosts;
  } finally {
    if (saved === undefined) delete process.env.EXPO_PUBLIC_WEB_URL; else process.env.EXPO_PUBLIC_WEB_URL = saved;
  }
}

test('new links and the privacy policy use edu-pos.com', () => {
  const { WEB_URL, PRIVACY_POLICY_URL } = env();
  assert.equal(WEB_URL, 'https://edu-pos.com');
  assert.equal(PRIVACY_POLICY_URL, 'https://edu-pos.com/privacy.html');
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'eas.json'), 'utf8')).build['ios-production'].env.EXPO_PUBLIC_WEB_URL, WEB_URL);
});

test('QR codes printed with the previous address still open the app', () => {
  assert.deepEqual([...env().LINK_PREFIXES], ['edupos://', 'https://edu-pos.com', `https://${PREVIOUS}`]);
  assert.deepEqual(linkHosts(), ['edu-pos.com', PREVIOUS]);
});

test('a test build does not take over production links', () => {
  const web = 'https://pos-dev.example';
  assert.deepEqual([...env({ EXPO_PUBLIC_WEB_URL: `${web}/` }).LINK_PREFIXES], ['edupos://', web]);
  assert.deepEqual(linkHosts(web), ['pos-dev.example']);
});
