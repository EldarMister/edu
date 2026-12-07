import { useId, useMemo, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { money, paymentMethodLabel } from '@/lib/format';
import type { OverviewDayPoint, OverviewHourPoint, OverviewPayment, OverviewWeekdayPoint } from './statistics-overview-api';
import './statistics-overview-charts.css';

const metricLabels = {
  revenue: 'Выручка',
  checks: 'Чеки',
  avgCheck: 'Средний чек',
  salesProfit: 'Прибыль от продаж',
} as const;
type Metric = keyof typeof metricLabels;
type RhythmMetric = Extract<Metric, 'revenue' | 'checks'>;
type PlotPoint = { label: string; axisLabel: string; value: number | null };

const allMetrics: readonly Metric[] = ['revenue', 'checks', 'avgCheck', 'salesProfit'];
const publicMetrics: readonly Metric[] = ['revenue', 'checks', 'avgCheck'];
const rhythmMetrics: readonly RhythmMetric[] = ['revenue', 'checks'];
const dayLabel = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const fullDate = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'long', timeZone: 'UTC' });
const number = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const compactNumber = new Intl.NumberFormat('ru-RU', { notation: 'compact', maximumFractionDigits: 1 });
const paymentPercent = new Intl.NumberFormat('ru-RU', { style: 'percent', maximumFractionDigits: 1 });
const weekdayLabels = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье'];
const weekdayShort = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const plotWidth = 1000;
const plotHeight = 100;

function formatValue(value: number, metric: Metric) {
  return metric === 'checks' ? number.format(value) : money(value);
}

function pointDate(point: OverviewDayPoint) {
  return 'week' in point ? point.week : point.date;
}

function atUtcMidnight(date: string) {
  return new Date(date + 'T00:00:00Z');
}

function datePoint(point: OverviewDayPoint, metric: Metric): PlotPoint {
  const date = atUtcMidnight(pointDate(point));
  return {
    label: ('week' in point ? 'Неделя с ' : '') + fullDate.format(date),
    axisLabel: dayLabel.format(date),
    value: point[metric],
  };
}

function hourLabel(hour: number) {
  return String(hour % 24).padStart(2, '0') + ':00';
}

function MetricSelection<T extends Metric>({ options, metric, onChange, label }: {
  options: readonly T[];
  metric: T;
  onChange: (metric: T) => void;
  label: string;
}) {
  return <div className="statistics-chart-metrics" role="group" aria-label={label}>
    {options.map((option) => <button type="button" key={option} aria-pressed={option === metric}
      onClick={() => onChange(option)}>{metricLabels[option]}</button>)}
  </div>;
}

export function OverviewRevenueChart({ days, showSalesProfit }: {
  days: readonly OverviewDayPoint[];
  showSalesProfit: boolean;
}) {
  const heading = useId();
  const [selection, setSelection] = useState<Metric>('revenue');
  const hasProfit = showSalesProfit && days.some((point) => point.salesProfit != null);
  const metric = selection === 'salesProfit' && !hasProfit ? 'revenue' : selection;
  const points = useMemo(() => days.map((point) => datePoint(point, metric)), [days, metric]);
  const first = days[0];
  const last = days[days.length - 1];
  const period = first && last ? pointDate(first) + '/' + pointDate(last) + '/' + days.length : '';
  const group = first && 'week' in first ? 'По неделям' : 'По дням';

  return <section className="statistics-chart-section" aria-labelledby={heading}>
    <header className="statistics-chart-header">
      <div>
        <h2 id={heading}>Динамика продаж</h2>
        <p className="statistics-chart-caption">{group}</p>
      </div>
      <MetricSelection options={hasProfit ? allMetrics : publicMetrics} metric={metric}
        onChange={setSelection} label="Показатель динамики продаж" />
    </header>
    <ChartPlot key={period} points={points} metric={metric} label={metricLabels[metric] + ' · ' + group} kind="trend" />
  </section>;
}

export function OverviewRhythmCharts({ weekdays, hours }: {
  weekdays: readonly OverviewWeekdayPoint[];
  hours: readonly OverviewHourPoint[];
}) {
  const heading = useId();
  const [metric, setMetric] = useState<RhythmMetric>('revenue');
  const days = useMemo(() => weekdays.map(({ weekday, days: dayCount, ...values }) => ({
    label: weekdayLabels[weekday - 1] + ' · Дней в периоде: ' + number.format(dayCount),
    axisLabel: weekdayShort[weekday - 1],
    value: values[metric],
  })), [weekdays, metric]);
  const hourly = useMemo(() => hours.map(({ hour, ...values }) => ({
    label: hourLabel(hour) + '–' + hourLabel(hour + 1),
    axisLabel: hourLabel(hour),
    value: values[metric],
  })), [hours, metric]);

  return <section className="statistics-chart-section" aria-labelledby={heading}>
    <header className="statistics-chart-header">
      <h2 id={heading}>Распределение продаж</h2>
      <MetricSelection options={rhythmMetrics} metric={metric} onChange={setMetric}
        label="Показатель распределения продаж" />
    </header>
    <div className="statistics-chart-rhythm">
      <div className="statistics-chart-rhythm-panel">
        <h3>По дням недели</h3>
        <ChartPlot key={metric} points={days} metric={metric} label={metricLabels[metric] + ' по дням недели'} kind="bars" />
      </div>
      <div className="statistics-chart-rhythm-panel">
        <div className="statistics-chart-rhythm-heading">
          <h3>По часам</h3>
          <p className="statistics-chart-caption">Время Бишкека</p>
        </div>
        <ChartPlot key={metric} points={hourly} metric={metric} label={metricLabels[metric] + ' по часам'} kind="bars" />
      </div>
    </div>
  </section>;
}

function plotGeometry(points: readonly PlotPoint[], kind: 'trend' | 'bars', whole: boolean) {
  let min = 0;
  let max = 0;
  let peak = 0;
  for (const [index, { value }] of points.entries()) {
    if (value == null) continue;
    min = Math.min(min, value);
    max = Math.max(max, value);
    if (Math.abs(value) > Math.abs(points[peak].value ?? 0)) peak = index;
  }

  const range = (max - min) || 4;
  const roughStep = range / 4;
  const power = 10 ** Math.floor(Math.log10(roughStep));
  const factor = [1, 2, 2.5, 5, 10].find((part) => part * power >= roughStep) ?? 10;
  const step = whole ? Math.max(1, Math.ceil(factor * power)) : Math.max(0.01, factor * power);
  const firstTick = Math.floor(min / step);
  const lastTick = Math.max(firstTick + 1, Math.ceil(max / step));
  const upper = kind === 'bars' ? 5 : 3;
  const lower = kind === 'bars' ? 95 : 94;
  const y = (value: number) => upper + (lastTick - value / step) / (lastTick - firstTick) * (lower - upper);
  const x = kind === 'bars'
    ? (index: number) => (index + 0.5) / points.length * plotWidth
    : (index: number) => points.length === 1 ? plotWidth / 2 : index / (points.length - 1) * plotWidth;
  const ticks = Array.from({ length: lastTick - firstTick + 1 }, (_, index) => (lastTick - index) * step);
  const coordinates = points.map(({ value }, index) => value == null ? null : { x: x(index), y: y(value), value });
  return { x, y, ticks, coordinates, peak };
}

function axisIndices(length: number, limit: number) {
  const count = Math.min(length, limit);
  if (count < 2) return count ? [0] : [];
  return Array.from({ length: count }, (_, index) => Math.round(index * (length - 1) / (count - 1)));
}

function trendPaths(coordinates: ReadonlyArray<{ x: number; y: number } | null>, zeroY: number) {
  const segments: { x: number; y: number }[][] = [];
  let current: { x: number; y: number }[] = [];
  for (const point of coordinates) {
    if (point) current.push(point);
    else if (current.length) {
      segments.push(current);
      current = [];
    }
  }
  if (current.length) segments.push(current);

  const svgPoint = ({ x, y }: { x: number; y: number }) => x.toFixed(1) + ',' + y.toFixed(1);
  return segments.map((segment) => {
    const first = segment[0];
    const last = segment[segment.length - 1];
    const line = 'M' + segment.map(svgPoint).join(' L');
    const area = line + ' L' + svgPoint({ x: last.x, y: zeroY }) + ' L' + svgPoint({ x: first.x, y: zeroY }) + ' Z';
    return { line, area, point: segment.length === 1 ? first : null };
  });
}

function ChartPlot({ points, metric, label, kind }: {
  points: readonly PlotPoint[];
  metric: Metric;
  label: string;
  kind: 'trend' | 'bars';
}) {
  const gradient = useId();
  const [selected, setSelected] = useState<number | null>(null);
  const { x, y, ticks, coordinates, peak } = useMemo(
    () => plotGeometry(points, kind, metric === 'checks'),
    [points, kind, metric],
  );
  const zeroY = y(0);
  const paths = useMemo(() => kind === 'trend' ? trendPaths(coordinates, zeroY) : [], [coordinates, kind, zeroY]);
  if (!points.length) return <p className="statistics-chart-empty">Нет данных за период</p>;

  const last = points.length - 1;
  const index = Math.min(selected ?? (kind === 'bars' ? peak : last), last);
  const point = points[index];
  const active = coordinates[index];
  const marker = x(index) / plotWidth * 100;
  const valueText = point.value == null ? '' : formatValue(point.value, metric);
  const canSelect = points.length > 1;
  const wideLabels = new Set(axisIndices(points.length, kind === 'bars' ? (points.length === 7 ? 7 : 6) : 8));
  const compactLabels = new Set(axisIndices(points.length, kind === 'bars' && points.length === 7 ? 7 : 4));

  function selectAt(event: MouseEvent<HTMLDivElement>) {
    if (!canSelect) return;
    const { width, left } = event.currentTarget.getBoundingClientRect();
    if (!width) return;
    const position = Math.min(1, Math.max(0, (event.clientX - left) / width));
    const next = kind === 'bars' ? Math.min(last, Math.floor(position * points.length)) : Math.round(position * last);
    if (next !== index) setSelected(next);
  }

  function selectByKey(event: KeyboardEvent<HTMLDivElement>) {
    let next: number;
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowDown':
        next = index - 1;
        break;
      case 'ArrowRight':
      case 'ArrowUp':
        next = index + 1;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = last;
        break;
      default:
        return;
    }
    event.preventDefault();
    setSelected(Math.min(last, Math.max(0, next)));
  }

  const barWidth = plotWidth / points.length * 0.68;

  return <div className={'statistics-chart statistics-chart--' + kind}>
    <div className="statistics-chart-readout">
      <span>{point.label}</span>
      {valueText && <strong>{valueText}</strong>}
    </div>
    <div className="statistics-chart-y-labels" aria-hidden="true">
      {ticks.map((tick) => <span key={tick} style={{ top: y(tick) + '%' }}>
        {Math.abs(tick) >= 1000 ? compactNumber.format(tick) : number.format(tick)}
      </span>)}
    </div>
    <div className="statistics-chart-plot" role={canSelect ? 'slider' : undefined} tabIndex={canSelect ? 0 : undefined}
      aria-label={canSelect ? label : undefined}
      aria-valuemin={canSelect ? 1 : undefined} aria-valuemax={canSelect ? points.length : undefined}
      aria-valuenow={canSelect ? index + 1 : undefined}
      aria-valuetext={canSelect ? [point.label, valueText].filter(Boolean).join(', ') : undefined}
      onPointerMove={(event) => { if (event.pointerType === 'mouse') selectAt(event); }}
      onClick={selectAt} onKeyDown={canSelect ? selectByKey : undefined}>
      <svg viewBox={'0 0 ' + plotWidth + ' ' + plotHeight} preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--statistics-chart-color)" stopOpacity="0.2" />
            <stop offset="1" stopColor="var(--statistics-chart-color)" stopOpacity="0.015" />
          </linearGradient>
        </defs>
        {ticks.map((tick) => <line key={tick} x1="0" x2={plotWidth} y1={y(tick)} y2={y(tick)}
          className={tick === 0 ? 'statistics-chart-zero' : 'statistics-chart-gridline'} vectorEffect="non-scaling-stroke" />)}
        {paths.map(({ area, line }) => <g key={line}>
          <path d={area} fill={'url(#' + gradient + ')'} />
          <path d={line} className="statistics-chart-line" vectorEffect="non-scaling-stroke" />
        </g>)}
        {kind === 'bars' && coordinates.map((bar, barIndex) => bar && <rect key={barIndex}
          x={bar.x - barWidth / 2} y={Math.min(bar.y, zeroY)} width={barWidth} height={Math.abs(zeroY - bar.y)}
          className="statistics-chart-bar" data-negative={bar.value < 0} data-active={barIndex === index} />)}
      </svg>
      {kind === 'trend' && canSelect && <span className="statistics-chart-cursor" aria-hidden="true" style={{ left: marker + '%' }} />}
      {paths.map(({ line, point: isolated }) => isolated && <span key={line}
        className="statistics-chart-dot statistics-chart-dot--isolated" aria-hidden="true"
        style={{ left: isolated.x / plotWidth * 100 + '%', top: isolated.y + '%' }} />)}
      {kind === 'trend' && active && <span className="statistics-chart-dot" aria-hidden="true"
        style={{ left: marker + '%', top: active.y + '%' }} />}
    </div>
    <div className="statistics-chart-x-labels" aria-hidden="true">
      {[...new Set([...wideLabels, ...compactLabels])].map((labelIndex) => {
        const left = x(labelIndex) / plotWidth * 100;
        const outer = kind === 'trend' && points.length > 1 || points.length > 7;
        const align = outer && labelIndex === 0 ? 'start' : outer && labelIndex === last ? 'end' : 'center';
        return <span key={labelIndex} style={{ left: left + '%' }} data-align={align}
          data-wide={wideLabels.has(labelIndex)} data-compact={compactLabels.has(labelIndex)}>{points[labelIndex].axisLabel}</span>;
      })}
    </div>
  </div>;
}

export function OverviewPaymentsChart({ payments }: { payments: readonly OverviewPayment[] }) {
  const heading = useId();
  const total = payments.reduce((sum, { amount }) => sum + amount, 0);
  const showDistribution = total > 0 && payments.every(({ amount }) => amount >= 0);
  const rows = payments.map(({ method, amount, checks }) => ({
    method,
    amount,
    checks,
    label: method === 'other' ? 'Другие оплаты' : paymentMethodLabel(method),
    share: showDistribution ? amount / total : null,
  }));

  return <section className="statistics-chart-section statistics-chart-payments" aria-labelledby={heading}>
    <header className="statistics-chart-header">
      <h2 id={heading}>Способы оплаты</h2>
    </header>
    {showDistribution && <div className="statistics-chart-payment-bar" aria-hidden="true">
      {rows.map(({ method, label, amount, share }) => share ? <span key={method}
        data-method={method} style={{ flexBasis: share * 100 + '%' }}
        data-tooltip={[label, money(amount), paymentPercent.format(share)].join(' · ')} /> : null)}
    </div>}
    {rows.length ? <table className="statistics-chart-payment-table">
      <thead><tr><th scope="col">Способ</th><th scope="col">Чеки</th><th scope="col">Сумма</th></tr></thead>
      <tbody>
        {rows.map(({ method, amount, checks, label, share }) => {
          const shareHint = share === null ? undefined : paymentPercent.format(share) + ' от суммы оплат';
          return <tr key={method}>
            <th scope="row"><span className="statistics-chart-payment-dot" data-method={method} aria-hidden="true" />{label}</th>
            <td>{number.format(checks)}</td>
            <td tabIndex={shareHint ? 0 : undefined} aria-description={shareHint} data-tooltip={shareHint}>{money(amount)}</td>
          </tr>;
        })}
      </tbody>
    </table> : <p className="statistics-chart-empty">Нет оплат за период</p>}
  </section>;
}
