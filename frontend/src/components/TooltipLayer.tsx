import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

type Tip = { text: string; x: number; top: number; bottom: number; dark: boolean };
const GAP = 8;
const EDGE = 8;

function tooltipTarget(node: EventTarget | null) {
  const element = node instanceof Element ? node.closest<HTMLElement>('[data-tooltip]') : null;
  return element?.dataset.tooltip ? element : null;
}

/** One app-wide hover hint for any element with `data-tooltip` (icon-only toolbar buttons). */
export function TooltipLayer() {
  const [tip, setTip] = useState<Tip | null>(null);
  const [place, setPlace] = useState<{ left: number; top: number; arrow: number; above: boolean } | null>(null);
  const bubble = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let target: HTMLElement | null = null;
    let timer = 0;
    const hide = () => {
      window.clearTimeout(timer);
      target = null;
      setTip(null);
    };
    const show = (element: HTMLElement) => {
      // An open menu sits where the hint would go.
      if (!element.isConnected || element.getAttribute('aria-expanded') === 'true' || element.matches('details[open] > summary')) return;
      const rect = element.getBoundingClientRect();
      setTip({ text: element.dataset.tooltip!, x: rect.left + rect.width / 2, top: rect.top, bottom: rect.bottom,
        dark: element.dataset.tooltipTone === 'dark' });
    };
    const over = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      const element = tooltipTarget(event.target);
      if (element === target) return;
      hide();
      if (!element) return;
      target = element;
      timer = window.setTimeout(() => show(element), 300);
    };
    const focus = (event: FocusEvent) => {
      const element = tooltipTarget(event.target);
      if (!element || !element.matches(':focus-visible')) return;
      hide();
      target = element;
      show(element);
    };
    // A mark with `data-tooltip-tap` explains itself on a tap or a click too (a tablet has no hover), instead of passing
    // the click on to the tile around it.
    const tap = (event: MouseEvent) => {
      const element = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-tooltip-tap]') : null;
      if (!element?.dataset.tooltip) return;
      event.preventDefault();
      event.stopPropagation();
      hide();
      target = element;
      show(element);
      timer = window.setTimeout(hide, 3500);
    };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') hide(); };
    document.addEventListener('pointerover', over);
    document.addEventListener('pointerdown', hide, true);
    document.addEventListener('focusin', focus);
    document.addEventListener('focusout', hide);
    document.addEventListener('keydown', key);
    document.addEventListener('click', tap, true);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('pointerover', over);
      document.removeEventListener('pointerdown', hide, true);
      document.removeEventListener('focusin', focus);
      document.removeEventListener('focusout', hide);
      document.removeEventListener('keydown', key);
      document.removeEventListener('click', tap, true);
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('resize', hide);
    };
  }, []);

  useLayoutEffect(() => {
    if (!tip || !bubble.current) { setPlace(null); return; }
    const { width, height } = bubble.current.getBoundingClientRect();
    const left = Math.min(Math.max(EDGE, tip.x - width / 2), window.innerWidth - width - EDGE);
    // Dark row-action hints sit above the icon, like the table references; the rest go below.
    const fitsAbove = tip.top - GAP - height > EDGE;
    const above = tip.dark ? fitsAbove || tip.bottom + GAP + height > window.innerHeight - EDGE
      : tip.bottom + GAP + height > window.innerHeight - EDGE && fitsAbove;
    setPlace({ left, top: above ? tip.top - GAP - height : tip.bottom + GAP, arrow: tip.x - left, above });
  }, [tip]);

  if (!tip) return null;
  return createPortal(
    <div ref={bubble} role="tooltip" className={`edu-tooltip${tip.dark ? ' edu-tooltip--dark' : ''}${place?.above ? ' is-above' : ''}`}
      style={{ left: place?.left ?? -9999, top: place?.top ?? 0, visibility: place ? 'visible' : 'hidden',
        ['--edu-tooltip-arrow' as string]: `${place?.arrow ?? 0}px` }}>
      {tip.text}
    </div>,
    document.body,
  );
}
