import { Alert } from 'react-native';
import { randomUUID } from 'expo-crypto';
import * as FileSystem from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { waitForNativePrintReturn } from '../screens/admin/nativePrintLifecycle';

const CHANNEL = 'edu:pwa-browser';
const RESULT_EVENT = 'edu:pwa-browser-result';
const MAX_FILE_BYTES = 12 * 1024 * 1024;
const MAX_HTML_CHARS = 2 * 1024 * 1024;
const CHUNK_SIZE = 128 * 1024;
const DOWNLOAD_TIMEOUT_MS = 30_000;
const MAX_POPUPS = 3;
const FILE_TYPES: Record<string, string> = {
  csv: 'text/csv',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
};

type Download = {
  id: string;
  name: string;
  mimeType: string;
  length: number;
  chunks: string[];
  received: number;
  timer: ReturnType<typeof setTimeout>;
};

const browserScript = String.raw`
  if (window.top !== window || window.location.origin !== config.origin ||
      !window.ReactNativeWebView || window.__eduPwaBrowserCompatibility) return;
  window.__eduPwaBrowserCompatibility = true;

  const originals = { open: window.open, click: HTMLAnchorElement.prototype.click };
  const pending = new Map();
  let sequence = 0;
  let popups = 0;
  let downloading = false;

  function send(type, details) {
    window.ReactNativeWebView.postMessage(JSON.stringify({
      channel: config.channel, token: config.token, type: type, ...details,
    }));
  }

  function nextId() {
    sequence += 1;
    return Date.now().toString(36) + '-' + sequence.toString(36);
  }

  function pendingResult(id, callback) {
    const timer = window.setTimeout(function () {
      const finish = pending.get(id);
      if (finish) finish(false);
    }, 60 * 60 * 1000);
    pending.set(id, function (ok) {
      pending.delete(id);
      clearTimeout(timer);
      callback(ok);
    });
  }

  window.addEventListener(config.resultEvent, function (event) {
    const result = event.detail;
    if (!result || result.token !== config.token) return;
    const finish = pending.get(result.id);
    if (finish) finish(result.ok === true);
  });

  function isPrintMedia(media) {
    const value = media && media.mediaText;
    if (!value) return true;
    return value.split(',').some(function (query) {
      const type = /^(?:(only|not)\s+)?(all|print|screen|speech)\b/i.exec(query.trim());
      if (!type) return true;
      const matches = /^(all|print)$/i.test(type[2]);
      return type[1] && type[1].toLowerCase() === 'not' ? !matches : matches;
    });
  }

  function printLandscape(doc) {
    // Production styles are linked, so the serialized HTML lacks their @page rules.
    const sizes = new Map();
    const visited = new Set();
    let namedPage;

    function readSheet(sheet) {
      if (!sheet || sheet.disabled || visited.has(sheet) || !isPrintMedia(sheet.media)) return;
      visited.add(sheet);
      let rules;
      try {
        rules = sheet.cssRules;
      } catch {
        // Cross-origin links can apply styles without granting access to their rules.
        return;
      }
      readRules(rules);
    }

    function readRules(rules) {
      for (const rule of Array.from(rules || [])) {
        if (!isPrintMedia(rule.media)) continue;
        if (rule.type === 6) {
          const size = rule.style.getPropertyValue('size');
          if (!size) continue;
          const name = /^[-\w]+/.exec((rule.selectorText || '').trim());
          sizes.set(name ? name[0] : '', /\blandscape\b/i.test(size));
        } else {
          if (rule.type === 1) {
            const page = rule.style.getPropertyValue('page').trim();
            if (page && page !== 'auto') {
              try {
                if (doc.querySelector(rule.selectorText)) namedPage = page;
              } catch {
                // Pseudo-element selectors are not DOM elements.
              }
            }
          }
          if (rule.styleSheet) readSheet(rule.styleSheet);
          else if (rule.cssRules) readRules(rule.cssRules);
        }
      }
    }

    Array.from(doc.styleSheets).forEach(readSheet);
    return sizes.get(namedPage) ?? sizes.get('') ?? false;
  }
  function printDocument(win, close) {
    const id = nextId();
    try {
      const doc = win.document;
      const copy = doc.documentElement.cloneNode(true);
      const head = copy.querySelector('head');
      copy.querySelectorAll('script,iframe,object,embed,base,meta[http-equiv],link:not([rel="stylesheet"])').forEach(function (node) {
        node.remove();
      });
      const links = copy.querySelectorAll('link[rel="stylesheet"]');
      links.forEach(function (link) {
        const local = new URL(link.getAttribute('href'), document.baseURI);
        if (local.origin === config.origin) link.setAttribute('href', local.href);
        else link.remove();
      });
      if (head) {
        const base = doc.createElement('base');
        base.href = document.baseURI;
        head.prepend(base);
      }
      const html = '<!doctype html>' + copy.outerHTML;
      if (html.length > config.maxHtml) {
        window.alert('Документ слишком большой для печати. Уменьшите период или выгрузите файл.');
        if (close) close();
        return;
      }
      pendingResult(id, function (ok) {
        try {
          if (ok) win.dispatchEvent(new win.Event('afterprint'));
        } finally {
          if (close) close();
        }
      });
      const landscape = printLandscape(doc);
      send('print', { id: id, html: html, landscape: landscape });
    } catch {
      const finish = pending.get(id);
      if (finish) finish(false);
      else if (close) close();
      window.alert('Не удалось подготовить документ к печати.');
    }
  }

  window.print = function () {
    window.dispatchEvent(new Event('beforeprint'));
    printDocument(window);
  };

  window.open = function (url, target, features) {
    const blank = url === '' || url === 'about:blank';
    const printWindow = target === '_blank' && /\bwidth=\d+\b/i.test(features || '') && /\bheight=\d+\b/i.test(features || '');
    if (!blank || !printWindow) return originals.open.apply(window, arguments);
    if (!document.body || popups >= config.maxPopups) return null;

    // Legacy print callers need the same DOM document/window interface as a popup.
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.setAttribute('sandbox', 'allow-same-origin');
    frame.tabIndex = -1;
    frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:1000px;height:730px;border:0';
    document.body.appendChild(frame);
    const win = frame.contentWindow;
    if (!win) {
      frame.remove();
      return null;
    }
    popups += 1;
    const cleanupTimer = window.setTimeout(close, 2 * 60 * 1000);
    let requested = false;
    function close() {
      if (!frame.isConnected) return;
      clearTimeout(cleanupTimer);
      frame.remove();
      popups -= 1;
    }
    win.close = close;
    win.focus = function () {};
    win.print = function () {
      if (requested || !frame.isConnected) return;
      requested = true;
      clearTimeout(cleanupTimer);
      printDocument(win, close);
    };
    return win;
  };

  function toBase64(blob) {
    return new Promise(function (resolve, reject) {
      const reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result).split(',', 2)[1]); };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  function beginDownload(anchor) {
    if (!anchor.hasAttribute('download') || !/^(blob:|data:)/.test(anchor.href)) return false;
    if (downloading) {
      window.alert('Дождитесь открытия текущей выгрузки.');
      return true;
    }
    downloading = true;
    const id = nextId();
    const name = anchor.download;
    // Fetch synchronously from the click handler before the PWA revokes the Blob URL.
    fetch(anchor.href).then(async function (response) {
      if (!response.ok) throw new Error('Не удалось открыть файл выгрузки.');
      const blob = await response.blob();
      if (!blob.size || blob.size > config.maxFile) {
        throw new Error('Пустой файл или превышен размер выгрузки 12 МБ. Уменьшите период отчёта.');
      }
      const base64 = await toBase64(blob);
      pendingResult(id, function () { downloading = false; });
      send('download:start', { id: id, name: name, bytes: blob.size });
      for (let offset = 0; offset < base64.length; offset += config.chunk) {
        send('download:chunk', { id: id, chunk: base64.slice(offset, offset + config.chunk) });
      }
    }).catch(function (error) {
      const finish = pending.get(id);
      if (finish) finish(false);
      else downloading = false;
      window.alert(error instanceof Error && /^Пустой файл/.test(error.message)
        ? error.message : 'Не удалось открыть файл выгрузки.');
    });
    return true;
  }

  HTMLAnchorElement.prototype.click = function () {
    if (!beginDownload(this)) return originals.click.call(this);
  };
  document.addEventListener('click', function (event) {
    const anchor = event.target instanceof Element ? event.target.closest('a[download]') : null;
    if (anchor && !event.defaultPrevented && beginDownload(anchor)) event.preventDefault();
  }, true);
`;

function safeFilename(value: unknown) {
  if (typeof value !== 'string' || value.length > 180) return undefined;
  const trimmed = value.trim().normalize('NFC');
  const extension = /\.([a-z\d]+)$/i.exec(trimmed)?.[1]?.toLowerCase();
  if (!extension || !Object.hasOwn(FILE_TYPES, extension)) return undefined;
  const name = trimmed.replace(/[\\/:*?"<>|\p{Cc}\p{Cf}]/gu, '_').replace(/^\.+/, '').slice(0, -extension.length - 1);
  return { name: (name || 'Выгрузка') + '.' + extension, mimeType: FILE_TYPES[extension] };
}

async function shareDownload(download: Download) {
  if (!FileSystem.cacheDirectory || !(await Sharing.isAvailableAsync())) {
    throw new Error('Экспорт файлов недоступен на этом устройстве.');
  }
  const root = FileSystem.cacheDirectory + 'edu-web-exports/';
  await FileSystem.makeDirectoryAsync(root, { intermediates: true });
  const deadline = Date.now() - 24 * 60 * 60 * 1000;
  const old = (await FileSystem.readDirectoryAsync(root)).filter((entry) => /^\d+-[a-z\d]+-[a-z\d]+$/i.test(entry) && Number(entry.split('-')[0]) < deadline);
  await Promise.allSettled(old.map((entry) => FileSystem.deleteAsync(root + entry, { idempotent: true })));

  const directory = root + Date.now() + '-' + download.id + '/';
  await FileSystem.makeDirectoryAsync(directory);
  const uri = directory + encodeURIComponent(download.name);
  await FileSystem.writeAsStringAsync(uri, download.chunks.join(''), { encoding: FileSystem.EncodingType.Base64 });
  // Some targets read the granted URI after the share sheet closes.
  await Sharing.shareAsync(uri, { mimeType: download.mimeType, dialogTitle: 'Сохранить или отправить файл' });
}

function lockPrintedDocument(html: string) {
  const csp = '<meta http-equiv="Content-Security-Policy" content="script-src \'none\'; object-src \'none\'; frame-src \'none\'; form-action \'none\'">';
  return html.replace(/<head(?:\s[^>]*)?>/i, (head) => head + csp);
}

/** Create once per trusted WebView origin and route messages before other handlers. */
export function createBrowserCompatibility(options: {
  origin: string;
  injectJavaScript: (script: string) => void;
}) {
  const origin = new URL(options.origin).origin;
  const token = randomUUID();
  const config = {
    channel: CHANNEL, resultEvent: RESULT_EVENT, token, origin,
    maxFile: MAX_FILE_BYTES, maxHtml: MAX_HTML_CHARS, chunk: CHUNK_SIZE, maxPopups: MAX_POPUPS,
  };
  const injectedJavaScript = '(function(config) {' + browserScript + '})(' + JSON.stringify(config) + '); true;';
  let active = false;
  let download: Download | undefined;

  function finish(id: string, ok: boolean) {
    options.injectJavaScript('window.dispatchEvent(new CustomEvent(' + JSON.stringify(RESULT_EVENT) +
      ', { detail: ' + JSON.stringify({ token, id, ok }) + ' })); true;');
  }

  function fail(id: string, message: string) {
    finish(id, false);
    Alert.alert('EDU POS', message);
  }

  function clearDownload() {
    if (!download) return;
    clearTimeout(download.timer);
    download = undefined;
  }

  async function run(id: string, task: () => Promise<unknown>, errorMessage: string) {
    if (active) {
      fail(id, 'Дождитесь завершения печати или выгрузки.');
      return;
    }
    active = true;
    try {
      await task();
      finish(id, true);
    } catch (error) {
      if (error instanceof Error && /cancel|did not complete/i.test(error.message)) finish(id, false);
      else fail(id, errorMessage);
    } finally {
      active = false;
    }
  }

  function handleMessage(raw: string, pageUrl: string): boolean {
    if (!raw.includes(CHANNEL)) return false;
    if (raw.length > MAX_HTML_CHARS * 3 + 1024) return true;
    let message;
    try {
      if (new URL(pageUrl).origin !== origin) return true;
      message = JSON.parse(raw);
    } catch {
      return true;
    }
    if (message?.channel !== CHANNEL) return false;
    if (message.token !== token || typeof message.id !== 'string' || !/^[a-z\d]{1,20}-[a-z\d]{1,12}$/.test(message.id)) return true;

    const { id } = message;
    if (message.type === 'print') {
      if (typeof message.html !== 'string' || !message.html.startsWith('<!doctype html><html') ||
          !/<head(?:\s[^>]*)?>/i.test(message.html) || message.html.length > MAX_HTML_CHARS) {
        fail(id, 'Не удалось подготовить документ к печати.');
      } else {
        const html = lockPrintedDocument(message.html);
        void run(id, () => waitForNativePrintReturn(() => Print.printAsync({
          html, orientation: message.landscape === true ? Print.Orientation.landscape : Print.Orientation.portrait,
        })), 'Не удалось открыть системную печать. Повторите печать.');
      }
    } else if (message.type === 'download:start') {
      const file = safeFilename(message.name);
      if (!file || !Number.isInteger(message.bytes) || message.bytes <= 0 || message.bytes > MAX_FILE_BYTES) {
        fail(id, 'Не удалось сохранить файл этого формата или размера.');
      } else if (active || download) {
        fail(id, 'Дождитесь завершения текущей выгрузки.');
      } else {
        download = {
          id, ...file, length: 4 * Math.ceil(message.bytes / 3), chunks: [], received: 0,
          timer: setTimeout(() => {
            clearDownload();
            fail(id, 'Не удалось получить файл полностью. Повторите выгрузку.');
          }, DOWNLOAD_TIMEOUT_MS),
        };
      }
    } else if (message.type === 'download:chunk' && download && download.id === id) {
      const part = message.chunk;
      const expected = Math.min(CHUNK_SIZE, download.length - download.received);
      if (typeof part !== 'string' || part.length !== expected || !/^[A-Za-z0-9+/]+={0,2}$/.test(part) ||
          (download.received + part.length < download.length && part.endsWith('='))) {
        clearDownload();
        fail(id, 'Выгрузка повреждена. Повторите загрузку.');
      } else {
        download.chunks.push(part);
        download.received += part.length;
        if (download.received === download.length) {
          const completed = download;
          clearDownload();
          void run(id, () => shareDownload(completed), 'Не удалось сохранить файл выгрузки.');
        }
      }
    }
    return true;
  }

  return { injectedJavaScript, handleMessage };
}
