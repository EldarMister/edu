// Собирает настоящее приложение EDU POS (React Native, официант) для браузера: по нему снимаются экраны обучения.
//   node app/build.mjs <папка mobile из ветки mobile> <папка с её node_modules> <папка с react-native-web и esbuild> <куда>
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { basename, dirname, extname, join, resolve, sep } from 'node:path';
import { imageSize } from './image-size.mjs';

const [mobile, deps, web, output] = process.argv.slice(2, 6).map((p) => resolve(p));
const base = import.meta.dirname, shims = join(base, 'shims');
const fromMobile = createRequire(join(deps, 'package.json')), fromWeb = createRequire(join(web, 'package.json'));
const { build, transform } = fromWeb('esbuild');
const inside = (path, folder) => path.startsWith(folder + sep);
const isApp = (path) => inside(path, mobile) && !path.includes(`${sep}node_modules${sep}`);
const isPackage = (path) => path.includes(`${sep}node_modules${sep}`);

const SHIMS = {
  'react-native': 'react-native.tsx', 'react-native-safe-area-context': 'safe-area.tsx', '@expo/vector-icons/Ionicons': 'icons.tsx', '@expo/vector-icons': 'icons.tsx',
  'expo-secure-store': 'secure-store.ts', 'expo-audio': 'audio.ts', 'expo-notifications': 'notifications.ts', 'expo-location': 'location.ts', 'expo-font': 'fonts.ts', 'socket.io-client': 'socket.ts', 'livekit-client': 'radio.ts', '@livekit/react-native': 'radio.ts',
  ...Object.fromEntries(['expo', 'expo-constants', 'expo-crypto', 'expo-network', 'expo-splash-screen', 'expo-system-ui', 'expo-device', 'expo-asset'].map((n) => [n, 'expo.tsx'])),
};
// Чего в браузере нет вовсе: вместо этих пакетов — пустые вызовы с теми же именами.
const NOTHING = ['expo-print', 'expo-sharing', 'expo-file-system', 'expo-file-system/legacy', 'expo-document-picker', 'expo-image-picker', 'expo-image-manipulator', 'react-native-webview', 'react-native-background-actions',
  'react-native-audio-api', '@react-native-community/datetimepicker', 'react-native-url-polyfill/auto', 'opusscript', '@react-native/assets-registry/registry'];
/** Имена, которые код приложения берёт из этих пакетов. */
async function namesOf() {
  const names = new Map(NOTHING.map((n) => [n, new Set()]));
  const files = [join(mobile, 'index.ts'), join(mobile, 'App.tsx'), ...(await readdir(join(mobile, 'src'), { recursive: true })).filter((f) => /\.tsx?$/.test(f)).map((f) => join(mobile, 'src', f))];
  for (const path of files) {
    const text = await readFile(path, 'utf8');
    for (const [, what, from] of text.matchAll(/import\s+(?!type\b)([^;'"]+?)\s+from\s+'([^']+)'/g)) {
      const set = names.get(from); if (!set) continue;
      const star = what.match(/\*\s+as\s+(\w+)/)?.[1]; if (star) for (const [, n] of text.matchAll(new RegExp('\\b' + star + '\\.(\\w+)', 'g'))) set.add(n);
      for (const n of (what.match(/\{([\s\S]*)\}/)?.[1] ?? '').split(',').map((x) => x.trim()).filter((x) => x && !x.startsWith('type '))) set.add(n.split(/\s+as\s+/)[0]);
    }
  }
  names.get('@react-native/assets-registry/registry').add('getAssetByID');
  return names;
}
const names = await namesOf();
const ONE_COPY = /^(react|react-dom|scheduler|react-native-web)(\/.*)?$/;
const ENDS = ['.ts', '.tsx', '.js', '.json', '/index.ts', '/index.tsx'];
const file = (target) => { for (const path of [target, ...ENDS.map((end) => target + end)]) if (extname(path) && existsSync(path)) return { path }; };

const edu = {
  name: 'edu-app',
  setup(b) {
    process.env.BABEL_ENV = 'production'; // Иначе в каждую анимацию попадёт путь этого компьютера.
    const babel = fromMobile('@babel/core'), worklets = fromMobile.resolve('react-native-reanimated/plugin');
    b.onResolve({ filter: /^edu-app$/ }, () => ({ path: join(mobile, 'index.ts') }));
    b.onResolve({ filter: /^edu:/ }, (args) => ({ path: args.path, namespace: 'edu' }));
    b.onLoad({ filter: /.*/, namespace: 'edu' }, async (args) => {
      const icons = join(deps, 'node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons');
      if (args.path === 'edu:ionicons-glyphs') return { contents: await readFile(join(icons, 'glyphmaps/Ionicons.json')), loader: 'json' };
      return { contents: `export { default } from ${JSON.stringify(join(icons, 'Fonts/Ionicons.ttf'))}`, resolveDir: icons };
    });
    b.onLoad({ filter: /.*/, namespace: 'nothing' }, (args) => ({ resolveDir: shims, loader: 'ts', contents: `import { quiet } from './nothing';\nexport default quiet('default');\n${[...names.get(args.path)].map((n) => `export const ${n} = quiet('${n}');`).join('\n')}` }));
    b.onResolve({ filter: /^@\// }, (args) => (isApp(args.importer) ? file(join(mobile, 'src', args.path.slice(2))) : undefined));
    b.onResolve({ filter: /^[^.]/ }, (args) => {
      if (args.kind === 'entry-point' || /^[A-Za-z]:|^\//.test(args.path)) return;
      if (args.path === 'react-native') return { path: join(shims, isPackage(args.importer) ? 'package-native.ts' : 'react-native.tsx') };
      if (args.path.startsWith('react-native-web/dist/')) return extname(args.path) === '.js' ? { path: join(web, 'node_modules', args.path) } : { path: join(web, 'node_modules', existsSync(join(web, 'node_modules', args.path + '.js')) ? args.path + '.js' : join(args.path, 'index.js')) };
      if (ONE_COPY.test(args.path) && !args.pluginData?.own) return b.resolve(args.path, { kind: args.kind, resolveDir: web, pluginData: { own: true } });
      if (names.has(args.path) && (isApp(args.importer) || args.path.startsWith('@react-native/'))) return { path: args.path, namespace: 'nothing' };
      if (args.path === 'react-native-safe-area-context') return { path: join(shims, 'safe-area.tsx') };
      if (isApp(args.importer)) { const shim = SHIMS[args.path]; if (shim) return { path: join(shims, shim) }; }
    });
    b.onResolve({ filter: /^\./ }, (args) => (isApp(args.importer) ? file(resolve(dirname(args.importer), args.path)) : undefined));
    b.onLoad({ filter: /\.(png|jpe?g|webp)$/ }, async (args) => {
      const data = await readFile(args.path), name = `${createHash('sha256').update(data).digest('hex').slice(0, 8)}${extname(args.path)}`, [width, height] = imageSize(args.path, data);
      await writeFile(join(output, 'assets', name), data);
      return { contents: `module.exports = { uri: new URL(${JSON.stringify(`assets/${name}`)}, location.origin + '/').href, width: ${width}, height: ${height} };`, loader: 'js' };
    });
    b.onLoad({ filter: /\.(wav|mp3|ogg|ttf|task|html)$/ }, async (args) => {
      const data = await readFile(args.path), name = `${basename(args.path, extname(args.path)).toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${createHash('sha256').update(data).digest('hex').slice(0, 5)}${extname(args.path)}`;
      await writeFile(join(output, 'assets', name), data);
      return { contents: `module.exports = new URL(${JSON.stringify(`assets/${name}`)}, location.origin + '/').href;`, loader: 'js' };
    });
    // Свой шаг сборки Reanimated: без него анимации были бы не такими, как в приложении.
    b.onLoad({ filter: /\.tsx?$/ }, async (args) => {
      if (!isApp(args.path)) return;
      let text = await readFile(args.path, 'utf8');
      // На телефоне кнопка «Счёт» одна в столбце держит свои 48 точек; браузер с `flex: 1` сжимает её до высоты букв.
      if (args.path.endsWith('OrderDetailScreen.tsx')) text = text.replace('preReceiptWide: { flex: 1,', 'preReceiptWide: { flex: 1, minHeight: 48,');
      if (!/reanimated|worklet|gesture-handler/.test(text)) return { contents: text, loader: args.path.endsWith('x') ? 'tsx' : 'ts' };
      const { code } = await transform(text, { loader: args.path.endsWith('x') ? 'tsx' : 'ts', jsx: 'automatic', target: 'es2022', sourcefile: args.path });
      const result = await babel.transformAsync(code, { filename: args.path, babelrc: false, configFile: false, compact: false, plugins: [worklets] });
      return { contents: result.code, loader: 'js' };
    });
    b.onLoad({ filter: /js-reanimated[\\/]webUtils(\.web)?\.js$/ }, () => ({ loader: 'js', resolveDir: web, contents: `import toDom from 'react-native-web/dist/exports/StyleSheet/compiler/createReactDOMStyle'; import { preprocess } from 'react-native-web/dist/exports/StyleSheet/preprocess';
      export const createReactDOMStyle = style => toDom(preprocess(style)); export const createTransformValue = undefined, createTextShadowValue = undefined;` }));
    b.onLoad({ filter: /compiler[\\/]createReactDOMStyle\.js$/ }, async (args) => ({ loader: 'js', contents: (await readFile(args.path, 'utf8')).replace(/SYSTEM_FONT_STACK = .*;/, "SYSTEM_FONT_STACK = 'Inter,sans-serif';") }));
    b.onLoad({ filter: /js-reanimated[\\/]index\.js$/ }, async (args) => ({ loader: 'js', contents: (await readFile(args.path, 'utf8'))
      .replace("typeof component.setNativeProps === 'function'", "typeof component.setNativeProps === 'function' && !(component instanceof Element)") }));
  },
};

await rm(output, { recursive: true, force: true }); await mkdir(join(output, 'assets'), { recursive: true });
const { version } = JSON.parse(await readFile(join(mobile, 'app.json'), 'utf8')).expo;
const result = await build({
  entryPoints: { app: join(base, 'index.ts') }, outdir: output, bundle: true, splitting: true, format: 'esm', target: 'es2022', minify: !process.argv.includes('--debug'), sourcemap: false, metafile: true,
  chunkNames: 'chunk-[hash]', jsx: 'automatic', logLevel: 'warning', legalComments: 'none', plugins: [edu], nodePaths: [join(web, 'node_modules'), join(deps, 'node_modules')],
  mainFields: ['browser', 'module', 'main'], resolveExtensions: ['.web.tsx', '.web.ts', '.web.js', '.tsx', '.ts', '.mjs', '.js', '.json'],
  tsconfigRaw: { compilerOptions: { experimentalDecorators: true, useDefineForClassFields: true } }, loader: { '.js': 'jsx' },
  define: { __DEV__: 'false', global: 'globalThis', __APP_VERSION__: JSON.stringify(version), 'process.env.NODE_ENV': '"production"', 'process.env.EXPO_PUBLIC_API_URL': '"https://film.invalid"',
    'process.env.EXPO_PUBLIC_WEB_URL': '"https://film.invalid"', 'process.env.EXPO_OS': '"web"' },
  banner: { js: 'globalThis.process??={env:{},cwd:()=>"/"};' },
});
await writeFile(join(output, 'app.css'), '');
await writeFile(join(output, 'index.html'), await readFile(join(base, 'index.html')));
const bytes = Object.values(result.metafile.outputs).reduce((sum, f) => sum + f.bytes, 0);
console.log(`EDU POS ${version}: ${(bytes / 1024 / 1024).toFixed(2)} МБ кода, ${(await readdir(join(output, 'assets'))).length} файлов`);
