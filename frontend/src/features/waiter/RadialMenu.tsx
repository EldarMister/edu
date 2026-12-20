import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useT } from '@/lib/i18n';

export type RadialAction = 'status' | 'pack' | 'move' | 'cancel';

type Props = {
  open: boolean;
  onClose: () => void;
  onAction: (action: RadialAction) => void;
  /** Действия, недоступные для выбранного блюда (кнопка видна, но приглушена). */
  disabled?: Partial<Record<RadialAction, boolean>>;
  /** Действия, которых в кафе нет совсем (упаковки не заведены): кнопок нет, остальные расходятся по дуге. */
  hidden?: Partial<Record<RadialAction, boolean>>;
  durationMs?: number;
  /** На сколько px меню заходит ниже своей области (на блок итогов), чтобы стоять ниже. */
  overhang?: number;
};

// Первые 35% — вылетает X, остальное — расходятся четыре кнопки. Закрытие идёт по той же кривой назад.
const FIRST_STAGE = 0.35;
const READY_AT = 0.85;
// Позиции кнопок относительно центра X, в dp при ширине 350.
const ACTIONS: { id: RadialAction; x: number; y: number }[] = [
  { id: 'status', x: -104, y: -40 },
  { id: 'pack', x: -38, y: -94 },
  { id: 'move', x: 38, y: -94 },
  { id: 'cancel', x: 104, y: -40 },
];
// Three buttons on the same arc, when one of the four is not offered.
const ARC_OF_THREE = [{ x: -100, y: -48 }, { x: 0, y: -106 }, { x: 100, y: -48 }];
const ACTION_SIZE = 65;
const CLOSE_SIZE = 58;
const CENTER_BOTTOM = 36;

const clamp = (v: number) => Math.max(0, Math.min(1, v));
const easeOutCubic = (v: number) => 1 - Math.pow(1 - clamp(v), 3);

const svg = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;
const ICONS: Record<RadialAction | 'close', ReactNode> = {
  status: <><rect x="3" y="3" width="18" height="18" rx="3" /><path d="m7 12 3.5 3.5L17 9" /></>,
  pack: <path d="M5 7h14l2 14H3L5 7Z M8 9V6a4 4 0 0 1 8 0v3" />,
  move: <path d="M4 8h13m-4-4 4 4-4 4M20 16H7m4-4-4 4 4 4" />,
  cancel: <path d="m5 5 14 14M19 5 5 19" />,
  close: <path d="m5 5 14 14M19 5 5 19" />,
};

/**
 * Радиальное меню блюда. Монтируется поверх списка позиций (родитель — relative),
 * вне прокрутки, и остаётся смонтированным, чтобы обратная анимация доигрывала до конца.
 */
export function RadialMenu({ open, onClose, onAction, disabled, hidden, durationMs = 500, overhang = 0 }: Props) {
  const t = useT();
  const rootRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const actionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const shown = ACTIONS.filter(({ id }) => !hidden?.[id]);
  const layout = shown.length === 3 ? shown.map((action, i) => ({ ...action, ...ARC_OF_THREE[i] })) : shown;
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const progress = useRef(0);
  const [width, setWidth] = useState(0);
  const [ready, setReady] = useState(false);
  const [mounted, setMounted] = useState(open);
  const unit = Math.min((width || 350) / 350, 1.15);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(root);
    setWidth(root.clientWidth);
    return () => observer.disconnect();
  }, []);

  // Кадр рисуется напрямую в style: React не перерисовывается 60 раз в секунду.
  const paint = useRef(() => {});
  paint.current = () => {
    const p = progress.current;
    const a = clamp(p / FIRST_STAGE);
    const b = clamp((p - FIRST_STAGE) / (1 - FIRST_STAGE));
    const slide = easeOutCubic(a);
    const spread = easeOutCubic(b);
    const close = closeRef.current;
    if (close) {
      // X стартует целиком за нижним краем области.
      const travel = CENTER_BOTTOM * unit + (CLOSE_SIZE * unit) / 2 + 8;
      close.style.transform = `translate(-50%, 50%) translateY(${(1 - slide) * travel}px) scale(${0.92 + 0.08 * slide})`;
      close.style.opacity = String(Math.min(1, a * 4));
    }
    layoutRef.current.forEach(({ x, y }, i) => {
      const el = actionRefs.current[i];
      if (!el) return;
      el.style.transform = `translate(-50%, 50%) translate(${x * unit * spread}px, ${y * unit * spread}px) scale(${0.48 + 0.52 * spread})`;
      el.style.opacity = String(Math.min(1, b * 3));
    });
  };

  useEffect(() => {
    if (open) setMounted(true);
  }, [open]);

  useLayoutEffect(() => {
    if (!mounted) return;
    const target = open ? 1 : 0;
    setReady(false);
    const instant = durationMs <= 0 || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (instant || progress.current === target) {
      progress.current = target;
      paint.current();
      setReady(open);
      if (!open) setMounted(false);
      return;
    }
    let frame = 0;
    let last = 0;
    const tick = (now: number) => {
      const dt = last ? now - last : 0;
      last = now;
      // Продолжаем с текущей точки: закрытие посреди открытия не прыгает.
      progress.current = clamp(progress.current + (open ? 1 : -1) * dt / durationMs);
      paint.current();
      // Кнопки почти на месте — нажатие уже принимается, чтобы не пропадали клики в конце раскрытия.
      if (open && progress.current >= READY_AT) setReady(true);
      if (progress.current !== target) frame = requestAnimationFrame(tick);
      else if (!open) setMounted(false);
    };
    paint.current();
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [open, mounted, durationMs]);

  useLayoutEffect(() => paint.current(), [unit, mounted]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const labels: Record<RadialAction, string> = {
    status: t('Поменять статус'),
    pack: t('Упаковать'),
    move: t('Перенести'),
    cancel: t('Отменить'),
  };
  const circle = 'absolute bottom-0 left-1/2 flex flex-col items-center justify-center rounded-full border border-white/[0.035] bg-[rgba(53,53,53,0.78)] text-[#EEEEEE] backdrop-blur-[2px] transition-colors [-webkit-tap-highlight-color:transparent] active:bg-[rgba(75,75,75,0.85)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary will-change-transform';

  return (
    <div ref={rootRef} className="pointer-events-none absolute inset-x-0 top-0 z-20 overflow-hidden" style={{ bottom: -overhang }} aria-hidden={!open}>
      {mounted && <div className="absolute inset-x-0" style={{ bottom: CENTER_BOTTOM * unit }}>
        {layout.map(({ id }, i) => {
          const off = !!disabled?.[id];
          return (
            <button key={id} type="button" ref={(el) => { actionRefs.current[i] = el; }}
              tabIndex={open && ready ? 0 : -1}
              aria-label={labels[id]}
              aria-disabled={off || undefined}
              className={`${circle} ${open && ready ? 'pointer-events-auto' : ''} ${off ? 'text-[#EEEEEE]/45' : ''}`}
              style={{ width: ACTION_SIZE * unit, height: ACTION_SIZE * unit, opacity: 0 }}
              onClick={() => { if (open && ready) onAction(id); }}>
              <svg {...svg} strokeWidth={1.65} style={{ width: 21 * unit, height: 21 * unit }}>{ICONS[id]}</svg>
              <span className="mt-[3px] max-w-[90%] whitespace-pre-line text-center font-medium"
                style={{ fontSize: 10.5 * unit, lineHeight: `${12 * unit}px` }}>
                {labels[id].replace(' ', '\n')}
              </span>
            </button>
          );
        })}
        <button type="button" ref={closeRef}
          tabIndex={open ? 0 : -1}
          aria-label={t('Закрыть меню')}
          className={`${circle} z-[1] ${open ? 'pointer-events-auto' : ''}`}
          style={{ width: CLOSE_SIZE * unit, height: CLOSE_SIZE * unit, opacity: 0 }}
          onClick={onClose}>
          <svg {...svg} strokeWidth={1.8} style={{ width: 28 * unit, height: 28 * unit }}>{ICONS.close}</svg>
        </button>
      </div>}
    </div>
  );
}
