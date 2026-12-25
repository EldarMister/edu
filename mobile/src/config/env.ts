/**
 * Конфигурация окружения мобильного клиента.
 * EXPO_PUBLIC_API_URL пробрасывается Expo на этапе сборки (см. .env).
 */
const DEFAULT_API_URL = 'https://edu-production-2395.up.railway.app';

export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? DEFAULT_API_URL).replace(/\/$/, '');

/** Базовый префикс REST API. */
export const API_BASE = `${API_URL}/api`;

// Публичный веб-адрес PWA — база ссылок приложения и QR-меню столов
// (origin/menu/:token). Переопределяется через EXPO_PUBLIC_WEB_URL.
const DEFAULT_WEB_URL = 'https://edu-pos.com';
export const PRIVACY_POLICY_URL = `${DEFAULT_WEB_URL}/privacy.html`;
export const WEB_URL = (process.env.EXPO_PUBLIC_WEB_URL ?? DEFAULT_WEB_URL).replace(/\/$/, '');

// Прежний адрес PWA: на него ведут уже напечатанные QR-коды столов. Приложение их
// по-прежнему открывает, но новых ссылок с ним не делает. Тот же адрес — в app.config.js.
const PREVIOUS_WEB_URL = 'https://edu-pos.up.railway.app';
export const LINK_PREFIXES = ['edupos://', WEB_URL, ...(WEB_URL === DEFAULT_WEB_URL ? [PREVIOUS_WEB_URL] : [])];
