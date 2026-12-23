import type { Push } from './push.types';

/** The browser is only for looking at the app while it is being made. */
export const push: Push = {
  ready: false,
  local: false,
  platform: 'android',
  permission: () => Promise.resolve('no'),
  ask: () => Promise.resolve(false),
  address: () => Promise.reject(new Error('Push: only on a phone')),
  leave: () => Promise.resolve(),
  show: () => Promise.resolve(),
  setName: () => Promise.resolve(),
  listen: () => () => {},
};
