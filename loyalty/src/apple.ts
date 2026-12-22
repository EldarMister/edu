import type { Apple } from './apple.types';

/** Android and the browser: there it would take a separate web sign-in, see README, «Вход через Apple». */
export const apple: Apple = { ready: false, ask: () => Promise.reject(new Error('Apple: only on an iPhone')) };
