import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { execSync } from 'node:child_process';
import { fileURLToPath, URL } from 'node:url';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { APP_RELOAD_PARAM } from './src/lib/app-update';

const pkg = createRequire(import.meta.url)('./package.json') as { version: string };

function git(cmd: string): string | null {
  try {
    return execSync(cmd).toString().trim() || null;
  } catch {
    return null;
  }
}

const env = process.env;

/** Коммит сборки: сначала из git, потом из env хостинга. Нет — пустая строка (без «dev»). */
function buildCommit(): string {
  const sha =
    git('git rev-parse --short HEAD') ??
    env.RAILWAY_GIT_COMMIT_SHA ??
    env.VERCEL_GIT_COMMIT_SHA ??
    env.COMMIT_REF ?? // Netlify
    env.RENDER_GIT_COMMIT ??
    env.GITHUB_SHA ??
    env.SOURCE_VERSION ?? // Heroku/Cloudflare
    '';
  return sha ? sha.slice(0, 7) : '';
}

/**
 * Маркетинговая версия `major.minor.patch`. major.minor — из package.json
 * (контролируется вручную для крупных релизов). patch — авто-инкремент по числу
 * сборок/коммитов: git-счётчик, иначе номер CI-сборки, иначе VITE_APP_BUILD из env,
 * иначе patch из package.json. Версия меняется на каждой сборке, где доступен любой
 * из этих источников.
 */
function appVersion(): string {
  if (env.VITE_APP_VERSION) return env.VITE_APP_VERSION; // явный полный оверрайд
  const [major = '0', minor = '1', patch = '0'] = pkg.version.split('.');
  const build =
    env.VITE_APP_BUILD ?? // явный приоритет (переменная Railway)
    git('git rev-list --count HEAD') ?? // локально/где есть git — авто-счётчик
    env.GITHUB_RUN_NUMBER ?? // GitHub Actions
    env.BUILD_NUMBER ??
    patch;
  const buildNumber = Number(build);
  if (Number.isFinite(buildNumber) && buildNumber > 0) {
    const release = Math.floor((buildNumber - 1) / 100) + 1;
    const releasePatch = buildNumber - (release - 1) * 100;
    return `${major}.${release}.${releasePatch}`;
  }
  return `${major}.${minor}.${build}`;
}

/**
 * /downloads/print-station.json: what the print station's Windows program (windows-print/) reads from the site — the
 * server's address and the newest version of the program itself, which it then downloads and installs.
 */
function printProgramInfo(): Plugin {
  let api = '';
  const program = (name: string) => {
    const file = resolve(`./public/downloads/${name}.exe`);
    return existsSync(file) ? {
      version: readFileSync(resolve(`./public/downloads/${name}.version`), 'utf-8').trim(),
      file: `/downloads/${name}.exe`,
      sha256: createHash('sha256').update(readFileSync(file)).digest('hex'),
    } : undefined;
  };
  // The till for Windows (windows-pos/) reads the same file: its own part is `till`.
  const info = () => JSON.stringify({ api, ...program('edu-pos-print'), till: program('edu-pos-till') }, null, 2);
  return {
    name: 'print-program-info',
    configResolved(config) {
      // The same address as in src/lib/api.ts.
      api = config.env.VITE_API_URL ?? 'http://localhost:3000';
    },
    configureServer(server) {
      server.middlewares.use('/downloads/print-station.json', (_request, response) => {
        response.setHeader('Content-Type', 'application/json');
        response.end(info());
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'downloads/print-station.json', source: info() });
    },
  };
}

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(appVersion()),
    __APP_COMMIT__: JSON.stringify(buildCommit()),
    __APP_BUILT_AT__: JSON.stringify(new Date().toISOString()),
  },
  plugins: [
    react(),
    /** Записывает /public/version.json при каждой сборке для механизма авто-обновления. */
    {
      name: 'write-version-json',
      buildStart() {
        const commit = buildCommit();
        const json = JSON.stringify({ commit, builtAt: new Date().toISOString() }, null, 2);
        writeFileSync(resolve('./public/version.json'), json, 'utf-8');
      },
    } as Plugin,
    printProgramInfo(),
    VitePWA({
      registerType: 'autoUpdate',
      // The Apple icon and the favicon are in the precache with the app (manifest icons are added by the plugin;
      // the launch animation draws its letters itself and needs no images).
      includeAssets: ['icons/apple-touch-icon-180.png', 'icons/favicon-32.png', 'icons/notification-badge.png', 'brand/edupos-wordmark-light.svg', 'brand/edupos-wordmark-dark.svg', 'brand/edupos-mark.svg', 'sounds/*.mp3', 'sounds/*.wav', 'sounds/*.ogg'],
      workbox: {
        importScripts: ['push-sw.js'],
        // The main bundle is above the default 2 MiB: past the limit the build fails and the app cannot work offline.
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        // Hand recognition is opt-in. Never download its large model/WASM at PWA installation.
        globIgnores: ['**/vision_wasm*', '**/hand.worker-*', '**/hand_landmarker.task'],
        runtimeCaching: [{
          urlPattern: /\/(?:assets\/(?:vision_wasm[^/]*\.(?:js|wasm)|hand\.worker-[^/]+\.js)|hand-control\/hand_landmarker\.task)(?:\?|$)/,
          handler: 'CacheFirst',
          options: {
            cacheName: 'hand-control-assets-v1',
            expiration: { maxEntries: 8, maxAgeSeconds: 365 * 24 * 60 * 60 },
            cacheableResponse: { statuses: [200] },
          },
        }],
        // Новый SW активируется сразу — не ждёт закрытия всех вкладок
        skipWaiting: true,
        clientsClaim: true,
        // Files to download are not pages of the app.
        navigateFallbackDenylist: [/^\/downloads\//, new RegExp(`[?&]${APP_RELOAD_PARAM}=\\d+(?:&|$)`)],
        // SW-файл не кэшируется HTTP-кэшем браузера — всегда проверяется с сервера
        // (без этого браузер может игнорировать обновления до 24 часов)
      },

      manifest: {
        name: 'EDU POS',
        short_name: 'EDU POS',
        description: 'POS-система для кафе/ресторана',
        // The launch surface is dark like the launch animation; the app applies its own theme after it.
        theme_color: '#090A0C',
        background_color: '#090A0C',
        display: 'standalone',
        start_url: '/',
        icons: [
          // public/brand/edupos-app-icon.svg: the e at 63% of the height; maskable at 55%, inside the safe circle.
          { src: 'icons/edupos-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/edupos-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icons/edupos-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: 'icons/edupos-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      devOptions: { enabled: false },
    }),
  ],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    port: 5173,
    host: true,
  },
});
