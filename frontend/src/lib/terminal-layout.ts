import { useSyncExternalStore } from 'react';

const WIDE_TERMINAL = '(min-width: 768px)';

const TOUCH_PHONE = '(pointer: coarse) and (max-height: 599px)';

const watch = (query: string) => (onChange: () => void) => {
  const media = window.matchMedia(query);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
};
const watchWide = watch(WIDE_TERMINAL);
const watchTouchPhone = watch(TOUCH_PHONE);

export const isWideTerminal = () => window.matchMedia(WIDE_TERMINAL).matches;

/** A tablet or a desktop: the terminal shows the tile layout of a cash desk instead of the phone one. */
export function useWideTerminal() {
  return useSyncExternalStore(watchWide, isWideTerminal);
}

/** A phone lying on its side is wide enough for the tiles, but too low for the full-screen keypad. */
export function useTouchPhone() {
  return useSyncExternalStore(watchTouchPhone, () => window.matchMedia(TOUCH_PHONE).matches, () => false);
}
