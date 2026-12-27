import { useEffect, useRef } from 'react';

/**
 * The system «Back» (the button, the gesture, the browser arrow) closes the top sheet, dialog or screen instead of
 * leaving the page under it. While something is open, one marked copy of the current history entry lies on top of it:
 * «Back» takes the copy away and the page stays. The copy is not removed when a window is closed by hand, as the
 * window may be closing because the app moves on to another page; it is skipped by the next «Back» instead.
 */
const MARK = 'eduLayer';
const layers: { close: () => void }[] = [];
let onMark = false;

const marked = () => Boolean((window.history.state as Record<string, unknown> | null)?.[MARK]);

function hold() {
  if (layers.length && !marked()) window.history.pushState({ ...window.history.state, [MARK]: true }, '');
  onMark = marked();
}

/** Call once before the router is created: this listener has to hear «Back» before the router moves the page. */
export function installBackLayers() {
  onMark = marked();
  window.addEventListener('popstate', () => {
    const left = onMark;
    onMark = marked();
    if (!left || onMark) return;
    const top = layers.at(-1);
    if (!top) {
      window.history.back();
      return;
    }
    top.close();
    // What is still open (a window under this one, «close without saving?») needs the copy again.
    window.setTimeout(hold);
  });
}

/** The router has moved to another entry. */
export function backLayersMoved() {
  onMark = marked();
  window.setTimeout(hold);
}

export function useBackLayer(active: boolean, onClose: () => void) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!active || !window.matchMedia('(pointer: coarse)').matches) return;
    const layer = { close: () => close.current() };
    layers.push(layer);
    hold();
    return () => { layers.splice(layers.indexOf(layer), 1); };
  }, [active]);
}
