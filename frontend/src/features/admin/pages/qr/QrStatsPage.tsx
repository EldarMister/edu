import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { WorkspacePending } from '../../components/WorkspacePending';
import { useMenuChannel, useQrStats, type MenuChannel, type QrStats, type QrStatsPoint } from './api';

const PERIODS = [7, 30, 90] as const;
const SERIES = [
  { key: 'guests', label: 'Гости', color: 'var(--qr-chart-guests)' },
  { key: 'views', label: 'Просмотры', color: 'var(--qr-chart-views)' },
] as const;

const count = (value: number) => value.toLocaleString('ru-RU');

function dayLabel(date: string, long = false) {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('ru-RU', long ? { day: 'numeric', month: 'long', weekday: 'short' } : { day: 'numeric', month: 'short' });
}

/** Что сделать, чтобы в статистике появились первые гости. */
const FIRST_GUESTS: Record<MenuChannel, string> = {
  qr: 'Распечатайте QR-коды столов на вкладке «QR-код» — данные появятся после первого сканирования.',
  online: 'Разместите ссылку из вкладки «Ссылка» в соцсетях — данные появятся после первого открытия.',
  ordo: 'Меню открывается на странице заведения в приложении ordo + — данные появятся, когда на неё зайдёт первый гость.',
};

/** «Статистика»: сколько гостей открыли меню и сколько раз — за 7, 30 или 90 дней. */
export function QrStatsPage() {
  const t = useT();
  const channel = useMenuChannel();
  const [days, setDays] = useState<(typeof PERIODS)[number]>(30);
  const query = useQrStats(days);
  const data = query.data;
  return (
    <div className="space-y-4">
      <div className="qr-segment" role="group" aria-label={t('Период')}>
        {PERIODS.map((value) => (
          <button key={value} type="button" aria-pressed={days === value} onClick={() => setDays(value)}>
            {value} {t('дней')}
          </button>
        ))}
      </div>
      {query.isError ? (
        <div className="space-y-3">
          <p role="alert" className="text-danger">{apiError(query.error)}</p>
          <button type="button" className="btn-secondary btn-md" onClick={() => void query.refetch()}>{t('Повторить')}</button>
        </div>
      ) : !data ? (
        <WorkspacePending layout="overview" />
      ) : (
        <>
          <div className="qr-tiles">
            <Tile label={t('Гости')} hint={t(channel === 'ordo' ? 'Сколько разных гостей открыли меню' : 'Сколько разных телефонов открыли меню')} color={SERIES[0].color} value={data.guests} previous={data.previousGuests} days={data.days} />
            <Tile label={t('Просмотры')} hint={t('Сколько раз меню открывали всего')} color={SERIES[1].color} value={data.views} previous={data.previousViews} days={data.days} />
          </div>
          {data.views === 0 ? (
            <p className="qr-empty">
              <b>{t('За этот период меню не открывали')}</b>
              {t(FIRST_GUESTS[channel])}
            </p>
          ) : (
            <>
              <VisitsChart data={data} />
              <details>
                <summary className="cursor-pointer text-sm text-text-secondary">{t('По дням таблицей')}</summary>
                <table className="qr-table mt-2">
                  <thead>
                    <tr><th>{t('День')}</th><th>{t('Гости')}</th><th>{t('Просмотры')}</th></tr>
                  </thead>
                  <tbody>
                    {[...data.series].reverse().map((point) => (
                      <tr key={point.date}><td>{dayLabel(point.date, true)}</td><td>{count(point.guests)}</td><td>{count(point.views)}</td></tr>
                    ))}
                  </tbody>
                </table>
              </details>
            </>
          )}
        </>
      )}
    </div>
  );
}

function Tile({ label, hint, color, value, previous, days }: { label: string; hint: string; color: string; value: number; previous: number; days: number }) {
  const t = useT();
  const change = previous > 0 ? Math.round(((value - previous) / previous) * 100) : null;
  return (
    <div className="qr-tile" title={hint}>
      <div className="qr-tile-label"><span className="qr-key" style={{ background: color }} />{label}</div>
      <div className="qr-tile-value">{count(value)}</div>
      <div className="qr-tile-delta">
        {change === null
          ? t('Нет данных за прошлый период')
          : `${change > 0 ? '+' : change < 0 ? '−' : ''}${Math.abs(change)}% ${t('к прошлым')} ${days} ${t('дням')}`}
      </div>
    </div>
  );
}

function niceMax(value: number) {
  if (value <= 4) return 4;
  const power = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 4, 5, 10].find((candidate) => candidate * power >= value) ?? 10;
  return step * power;
}

/** Две линии на одной шкале: обе величины — количество за день. */
function VisitsChart({ data }: { data: QrStats }) {
  const t = useT();
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const node = wrap.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const next = entries[0]?.contentRect.width;
      if (next) setWidth(next);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const points = data.series;
  const W = Math.max(280, Math.round(width));
  const H = W < 480 ? 220 : 280;
  const pad = { left: 40, right: 14, top: 12, bottom: 30 };
  const top = niceMax(Math.max(1, ...points.map((point) => Math.max(point.guests, point.views))));
  const x = (index: number) => pad.left + (index * (W - pad.left - pad.right)) / Math.max(1, points.length - 1);
  const y = (value: number) => pad.top + (1 - value / top) * (H - pad.top - pad.bottom);
  const path = (key: 'guests' | 'views') => points.map((point, index) => `${index === 0 ? 'M' : 'L'}${x(index).toFixed(1)} ${y(point[key]).toFixed(1)}`).join(' ');
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((share) => top * share);
  const every = Math.max(1, Math.ceil(points.length / (W < 480 ? 4 : 8)));
  const hovered: QrStatsPoint | null = hover === null ? null : points[hover] ?? null;

  function onMove(event: PointerEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const position = ((event.clientX - rect.left) / rect.width) * W;
    const index = Math.round(((position - pad.left) / Math.max(1, W - pad.left - pad.right)) * (points.length - 1));
    setHover(Math.min(points.length - 1, Math.max(0, index)));
  }

  return (
    <div className="qr-chart" ref={wrap}>
      <div className="qr-chart-legend">
        {SERIES.map((series) => (
          <span key={series.key}><span className="qr-key" style={{ background: series.color }} />{t(series.label)}</span>
        ))}
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        height={H}
        role="img"
        aria-label={t('Гости и просмотры меню по дням')}
        onPointerMove={onMove}
        onPointerDown={onMove}
        onPointerLeave={() => setHover(null)}
      >
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={pad.left} x2={W - pad.right} y1={y(tick)} y2={y(tick)} stroke="rgb(var(--edu-border))" strokeWidth="1" />
            <text x={pad.left - 8} y={y(tick) + 4} textAnchor="end" fontSize="11" fill="rgb(var(--edu-text-muted))">{count(Math.round(tick))}</text>
          </g>
        ))}
        {points.map((point, index) =>
          index % every === 0 ? (
            <text key={point.date} x={x(index)} y={H - 8} textAnchor={index === 0 ? 'start' : 'middle'} fontSize="11" fill="rgb(var(--edu-text-muted))">
              {dayLabel(point.date)}
            </text>
          ) : null,
        )}
        {hovered && hover !== null && (
          <line x1={x(hover)} x2={x(hover)} y1={pad.top} y2={H - pad.bottom} stroke="rgb(var(--edu-text-muted))" strokeWidth="1" strokeDasharray="3 3" />
        )}
        {SERIES.map((series) => (
          <path key={series.key} d={path(series.key)} fill="none" stroke={series.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        ))}
        {hovered && hover !== null && SERIES.map((series) => (
          <circle key={series.key} cx={x(hover)} cy={y(hovered[series.key])} r="4.5" fill={series.color} stroke="rgb(var(--edu-card))" strokeWidth="2" />
        ))}
      </svg>
      {hovered && hover !== null && (
        <div
          className="qr-chart-tip"
          style={{ top: 44, ...(x(hover) > W / 2 ? { right: W - x(hover) + 24 } : { left: x(hover) + 24 }) }}
        >
          <b>{dayLabel(hovered.date, true)}</b>
          {SERIES.map((series) => (
            <div key={series.key}>
              <span className="qr-key" style={{ background: series.color }} />
              <span>{t(series.label)}</span>
              <span>{count(hovered[series.key])}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
