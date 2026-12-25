import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useT } from '@/lib/i18n';

const GRID_GAP = 2;

/** Splits `count` cells into pages; a page that is not the only one gives its last cells to the arrows. */
export function gridPages(count: number, capacity: number, pairedArrows: boolean): [number, number][] {
  if (count <= capacity) return [[0, count]];
  const pages: [number, number][] = [];
  for (let start = 0; start < count;) {
    const up = pairedArrows || pages.length > 0 ? 1 : 0;
    const last = !pairedArrows && count - start <= capacity - up;
    const size = Math.max(1, capacity - up - (last ? 0 : 1));
    pages.push([start, Math.min(count, start + size)]);
    start += size;
  }
  return pages;
}

/**
 * A grid of tiles that never scrolls: it shows as many rows as fit and pages the rest with arrow tiles,
 * as the terminal does for orders, categories and dishes.
 */
export function PagedGrid({ cells, columns, minRow = 92, pairedArrows = false, free = false, fit = false, resetKey, label }: {
  cells: ReactNode[];
  columns: number;
  minRow?: number;
  /** Always keep both arrows in the last two cells (the orders board); otherwise only the ones that lead somewhere. */
  pairedArrows?: boolean;
  /** Separate rounded tiles with wide gaps instead of one joined block. */
  free?: boolean;
  /** When everything fits one page, use fewer columns and rows so the tiles grow to fill the screen (the tables). */
  fit?: boolean;
  /** Returns to the first page when this changes. */
  resetKey?: unknown;
  label?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  const [width, setWidth] = useState(0);
  const [page, setPage] = useState(0);
  const shownKey = useRef(resetKey);
  if (shownKey.current !== resetKey) {
    shownKey.current = resetKey;
    if (page !== 0) setPage(0);
  }

  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    setHeight(element.clientHeight);
    setWidth(element.clientWidth);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      setHeight(Math.floor(entry.contentRect.height));
      setWidth(Math.floor(entry.contentRect.width));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const gap = free ? 10 : GRID_GAP;
  let rows = Math.max(1, Math.floor((height + gap) / (minRow + gap)));
  let scale = 1;
  if (fit && cells.length > 0 && cells.length <= rows * columns && width > 0) {
    // The largest tile that still looks like a tile: a wide strip or a tall column counts by its short side.
    let best = 0;
    const maxRows = rows;
    const maxColumns = columns;
    // Never fewer than three columns and two rows: a hall with one table must not turn it into the whole screen.
    for (let c = Math.min(3, maxColumns); c <= maxColumns; c++) {
      const r = Math.max(Math.min(2, maxRows), Math.ceil(cells.length / c));
      if (r > maxRows) continue;
      const size = Math.min((width - gap * (c - 1)) / c / 1.5, (height - gap * (r - 1)) / r);
      if (size > best) { best = size; columns = c; rows = r; }
    }
    scale = Math.min(2.4, Math.max(1, best / minRow));
  }
  const pages = gridPages(cells.length, rows * columns, pairedArrows);
  const current = Math.min(page, pages.length - 1);
  const [start, end] = pages[current];
  const paged = pages.length > 1;
  const up = paged && (pairedArrows || current > 0);
  const down = paged && (pairedArrows || current < pages.length - 1);

  return (
    <div ref={box} role="group" aria-label={label} className={`pos-grid${free ? ' pos-grid--free' : ''}`} data-fit={scale > 1 ? '' : undefined}
      style={{ '--pos-fit': scale, gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` } as CSSProperties}>
      {height > 0 && cells.slice(start, end)}
      {up && <button type="button" className="pos-tile pos-tile--dark" aria-label="Предыдущая страница"
        disabled={current === 0} style={{ gridRow: rows, gridColumn: down ? columns - 1 : columns }}
        onClick={() => setPage(current - 1)}><Chevron direction="up" /></button>}
      {down && <button type="button" className="pos-tile" aria-label="Следующая страница"
        disabled={current === pages.length - 1} style={{ gridRow: rows, gridColumn: columns }}
        onClick={() => setPage(current + 1)}><Chevron direction="down" /></button>}
    </div>
  );
}

/** A screen of the old terminal (the profile, the order register) inside the tile layout. */
export function PosPage({ title, onBack, actions, children }: {
  title: string;
  onBack: () => void;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="pos">
      <div className="pos-row">
        <button type="button" className="pos-tile pos-tile--fixed" onClick={onBack}>Назад</button>
        <div className="pos-info"><span className="pos-info-title">{title}</span></div>
        {actions}
      </div>
      <div className="pos-panel pos-panel--scroll">{children}</div>
    </div>
  );
}

/** How many things wait for an answer behind a tile; nothing is drawn for none. */
/** A few tiles in one block, the chosen one blue. */
export function Choice<T extends string | number>({ label, value, options, onChange }: {
  label: string; value: T; options: readonly { value: T; label: string }[]; onChange: (value: T) => void;
}) {
  const t = useT();
  return <div className="pos-joined" role="group" aria-label={t(label)}>
    {options.map((option) => <button key={option.value} type="button" aria-pressed={option.value === value}
      className={`pos-tile pos-tile--grow${option.value === value ? ' pos-tile--accent' : ''}`} onClick={() => onChange(option.value)}>{t(option.label)}</button>)}
  </div>;
}

export function PosBadge({ count, label }: { count?: number; label?: string }) {
  if (!count) return null;
  return <span className="pos-badge" title={label} aria-label={label && `${label}: ${count}`} role={label && 'img'}>{count}</span>;
}

const CHEVRONS = { up: 'm5 15 7-7 7 7', down: 'm5 9 7 7 7-7', left: 'm15 5-7 7 7 7', right: 'm9 5 7 7-7 7' };

export function Chevron({ direction, size = 26 }: { direction: keyof typeof CHEVRONS; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={CHEVRONS[direction]} />
    </svg>
  );
}

function Glyph({ children, size = 22, fill = false }: { children: ReactNode; size?: number; fill?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={fill ? 'currentColor' : 'none'} stroke={fill ? 'none' : 'currentColor'}
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

export const IconSearch = () => <Glyph size={24}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></Glyph>;
export const IconBell = () => <Glyph size={20} fill><path d="M12 2a6 6 0 0 0-6 6v4.6L4.2 16a1 1 0 0 0 .9 1.5h13.8a1 1 0 0 0 .9-1.5L18 12.6V8a6 6 0 0 0-6-6Zm-2.5 17a2.5 2.5 0 0 0 5 0Z" /></Glyph>;
export const IconBars = () => <Glyph size={24}><path d="M4 6h16M4 12h16M4 18h16" /></Glyph>;
export const IconLock = () => <Glyph size={22} fill><path d="M7 10V7a5 5 0 0 1 10 0v3h1a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2Zm2.5 0h5V7a2.5 2.5 0 0 0-5 0Z" /></Glyph>;
export const IconPlus = ({ size = 24 }: { size?: number }) => <Glyph size={size}><path d="M12 5v14M5 12h14" /></Glyph>;
export const IconClose = () => <Glyph size={26}><path d="M6 6l12 12M18 6 6 18" /></Glyph>;
export const IconBackspace = ({ size = 30 }: { size?: number }) => <Glyph size={size}><path d="M21 12H5m0 0 5-5m-5 5 5 5" /></Glyph>;
export const IconShift = () => <Glyph size={20}><path d="M12 4 4 12h4v7h8v-7h4Z" /></Glyph>;
export const IconReceipt = () => <Glyph size={16} fill><path d="M6 2h9l4 4v15a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1Zm8 1.5V7h3.5Z" /></Glyph>;
export const IconTrash = () => <svg width={19} height={19} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4.5 6.5h15M9.5 6.5V4.8c0-.4.3-.8.8-.8h3.4c.5 0 .8.4.8.8v1.7M6.5 6.5l.9 12.6c.1.8.7 1.4 1.5 1.4h6.2c.8 0 1.4-.6 1.5-1.4l.9-12.6" /></svg>;
export const IconGuestAdd = () => <Glyph size={22}><circle cx="9" cy="8" r="4" /><path d="M2 21a7 7 0 0 1 14 0M19 8v6m-3-3h6" /></Glyph>;
export const IconPencil = () => <Glyph size={15} fill><path d="m4 16.5 9.8-9.8 3.5 3.5L7.5 20H4Zm11.2-11.2 1.6-1.6a1.5 1.5 0 0 1 2.1 0l1.4 1.4a1.5 1.5 0 0 1 0 2.1l-1.6 1.6Z" /></Glyph>;
