/** Below this height it is the browser's own bar that has moved, not a keyboard. */
const KEYBOARD_MIN = 120;

/**
 * The on-screen keyboard covers the bottom of the page on an iPhone and in Chrome on Android without changing its
 * size. While it is open, `data-keyboard` stands on <html> with the height it covers (`--keyboard-inset`) and how far
 * the page has been pushed up (`--keyboard-top`): windows stay between them, with their main button in sight.
 */
export function watchKeyboard() {
  const viewport = window.visualViewport;
  if (!viewport) return;
  const root = document.documentElement;
  const update = () => {
    const typing = document.activeElement instanceof HTMLElement
      && (document.activeElement.isContentEditable || document.activeElement.matches('input, textarea, select'));
    const zoomed = Math.abs(viewport.scale - 1) > 0.01;
    const covered = Math.round(window.innerHeight - viewport.height - viewport.offsetTop);
    const open = typing && !zoomed && window.innerHeight - viewport.height > KEYBOARD_MIN;
    const opened = open && !root.hasAttribute('data-keyboard');
    root.toggleAttribute('data-keyboard', open);
    if (open) {
      root.style.setProperty('--keyboard-inset', `${Math.max(0, covered)}px`);
      root.style.setProperty('--keyboard-top', `${Math.max(0, Math.round(viewport.offsetTop))}px`);
      // The window has just become shorter: the field being typed in may have ended up under its button.
      if (opened) window.requestAnimationFrame(() => document.activeElement?.closest('.modal-backdrop, .sheet-layer')
        && document.activeElement.scrollIntoView({ block: 'nearest' }));
    } else {
      root.style.removeProperty('--keyboard-inset');
      root.style.removeProperty('--keyboard-top');
    }
  };
  viewport.addEventListener('resize', update);
  viewport.addEventListener('scroll', update);
  document.addEventListener('focusout', () => window.setTimeout(update, 50));
}
