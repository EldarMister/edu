import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

const GAP = 8;
const EDGE = 8;

/**
 * Кнопка «?» с пояснением: наведение мышью или нажатие открывает панель с текстом.
 * Для длинных подсказок в формах — вместо абзацев под полями.
 */
export function InfoHint({ children, label = 'Подробнее' }: { children: ReactNode; label?: string }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  // Открыта нажатием: не закрывается, когда мышь уходит с кнопки.
  const [pinned, setPinned] = useState(false);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    if (!open || !button.current || !panel.current) { setPlace(null); return; }
    const anchor = button.current.getBoundingClientRect();
    const { width, height } = panel.current.getBoundingClientRect();
    const left = Math.min(Math.max(EDGE, anchor.left + anchor.width / 2 - width / 2), window.innerWidth - width - EDGE);
    const below = anchor.bottom + GAP + height <= window.innerHeight - EDGE || anchor.top - GAP - height < EDGE;
    setPlace({ left, top: below ? anchor.bottom + GAP : anchor.top - GAP - height });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = () => { setOpen(false); setPinned(false); };
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!button.current?.contains(target) && !panel.current?.contains(target)) close();
    };
    // Escape закрывает только подсказку: окно, в котором она стоит, остаётся с введёнными данными.
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); close(); } };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', key);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', key);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  return <>
    <button ref={button} type="button" aria-label={label} aria-expanded={open} aria-describedby={open ? id : undefined}
      className="inline-flex size-[18px] shrink-0 items-center justify-center rounded-full border border-primary text-[11px] font-semibold leading-none text-primary transition-colors hover:bg-primary/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
      onPointerEnter={(event) => { if (event.pointerType === 'mouse') setOpen(true); }}
      onPointerLeave={(event) => { if (event.pointerType === 'mouse' && !pinned) setOpen(false); }}
      onClick={() => {
        if (pinned) { setOpen(false); setPinned(false); return; }
        setOpen(true);
        setPinned(true);
      }}>?</button>
    {open && createPortal(
      <div ref={panel} id={id} role="tooltip"
        className="fixed z-[90] w-max max-w-[min(300px,calc(100vw-16px))] rounded-xl border border-border bg-white px-3.5 py-3 text-sm leading-5 text-text-primary shadow-card"
        style={{ left: place?.left ?? -9999, top: place?.top ?? 0, visibility: place ? 'visible' : 'hidden' }}>
        {children}
      </div>,
      document.body,
    )}
  </>;
}
