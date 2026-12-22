import type { Google } from './google.types';

/** The browser is only for looking at the app while it is being made: the library works on phones alone. */
export const google: Google = {
  ready: false,
  ask: () => Promise.reject(new Error('Google: only on a phone')),
  name: () => null,
  leave: () => Promise.resolve(),
  revoke: () => Promise.resolve(),
};
