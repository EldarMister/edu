import { useEffect, useRef, type RefObject } from 'react';
import { useBackLayer } from '@/lib/back-layers';

/** Escape on a keyboard and the system «Back» on a phone or tablet close the top window. */
export function useDialogEscape(panel: RefObject<HTMLElement>, active: boolean, onClose: () => void) {
  const close = useRef(onClose);
  close.current = onClose;
  useBackLayer(active, onClose);

  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented
        && panel.current === Array.from(document.querySelectorAll('[data-modal-panel]')).at(-1)) {
        event.preventDefault();
        close.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, panel]);
}
