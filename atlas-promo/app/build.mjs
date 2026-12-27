// Собирает настоящее приложение Atlas (клиент) для браузера: по нему снимаются экраны ролика. Основа — web/scripts/simulator/build-phone.mjs из Atlas.
//   node app/build.mjs <копия Atlas> <папка с node_modules Atlas> <куда> [client|driver]
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { basename, dirname, extname, join, resolve, sep } from 'node:path';

const [atlasDir, depsDir, out] = process.argv.slice(2, 5).map(p => resolve(p)), variant = process.argv[5] === 'driver' ? 'driver' : 'client';
const web = join(depsDir, 'web'), mobile = join(atlasDir, 'mobile'), mobileDeps = join(depsDir, 'mobile'), server = join(atlasDir, 'server');
// У водителя свои вход, сервер и запуск; замены телефонных частей общие.
const base = import.meta.dirname, source = variant === 'driver' ? join(base, '../driver/app') : base, output = out, shims = join(base, 'shims');
const fromMobile = createRequire(join(mobileDeps, 'package.json')), fromWeb = createRequire(join(web, 'package.json'));
const { build, transform } = fromWeb('esbuild');
const inside = (path, folder) => path.startsWith(folder + sep);
const isApp = path => inside(path, mobile) && !path.includes(`${sep}node_modules${sep}`);
const isPackage = path => path.includes(`${sep}node_modules${sep}`);

const SHIMS = {
  'react-native': 'react-native.tsx', 'react-native-safe-area-context': 'safe-area.tsx', '@maplibre/maplibre-react-native': 'maplibre.tsx', '@expo/vector-icons': 'icons.tsx',
  'expo-location': 'location.ts', 'expo-task-manager': 'task-manager.ts', 'expo-secure-store': 'secure-store.ts', 'expo-file-system': 'file-system.ts', 'expo-file-system/legacy': 'file-system.ts',
  'expo-audio': 'audio.ts', 'expo-speech': 'speech.ts', 'expo-linear-gradient': 'linear-gradient.tsx', 'expo-notifications': 'notifications.ts', 'expo-font': 'fonts.ts',
  '@react-native-community/netinfo': 'netinfo.ts', 'socket.io-client': 'socket.ts',
  ...Object.fromEntries(['expo', 'expo/fetch', 'expo-status-bar', 'expo-splash-screen', 'expo-keep-awake', 'expo-glass-effect', 'expo-camera', 'expo-image-picker', 'expo-document-picker', 'expo-image-manipulator', 'expo-contacts',
    'expo-clipboard', 'expo-sharing', 'expo-device', 'expo-constants', '@react-native-picker/picker', '@react-native-community/datetimepicker'].map(name => [name, 'misc.tsx'])),
};
const ONE_COPY = /^(react|react-dom|scheduler|react-native-web|maplibre-gl)(\/.*)?$/;

function imageSize(file, data) {
  if (data.toString('latin1', 1, 4) === 'PNG') return [data.readUInt32BE(16), data.readUInt32BE(20)];
  if (data.toString('latin1', 8, 12) === 'WEBP') {
    const kind = data.toString('latin1', 12, 16);
    if (kind === 'VP8X') return [data.readUIntLE(24, 3) + 1, data.readUIntLE(27, 3) + 1];
    if (kind === 'VP8L') { const bits = data.readUInt32LE(21); return [(bits & 16383) + 1, (bits >> 14 & 16383) + 1]; }
    return [data.readUInt16LE(26) & 16383, data.readUInt16LE(28) & 16383];
  }
  for (let at = 2; at < data.length;) { const marker = data[at + 1], length = data.readUInt16BE(at + 2); if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return [data.readUInt16BE(at + 7), data.readUInt16BE(at + 5)]; at += 2 + length; }
  throw new Error(`Unknown image ${file}`);
}

const atlas = {
  name: 'atlas-app',
  setup(b) {
    process.env.BABEL_ENV = 'production'; // Otherwise every worklet carries its source map and the path of this computer.
    const babel = fromMobile('@babel/core'), worklets = fromMobile.resolve('react-native-reanimated/plugin');
    b.onResolve({ filter: /^atlas-app$/ }, () => ({ path: join(mobile, 'index.ts') }));
    b.onResolve({ filter: /^atlas-app\// }, args => ({ path: join(mobile, 'src', args.path.slice('atlas-app/'.length) + '.ts') }));
    b.onResolve({ filter: /^atlas-server\// }, args => ({ path: join(server, 'src', args.path.slice('atlas-server/'.length) + '.ts') }));
    if (variant === 'driver') b.onResolve({ filter: /^\.\.\/(backend|signin)$/ }, args => inside(args.importer, shims) ? { path: join(source, args.path.slice(3) + '.ts') } : undefined);
    b.onResolve({ filter: /^atlas:/ }, args => ({ path: args.path, namespace: 'atlas' }));
    b.onLoad({ filter: /.*/, namespace: 'atlas' }, async args => {
      const icons = join(mobileDeps, 'node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons');
      if (args.path === 'atlas:ionicons-glyphs') return { contents: await readFile(join(icons, 'glyphmaps/Ionicons.json')), loader: 'json' };
      if (args.path === 'atlas:ionicons-font') return { contents: `export { default } from ${JSON.stringify(join(icons, 'Fonts/Ionicons.ttf'))}`, resolveDir: icons };
      // Знаки и ограничения скорости — свой список сервера Atlas, вырезанный по городу.
      const all = JSON.parse(await readFile(join(server, 'data/road-features-kg.json'), 'utf8')), near = p => p.latitude > 41.155 && p.latitude < 41.228 && p.longitude > 72.135 && p.longitude < 72.225;
      return { contents: JSON.stringify({ generatedAt: all.generatedAt, sourceTimestamp: all.sourceTimestamp, elements: all.elements.filter(near), speedWays: (all.speedWays ?? []).filter(w => w.geometry.some(near)), nearbyRoads: (all.nearbyRoads ?? []).filter(w => w.geometry.some(near)) }), loader: 'json' };
    });
    b.onResolve({ filter: /^[^.]/ }, args => {
      if (args.kind === 'entry-point' || /^[A-Za-z]:|^\//.test(args.path)) return;
      if (inside(args.importer, server)) return { path: join(shims, 'server.ts') };
      if (args.path === 'react-native') return { path: join(shims, isPackage(args.importer) ? 'package-native.ts' : 'react-native.tsx') };
      if (args.path.startsWith('react-native-web/dist/')) return { path: join(web, 'node_modules', existsSync(join(web, 'node_modules', args.path + '.js')) ? args.path + '.js' : join(args.path, 'index.js')) };
      if (ONE_COPY.test(args.path) && !args.pluginData?.own) return b.resolve(args.path, { kind: args.kind, resolveDir: web, pluginData: { own: true } });
      if (isApp(args.importer)) { const shim = SHIMS[args.path]; if (shim) return { path: join(shims, shim) }; }
      return;
    });
    // `TaxiMap` means the phone's TaxiMap.tsx, not the web version beside it.
    b.onResolve({ filter: /^\./ }, args => {
      if (!isApp(args.importer)) return;
      const target = resolve(dirname(args.importer), args.path);
      // Сохранённую на телефоне карту дороги заменяет та же карта из сети: рисунок у них один.
      if (target === join(mobile, 'src', 'native', 'offlineMap')) return { path: target + '.web.ts' };
      for (const path of [target, ...['.ts', '.tsx', '.cjs', '.js', '.json', '/index.ts', '/index.tsx'].map(end => target + end)]) if (extname(path) && existsSync(path)) return { path };
      return;
    });
    b.onLoad({ filter: /\.(png|jpe?g|webp)$/ }, async args => {
      // Pictures of the food, sign-up and client screens: the signed-in driver never opens them.
      if (variant === 'client' && /[\\/]assets[\\/](food|registration|brands)[\\/]/.test(args.path) || variant === 'driver' && /[\\/]assets[\\/](food|home)[\\/]/.test(args.path)) return { contents: `module.exports = { uri: "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==", width: 1, height: 1 };`, loader: 'js' };
      const data = await readFile(args.path), name = `${createHash('sha256').update(data).digest('hex').slice(0, 8)}${extname(args.path)}`, [width, height] = imageSize(args.path, data);
      await writeFile(join(output, 'assets', name), data);
      return { contents: `module.exports = { uri: new URL(${JSON.stringify(`assets/${name}`)}, document.baseURI).href, width: ${width}, height: ${height} };`, loader: 'js' };
    });
    b.onLoad({ filter: /\.(wav|ttf)$/ }, async args => {
      const data = await readFile(args.path), name = `${basename(args.path, extname(args.path)).toLowerCase().replace(/[^a-z0-9]+/g, '-')}${extname(args.path)}`;
      await writeFile(join(output, 'assets', name), data);
      return { contents: `module.exports = new URL(${JSON.stringify(`assets/${name}`)}, document.baseURI).href;`, loader: 'js' };
    });
    // Reanimated's own compiler step: without it the animations of the app are not the app's.
    b.onLoad({ filter: /\.tsx?$/ }, async args => {
      if (!isApp(args.path)) return;
      const text = await readFile(args.path, 'utf8');
      if (!/reanimated|worklet|gesture-handler/.test(text)) return;
      const { code } = await transform(text, { loader: args.path.endsWith('x') ? 'tsx' : 'ts', jsx: 'automatic', target: 'es2022', sourcefile: args.path });
      const result = await babel.transformAsync(code, { filename: args.path, babelrc: false, configFile: false, compact: false, plugins: [worklets] });
      return { contents: result.code, loader: 'js' };
    });
    // Reanimated looks for style helpers that React Native Web 0.22 moved.
    b.onLoad({ filter: /webUtils\.web\.js$/ }, () => ({ loader: 'js', resolveDir: web, contents: `import toDom from 'react-native-web/dist/exports/StyleSheet/compiler/createReactDOMStyle'; import { preprocess } from 'react-native-web/dist/exports/StyleSheet/preprocess';
      export const createReactDOMStyle = style => toDom(preprocess(style)); export const createTransformValue = undefined, createTextShadowValue = undefined;` }));
    // Text without a font of its own is Roboto on Android.
    b.onLoad({ filter: /compiler[\\/]createReactDOMStyle\.js$/ }, async args => ({ loader: 'js', contents: (await readFile(args.path, 'utf8')).replace(/SYSTEM_FONT_STACK = .*;/, "SYSTEM_FONT_STACK = 'Roboto,sans-serif';") }));
    // Animated native properties go to the browser map instead of a DOM element.
    b.onLoad({ filter: /js-reanimated[\\/]index\.js$/ }, async args => ({ loader: 'js', contents: (await readFile(args.path, 'utf8'))
      .replace('if (viewRef) {', `if (viewRef) {
    let fiber = viewRef._reactInternals?.child;
    while (fiber && !fiber.stateNode?.setNativeProps && typeof fiber.type !== 'string') fiber = fiber.child;
    if (fiber?.stateNode?.setNativeProps && typeof fiber.type !== 'string') { fiber.stateNode.setNativeProps(updates); return; }`)
      // React Native Web leaves an empty setNativeProps on its elements; their styles are written directly.
      .replace("typeof component.setNativeProps === 'function'", "typeof component.setNativeProps === 'function' && !(component instanceof Element)") }));
  },
};

async function run() {
  if (!existsSync(join(mobileDeps, 'node_modules'))) throw new Error('Install the app first: npm --prefix mobile ci');
  await rm(output, { recursive: true, force: true }); await mkdir(join(output, 'assets'), { recursive: true });
  const version = (await readFile(join(mobile, 'app.config.ts'), 'utf8')).match(/version: '([\d.]+)'/)[1];
  const result = await build({
    entryPoints: { app: join(source, 'index.ts') }, outdir: output, bundle: true, splitting: true, format: 'esm', target: 'es2022', minify: !process.argv.includes('--debug'), sourcemap: process.argv.includes('--debug') ? 'inline' : false, metafile: true,
    chunkNames: 'chunk-[hash]', jsx: 'automatic', logLevel: 'warning', legalComments: 'none', plugins: [atlas], nodePaths: [join(web, 'node_modules'), join(mobileDeps, 'node_modules')],
    mainFields: ['browser', 'module', 'main'], resolveExtensions: ['.web.tsx', '.web.ts', '.web.js', '.tsx', '.ts', '.mjs', '.js', '.json'],
    tsconfigRaw: { compilerOptions: { experimentalDecorators: true, useDefineForClassFields: true } }, loader: { '.js': 'jsx' },
    define: { __DEV__: 'false', global: 'globalThis', __APP_VERSION__: JSON.stringify(version), __VARIANT__: JSON.stringify(variant), 'process.env.NODE_ENV': '"production"', 'process.env.EXPO_PUBLIC_API_URL': '"https://film.invalid/api"',
      'process.env.EXPO_PUBLIC_TTS_URL': '"https://tts.film.invalid"', 'process.env.EXPO_OS': '"web"' },
    banner: { js: 'globalThis.process??={env:{},cwd:()=>"/"};' },
  });
  const roboto = [];
  for (const [subset, range] of [['latin', 'U+0000-00FF,U+2000-206F,U+20AC,U+2122,U+2212'], ['cyrillic', 'U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116'], ['cyrillic-ext', 'U+0460-048F,U+0492-04AF,U+04B2-052F']]) {
    const name = `roboto-${subset}-wght-normal.woff2`; await copyFile(join(web, 'node_modules/@fontsource-variable/roboto/files', name), join(output, 'assets', name));
    roboto.push(`@font-face{font-family:Roboto;font-weight:100 900;src:url(assets/${name}) format("woff2");unicode-range:${range}}`);
  }
  await writeFile(join(output, 'app.css'), `${roboto.join('\n')}\n${await readFile(fromWeb.resolve('maplibre-gl/dist/maplibre-gl.css'), 'utf8')}`);
  await writeFile(join(output, 'index.html'), await readFile(join(base, 'index.html')));
  await copyFile(join(atlasDir, 'web/public/simulator/city.json'), join(output, 'city.json'));
  const bytes = Object.values(result.metafile.outputs).reduce((sum, file) => sum + file.bytes, 0);
  console.log(`Atlas ${version}: ${(bytes / 1024 / 1024).toFixed(2)} MB of code, ${(await readdir(join(output, 'assets'))).length} assets`);
}

await run();
