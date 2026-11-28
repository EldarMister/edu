const localHosts = new Set(['127.0.0.1', 'localhost', '10.0.2.2']);
const externalProtocols = new Set(['https:', 'http:', 'mailto:', 'tel:', 'sms:']);
const appRoute = /^\/(?:login|public|menu|queue|q|platform|waiter|kitchen|bar|admin|owner|warehouse)(?:\/|$)/;

function parseUrl(value: string) {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

export function pwaOrigin(value: string) {
  const url = parseUrl(value);
  if (!url || url.username || url.password || url.search || url.hash || url.pathname !== '/') return null;
  // Android release builds disallow cleartext. Local QA can use the emulator or adb reverse.
  if (url.protocol === 'https:' || (url.protocol === 'http:' && localHosts.has(url.hostname))) return url.origin;
  return null;
}

export function isPwaUrl(value: string, origin: string) {
  const url = parseUrl(value);
  return !!url && (url.protocol === 'https:' || url.protocol === 'http:') &&
    url.origin === origin && !url.username && !url.password;
}

export function externalUrl(value: string) {
  const url = parseUrl(value);
  if (!url || url.username || url.password || !externalProtocols.has(url.protocol)) return null;
  return url.href;
}

export function incomingPwaUrl(value: string | null, origin: string) {
  if (!value) return null;
  const url = parseUrl(value);
  if (!url || url.username || url.password) return null;
  if (isPwaUrl(value, origin)) return url.href;
  if (url.protocol !== 'edupos:' || url.port) return null;

  const path = (url.hostname ? `/${url.hostname}` : '') + url.pathname;
  if (!appRoute.test(path)) return null;
  return new URL(path + url.search + url.hash, origin).href;
}
