import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react';

/** Series colours of the charts: one fixed order, own steps for the light and the dark theme (theme.css). */
export const VIZ = ['var(--viz-1)', 'var(--viz-2)', 'var(--viz-3)', 'var(--viz-4)', 'var(--viz-5)', 'var(--viz-6)', 'var(--viz-7)', 'var(--viz-8)'] as const;
export const VIZ_OTHER = 'var(--viz-other)';

const tooltipClass = 'revenue-tooltip pointer-events-none absolute z-10 rounded-xl border border-border bg-white px-3.5 py-2.5 shadow-soft';
const axisText = 'fill-text-light text-[11px] font-medium';

function useWidth(initial = 600) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(initial);
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const next = entries[0]?.contentRect.width;
      if (next) setWidth(Math.round(next));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, Math.max(260, width)] as const;
}

/**
 * On a phone a finger covers what it holds, so a tap pins the tooltip: it stays after the finger is lifted,
 * a tap on the same mark or anywhere outside the chart takes it away. A mouse still shows it on hover.
 */
const isMouse = (event: React.PointerEvent) => event.pointerType === 'mouse';

function useClearOutside(ref: RefObject<HTMLElement>, active: boolean, clear: () => void) {
  useEffect(() => {
    if (!active) return;
    const away = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) clear();
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [ref, active, clear]);
}

function niceCeil(value: number) {
  if (value <= 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const normal = value / magnitude;
  return (normal <= 1 ? 1 : normal <= 2 ? 2 : normal <= 2.5 ? 2.5 : normal <= 5 ? 5 : 10) * magnitude;
}

function shortNumber(value: number) {
  const size = Math.abs(value);
  const trim = (number: number) => Number(number.toFixed(1)).toString();
  if (size >= 1_000_000) return trim(value / 1_000_000) + 'M';
  if (size >= 1000) return trim(value / 1000) + 'k';
  return trim(value);
}

function smooth(points: (readonly [number, number])[]) {
  if (!points.length) return '';
  let path = `M ${points[0][0]} ${points[0][1]}`;
  for (let index = 0; index < points.length - 1; index++) {
    const [x0, y0] = points[index], [x1, y1] = points[index + 1];
    const middle = (x0 + x1) / 2;
    path += ` C ${middle} ${y0}, ${middle} ${y1}, ${x1} ${y1}`;
  }
  return path;
}

/** Every `step`-th label, so that the axis never crowds. */
function thinned(count: number, width: number, each = 64) {
  const step = Math.max(1, Math.ceil(count / Math.max(2, Math.floor(width / each))));
  return (index: number) => index % step === 0;
}

export function Legend({ items }: { items: { name: string; color: string }[] }) {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] font-medium text-text-secondary">
      {items.map(({ name, color }) => (
        <li key={name} className="flex items-center gap-1.5">
          <span aria-hidden className="h-2.5 w-2.5 rounded-[3px]" style={{ background: color }} />{name}
        </li>
      ))}
    </ul>
  );
}

/** A legend whose entries switch a series on and off; the last one shown cannot be switched off. */
export function LegendToggle({ items, onToggle }: { items: { key: string; name: string; color: string; on: boolean }[]; onToggle: (key: string) => void }) {
  const shown = items.filter(({ on }) => on).length;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {items.map(({ key, name, color, on }) => (
        <button key={key} type="button" aria-pressed={on} disabled={on && shown === 1} onClick={() => onToggle(key)}
          className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[12px] font-medium transition ${on
            ? 'border-border bg-background text-text-primary' : 'border-transparent text-text-muted line-through hover:text-text-secondary'}`}>
          <span aria-hidden className="h-2.5 w-2.5 rounded-[3px]" style={{ background: on ? color : 'rgb(var(--edu-border))' }} />{name}
        </button>
      ))}
    </div>
  );
}

type TrendSeries = { name: string; color: string; values: number[] };

/** Lines over time on one axis; the first series also gets a soft area. Hover shows every series of the day. */
export function TrendChart({ labels, series, format, empty }: {
  labels: string[]; series: TrendSeries[]; format: (value: number) => string; empty: string;
}) {
  const [wrap, W] = useWidth();
  const svg = useRef<SVGSVGElement>(null);
  const gradient = useId();
  const [hover, setHover] = useState<number | null>(null);
  const pressed = useRef<number | null>(null);
  useClearOutside(wrap, hover != null, () => setHover(null));
  const count = labels.length;
  if (!count || series.every(({ values }) => values.every((value) => !value))) {
    return <p className="py-20 text-center text-sm text-text-muted">{empty}</p>;
  }
  const H = W < 480 ? 240 : 290, left = 48, right = 16, top = 14, bottom = 32;
  const all = series.flatMap(({ values }) => values);
  const high = niceCeil(Math.max(1, ...all));
  const lowest = Math.min(0, ...all);
  const low = lowest < 0 ? -niceCeil(-lowest) : 0;
  const x = (index: number) => count === 1 ? (left + W - right) / 2 : left + index * (W - left - right) / (count - 1);
  const y = (value: number) => top + (high - value) / (high - low) * (H - top - bottom);
  const ticks = [0, 1, 2, 3, 4].map((step) => low + (high - low) * step / 4);
  const show = thinned(count, W - left - right);
  const lines = series.map(({ values }) => values.map((value, index) => [x(index), y(value)] as const));
  const first = lines[0];
  const active = hover == null ? null : Math.min(hover, count - 1);

  function nearest(event: React.PointerEvent<SVGSVGElement>) {
    const box = svg.current?.getBoundingClientRect();
    if (!box) return null;
    const at = (event.clientX - box.left) / box.width * W;
    let index = 0;
    for (let next = 1; next < count; next++) if (Math.abs(x(next) - at) < Math.abs(x(index) - at)) index = next;
    return index;
  }

  function move(event: React.PointerEvent<SVGSVGElement>) {
    const index = nearest(event);
    if (index == null) return;
    if (isMouse(event)) { setHover(index); return; }
    // A finger sliding along the chart moves the pin; a tremble on the same day does not undo the tap.
    if (event.buttons && index !== pressed.current) { pressed.current = null; setHover(index); }
  }

  function press(event: React.PointerEvent<SVGSVGElement>) {
    if (isMouse(event)) return;
    const index = nearest(event);
    pressed.current = index;
    setHover((current) => current === index ? null : index);
  }

  return (
    <div ref={wrap} className="relative w-full select-none">
      <svg ref={svg} viewBox={`0 0 ${W} ${H}`} width="100%" height={H} className="touch-pan-y overflow-visible" role="img"
        onPointerMove={move} onPointerDown={press} onPointerLeave={(event) => isMouse(event) && setHover(null)}>
        <defs>
          <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={series[0].color} stopOpacity="0.2" />
            <stop offset="100%" stopColor={series[0].color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={left} x2={W - right} y1={y(tick)} y2={y(tick)} stroke="var(--edu-raised)" strokeWidth="1" />
            <text x={left - 10} y={y(tick) + 4} textAnchor="end" className={axisText}>{shortNumber(tick)}</text>
          </g>
        ))}
        {low < 0 && <line x1={left} x2={W - right} y1={y(0)} y2={y(0)} stroke="rgb(var(--edu-border))" strokeWidth="1" />}
        {count > 1 && <path d={`${smooth(first)} L ${x(count - 1)} ${y(0)} L ${x(0)} ${y(0)} Z`} fill={`url(#${gradient})`} className="revenue-area" />}
        {lines.map((points, index) => count > 1
          ? <path key={series[index].name} d={smooth(points)} fill="none" stroke={series[index].color} strokeWidth="2"
              strokeLinejoin="round" strokeLinecap="round" />
          : <circle key={series[index].name} cx={points[0][0]} cy={points[0][1]} r="5" fill={series[index].color}
              stroke="rgb(var(--edu-card))" strokeWidth="2" />)}
        {labels.map((label, index) => show(index) && (
          <text key={index} x={x(index)} y={H - 8} textAnchor="middle" className={axisText}>{label}</text>
        ))}
        {active != null && (
          <g>
            <line x1={x(active)} x2={x(active)} y1={top} y2={H - bottom} stroke="rgb(var(--edu-border))" strokeWidth="1" strokeDasharray="3 5" />
            {lines.map((points, index) => (
              <circle key={index} cx={points[active][0]} cy={points[active][1]} r="4.5" fill={series[index].color}
                stroke="rgb(var(--edu-card))" strokeWidth="2" />
            ))}
          </g>
        )}
      </svg>
      {active != null && (
        <div className={tooltipClass} style={{ left: `clamp(92px, ${x(active) / W * 100}%, calc(100% - 92px))`, top: 4, transform: 'translateX(-50%)' }}>
          <p className="whitespace-nowrap text-[11px] font-medium leading-none text-text-muted">{labels[active]}</p>
          {series.map(({ name, color, values }) => (
            <p key={name} className="mt-1.5 flex items-center gap-2 whitespace-nowrap text-[13px] leading-none">
              <span aria-hidden className="h-2 w-2 rounded-[2px]" style={{ background: color }} />
              <span className="text-text-secondary">{name}</span>
              <span className="ml-auto pl-3 font-semibold text-text-primary">{format(values[active])}</span>
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

/** Vertical bars of one measure; hovering a column shows its value and a second line of context. */
export function ColumnChart({ data, color = VIZ[0], format, empty, values }: {
  data: { label: string; value: number; note?: string }[]; color?: string; format: (value: number) => string; empty: string;
  /** Print the value above every column; only for a handful of columns. */
  values?: boolean;
}) {
  const [wrap, W] = useWidth(420);
  const [hover, setHover] = useState<number | null>(null);
  useClearOutside(wrap, hover != null, () => setHover(null));
  if (!data.length || data.every(({ value }) => !value)) return <p className="py-16 text-center text-sm text-text-muted">{empty}</p>;
  const labelled = !!values && data.length <= 8;
  const H = 220, left = 44, right = 8, top = labelled ? 24 : 12, bottom = 28;
  // Counts get whole ticks: the middle of the axis must not be half a check.
  const nice = niceCeil(Math.max(1, ...data.map(({ value }) => value)));
  const high = data.every(({ value }) => Number.isInteger(value)) ? Math.ceil(nice) + Math.ceil(nice) % 2 : nice;
  const band = (W - left - right) / data.length;
  const bar = Math.max(3, Math.min(labelled ? 56 : 30, band - (labelled ? 12 : 2)));
  const y = (value: number) => top + (1 - Math.max(0, value) / high) * (H - top - bottom);
  const show = thinned(data.length, W - left - right, 44);
  const active = hover == null ? null : data[hover];
  return (
    <div ref={wrap} className="relative w-full select-none">
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} className="overflow-visible" role="img" onPointerLeave={(event) => isMouse(event) && setHover(null)}>
        {[0, 0.5, 1].map((step) => (
          <g key={step}>
            <line x1={left} x2={W - right} y1={y(high * step)} y2={y(high * step)} stroke="var(--edu-raised)" strokeWidth="1" />
            <text x={left - 8} y={y(high * step) + 4} textAnchor="end" className={axisText}>{shortNumber(high * step)}</text>
          </g>
        ))}
        {data.map(({ label, value }, index) => {
          const centre = left + band * (index + 0.5), height = H - bottom - y(value);
          const radius = Math.min(4, bar / 2, height);
          return (
            <g key={index} onPointerEnter={(event) => isMouse(event) && setHover(index)}
              onPointerDown={(event) => !isMouse(event) && setHover((current) => current === index ? null : index)}>
              <rect x={left + band * index} y={top} width={band} height={H - top - bottom} fill="transparent" />
              {height > 0 && <path fill={color} opacity={hover == null || hover === index ? 1 : 0.45}
                d={`M ${centre - bar / 2} ${H - bottom} V ${y(value) + radius} Q ${centre - bar / 2} ${y(value)} ${centre - bar / 2 + radius} ${y(value)}
                  H ${centre + bar / 2 - radius} Q ${centre + bar / 2} ${y(value)} ${centre + bar / 2} ${y(value) + radius} V ${H - bottom} Z`} />}
              {labelled && value > 0 && <text x={centre} y={y(value) - 6} textAnchor="middle" className="fill-text-secondary text-[11px] font-semibold">{shortNumber(value)}</text>}
              {(labelled || show(index)) && <text x={centre} y={H - 8} textAnchor="middle" className={axisText}>{label}</text>}
            </g>
          );
        })}
      </svg>
      {active && hover != null && (
        <div className={tooltipClass} style={{ left: `clamp(70px, ${(left + band * (hover + 0.5)) / W * 100}%, calc(100% - 70px))`,
          top: `${y(active.value) / H * 100}%`, transform: 'translate(-50%, calc(-100% - 10px))' }}>
          <p className="whitespace-nowrap text-[11px] font-medium leading-none text-text-muted">{active.label}</p>
          <p className="mt-1.5 whitespace-nowrap text-[15px] font-semibold leading-none text-text-primary">{format(active.value)}</p>
          {active.note && <p className="mt-1.5 whitespace-nowrap text-[11px] leading-none text-text-muted">{active.note}</p>}
        </div>
      )}
    </div>
  );
}

/** A ring of shares with the total in the middle and every part named beside it; hovering a part puts it in the middle. */
export function DonutChart({ parts, format, total: caption }: {
  parts: { name: string; value: number; color: string; note?: ReactNode }[]; format: (value: number) => string; total: string;
}) {
  const [hover, setHover] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useClearOutside(box, hover != null, () => setHover(null));
  const tap = (name: string) => (event: React.PointerEvent) => { if (!isMouse(event)) setHover((current) => current === name ? null : name); };
  const enter = (name: string) => (event: React.PointerEvent) => { if (isMouse(event)) setHover(name); };
  const leave = (event: React.PointerEvent) => { if (isMouse(event)) setHover(null); };
  const shown = parts.filter(({ value }) => value > 0);
  const total = shown.reduce((sum, { value }) => sum + value, 0);
  const size = 184, radius = 70, width = 26, round = 2 * Math.PI * radius, gap = shown.length > 1 ? 2.5 : 0;
  const active = shown.find(({ name }) => name === hover);
  let start = 0;
  return (
    <div ref={box} className="flex flex-col items-center gap-5 2xl:flex-row">
      <div className="relative shrink-0" style={{ width: size, height: size }} onPointerLeave={leave}>
        <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} role="img"
          aria-label={shown.map(({ name, value }) => `${name}: ${format(value)}`).join(', ')}>
          <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
            {shown.map(({ name, value, color }) => {
              const length = value / total * round, offset = start;
              start += length;
              return <circle key={name} cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={color} pointerEvents="stroke"
                strokeWidth={hover === name ? width + 4 : width} opacity={!hover || hover === name ? 1 : 0.4}
                strokeDasharray={`${Math.max(0.5, length - gap)} ${round}`} strokeDashoffset={-offset} className="transition-[opacity,stroke-width]"
                onPointerEnter={enter(name)} onPointerDown={tap(name)} />;
            })}
          </g>
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-9 text-center">
          <span className="max-w-full truncate text-[11px] font-medium text-text-muted">{active ? active.name : caption}</span>
          <span className="mt-1 max-w-full truncate text-[17px] font-semibold leading-none text-text-primary">{format(active ? active.value : total)}</span>
          {active && <span className="mt-1 text-[11px] text-text-muted">{Math.round(active.value / total * 100)}%</span>}
        </div>
      </div>
      <ul className="w-full min-w-0 flex-1 space-y-2 text-sm">
        {parts.map(({ name, value, color, note }) => (
          <li key={name} className={`flex items-center gap-2 transition-opacity ${hover && hover !== name ? 'opacity-50' : ''}`}
            onPointerEnter={(event) => value > 0 && enter(name)(event)} onPointerLeave={leave}
            onPointerDown={(event) => value > 0 && tap(name)(event)}>
            <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: color }} />
            <span className="min-w-0 flex-1 truncate font-medium text-text-primary">{name}</span>
            {note && <span className="hidden shrink-0 text-xs text-text-muted sm:inline">{note}</span>}
            <span className="shrink-0 text-text-secondary">{format(value)}</span>
            <span className="w-10 shrink-0 text-right text-xs text-text-muted">{total > 0 ? Math.round(Math.max(0, value) / total * 100) : 0}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** One bar split into shares, with every part named below it: colour is never the only key. */
export function ShareBar({ parts, format }: { parts: { name: string; value: number; color: string; note?: ReactNode }[]; format: (value: number) => string }) {
  const shown = parts.filter(({ value }) => value > 0);
  const total = shown.reduce((sum, { value }) => sum + value, 0);
  return (
    <div>
      <div className="flex h-3 w-full gap-0.5 overflow-hidden rounded-full bg-background" role="img"
        aria-label={shown.map(({ name, value }) => `${name}: ${format(value)}`).join(', ')}>
        {shown.map(({ name, value, color }) => (
          <span key={name} title={`${name}: ${format(value)}`} className="h-full min-w-[4px] first:rounded-l-full last:rounded-r-full"
            style={{ width: `${value / total * 100}%`, background: color }} />
        ))}
      </div>
      <ul className="mt-3 space-y-2 text-sm">
        {parts.map(({ name, value, color, note }) => (
          <li key={name} className="flex items-center gap-2">
            <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: color }} />
            <span className="min-w-0 truncate font-medium text-text-primary">{name}</span>
            {note && <span className="shrink-0 text-xs text-text-muted">{note}</span>}
            <span className="ml-auto shrink-0 text-text-secondary">{format(value)}</span>
            <span className="w-11 shrink-0 text-right text-xs text-text-muted">{total > 0 ? Math.round(Math.max(0, value) / total * 100) : 0}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Ranked rows: a name, its figures and a thin bar of the leading measure. */
export function RankBars({ rows, color = VIZ[0] }: { rows: { key: string; name: string; note?: string; value: number; text: string; extra?: string }[]; color?: string }) {
  const high = Math.max(1, ...rows.map(({ value }) => value));
  return (
    <ul className="space-y-3">
      {rows.map(({ key, name, note, value, text, extra }) => (
        <li key={key}>
          <div className="flex items-baseline gap-3 text-sm">
            <span className="min-w-0 truncate font-medium text-text-primary">{name}</span>
            {note && <span className="shrink-0 text-xs text-text-muted">{note}</span>}
            <span className="ml-auto shrink-0 font-semibold text-text-primary">{text}</span>
            {extra && <span className="w-24 shrink-0 text-right text-xs text-text-muted">{extra}</span>}
          </div>
          <div className="mt-1.5 h-1.5 w-full rounded-full bg-background">
            <div className="h-full rounded-full" style={{ width: `${Math.max(2, value / high * 100)}%`, background: color }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
