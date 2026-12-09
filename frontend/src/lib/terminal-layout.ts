import { useSyncExternalStore } from 'react';

const WIDE_TERMINAL = '(min-width: 768px)';

function subscribe(onChange: () => void) {
  const media = window.matchMedia(WIDE_TERMINAL);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

export const isWideTerminal = () => window.matchMedia(WIDE_TERMINAL).matches;

/** A tablet or a desktop: the terminal shows the tile layout of a cash desk instead of the phone one. */
export function useWideTerminal() {
  return useSyncExternalStore(subscribe, isWideTerminal);
}
