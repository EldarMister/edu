import { useEffect, useRef, useState } from 'react';
import { WorkspacePending } from '../components/WorkspacePending';
import { apiError } from '@/lib/api';
import { money } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { useStatisticsReports } from '../api';
import { StatisticsReport } from './StatisticsReport';
import { WorkspaceHeaderActions } from './WorkspaceHeader';
import type { StatisticsView } from './statisticsViews';
import { REPORT_PERIODS } from './warehouse/ReportPeriodFilter';
import { useListPeriod } from './warehouse/ListPeriodFilter';

const chartDay = new Intl.DateTimeFormat('ru-RU', { timeZone: 'UTC', day: 'numeric', month: 'short' });

export function StatisticsPage({ view }: { view: Exclude<StatisticsView, 'overview' | 'taxes' | 'abc'> }) {
  const t = useT();
  const period = useListPeriod('stats', 'week', t('Период'), REPORT_PERIODS);
  const report = useStatisticsReports({
    period: period.preset === 'all' ? 'all' : 'custom',
    from: period.range.dateFrom,
    to: period.range.dateTo,
  }, true);
  return (
    <div className="space-y-4 overflow-x-hidden">
      <WorkspaceHeaderActions>{period.filter}</WorkspaceHeaderActions>
      {report.isError ? <div className="card space-y-3 p-5">
        <p role="alert" className="text-danger">{apiError(report.error)}</p>
        <button type="button" className="btn-secondary btn-md" onClick={() => void report.refetch()}>{t('Повторить')}</button>
      </div> : report.isPending ? <WorkspacePending /> : (
        <div key={view} className="workspace-stagger">
          <StatisticsReport key={view} report={view} data={report.data}
            before={view === 'sales' && report.data.sales.length > 0 && <section className="border-b border-border p-4 sm:p-5">
              <h2 className="mb-4 font-semibold text-text-primary">{t('Выручка за период')}</h2>
              <RevenueChart data={[...report.data.sales].sort((a, b) => a.date.localeCompare(b.date))
                .map(({ date, revenue }) => ({ label: chartDay.format(new Date(date + 'T00:00:00Z')), amount: revenue }))} />
            </section>} />
        </div>
      )}
    </div>
  );
}

/* ---------- График выручки ---------- */

function RevenueChart({ data }: { data: { label: string; amount: number }[] }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(600);
  const [hover, setHover] = useState<number | null>(null);

  // Адаптивный viewBox 1:1 к реальной ширине — подписи читаемы на любом экране.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w) setWidth(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const W = Math.max(280, Math.round(width));
  // Компактная высота на мобильном, чуть выше на десктопе.
  const H = W < 480 ? 246 : 292;
  const padL = 50;
  const padR = 18;
  const padT = 20;
  const padB = 36;

  const n = data.length;
  if (n === 0) return <p className="py-20 text-center text-text-muted">Нет данных за период</p>;

  const max = Math.max(1, ...data.map((p) => p.amount));
  const niceMax = niceCeil(max);
  const x = (i: number) => padL + (i * (W - padL - padR)) / Math.max(1, n - 1);
  const y = (v: number) => padT + (1 - v / niceMax) * (H - padT - padB);

  const pts = data.map((p, i) => [x(i), y(p.amount)] as const);
  const line = smoothPath(pts);
  const area = `${line} L ${x(n - 1)} ${H - padB} L ${x(0)} ${H - padB} Z`;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => niceMax * t);

  // Подписи по оси X — прореживаем, чтобы не наезжали (на узком экране реже).
  const maxLabels = W < 480 ? 5 : 7;
  const step = Math.max(1, Math.ceil(n / maxLabels));
  const xLabelIdx = data.map((_, i) => i).filter((i) => i % step === 0);
  // Последнюю метку добавляем, только если она не вплотную к предыдущей.
  const lastIdx = n - 1;
  if (lastIdx - (xLabelIdx[xLabelIdx.length - 1] ?? 0) >= step) xLabelIdx.push(lastIdx);

  function onMove(e: React.PointerEvent<SVGSVGElement>) {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const vbX = ((e.clientX - rect.left) / rect.width) * W;
    let nearest = 0;
    let best = Infinity;
    for (let i = 0; i < n; i++) {
      const dist = Math.abs(x(i) - vbX);
      if (dist < best) { best = dist; nearest = i; }
    }
    setHover(nearest);
  }

  const hi = hover != null ? data[hover] : null;

  return (
    <div ref={wrapRef} className="relative w-full select-none">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        width="100%"
        height={H}
        className="revenue-chart-svg touch-none overflow-visible"
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
      >
        <defs>
          <linearGradient id="rev-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#005BFF" stopOpacity="0.18" />
            <stop offset="58%" stopColor="#005BFF" stopOpacity="0.055" />
            <stop offset="100%" stopColor="#005BFF" stopOpacity="0" />
          </linearGradient>
          <filter id="rev-active-glow" x="-70%" y="-70%" width="240%" height="240%">
            <feGaussianBlur stdDeviation="3.2" result="blur" />
            <feColorMatrix
              in="blur"
              type="matrix"
              values="0 0 0 0 0 0 0 0 0 0.356 0 0 0 0 1 0 0 0 0.24 0"
            />
            <feMerge>
              <feMergeNode />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Сетка + подписи значений */}
        {ticks.map((t) => {
          const yy = y(t);
          return (
            <g key={t}>
              <line x1={padL} x2={W - padR} y1={yy} y2={yy} stroke="var(--edu-raised)" strokeWidth="0.8" />
              <text x={padL - 12} y={yy + 4} textAnchor="end" className="fill-text-light text-[11px] font-medium">
                {shortMoney(t)}
              </text>
            </g>
          );
        })}

        {/* Область + линия */}
        <path d={area} fill="url(#rev-fill)" className="revenue-area" />
        <path
          d={line}
          fill="none"
          stroke="#005BFF"
          strokeWidth="2.8"
          strokeLinejoin="round"
          strokeLinecap="round"
          pathLength={1}
          className="revenue-line"
        />

        {/* Подписи по оси X */}
        {xLabelIdx.map((i) => (
          <text key={i} x={x(i)} y={H - 10} textAnchor="middle" className="fill-text-light text-[11px] font-medium">
            {formatAxisLabel(data[i].label)}
          </text>
        ))}

        {/* Hover: crosshair + точка */}
        {hi && hover != null && (
          <g className="revenue-active-point">
            <line x1={x(hover)} x2={x(hover)} y1={padT} y2={H - padB} stroke="rgb(var(--edu-border))" strokeWidth="0.9" strokeDasharray="3 6" />
            <circle cx={x(hover)} cy={y(hi.amount)} r="9" fill="#005BFF" opacity="0.1" />
            <circle cx={x(hover)} cy={y(hi.amount)} r="5.4" fill="rgb(var(--edu-card))" stroke="#005BFF" strokeWidth="2.6" filter="url(#rev-active-glow)" />
          </g>
        )}
      </svg>

      {/* Тултип */}
      {hi && hover != null && (
        <div
          className="revenue-tooltip pointer-events-none absolute z-10 -translate-x-1/2 rounded-xl border border-border bg-white px-3.5 py-2.5 shadow-soft"
          style={{ left: `clamp(76px, ${(x(hover) / W) * 100}%, calc(100% - 76px))`, top: `${(y(hi.amount) / H) * 100}%`, transform: 'translate(-50%, calc(-100% - 14px))' }}
        >
          <p className="whitespace-nowrap text-[11px] font-medium leading-none text-text-muted">{formatTooltipLabel(hi.label)}</p>
          <p className="mt-1.5 whitespace-nowrap text-[15px] font-semibold leading-none text-text-primary">{money(hi.amount)}</p>
        </div>
      )}
    </div>
  );
}

/* ---------- Утилиты ---------- */

/** Сглаженный путь (monotone cubic) по точкам. */
function smoothPath(pts: readonly (readonly [number, number])[]): string {
  if (pts.length < 2) return pts.length ? `M ${pts[0][0]} ${pts[0][1]}` : '';
  let d = `M ${pts[0][0]} ${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[i + 1];
    const cx = (x0 + x1) / 2;
    d += ` C ${cx} ${y0}, ${cx} ${y1}, ${x1} ${y1}`;
  }
  return d;
}

function niceCeil(v: number): number {
  if (v <= 0) return 1;
  const mag = Math.pow(10, Math.floor(Math.log10(v)));
  const norm = v / mag;
  const step = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
  return step * mag;
}

function shortMoney(value: number): string {
  if (value >= 1_000_000) return `${trim(value / 1_000_000)}M`;
  if (value >= 1000) return `${trim(value / 1000)}k`;
  return String(value);
}
function trim(n: number) {
  return Number(n.toFixed(1)).toString();
}

/** Короткая подпись оси: "12:00" | "6 июн" | "июн 26". Без Invalid Date. */
function formatAxisLabel(raw: string): string {
  if (/^\d{2}:\d{2}$/.test(raw)) return raw;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const dt = new Date(`${raw}T00:00:00`);
    return Number.isNaN(dt.getTime()) ? raw : dt.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
  }
  if (/^\d{4}-\d{2}$/.test(raw)) {
    const dt = new Date(`${raw}-01T00:00:00`);
    return Number.isNaN(dt.getTime()) ? raw : dt.toLocaleDateString('ru-RU', { month: 'short', year: '2-digit' });
  }
  return raw;
}

/** Полная подпись для тултипа. */
function formatTooltipLabel(raw: string): string {
  if (/^\d{2}:\d{2}$/.test(raw)) return raw;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const dt = new Date(`${raw}T00:00:00`);
    return Number.isNaN(dt.getTime()) ? raw : dt.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
  }
  if (/^\d{4}-\d{2}$/.test(raw)) {
    const dt = new Date(`${raw}-01T00:00:00`);
    return Number.isNaN(dt.getTime()) ? raw : dt.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' });
  }
  return raw;
}
