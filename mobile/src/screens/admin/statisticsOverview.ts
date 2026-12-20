/** Pure parts of PWA StatisticsCharts / StatisticsOverviewPage: scales, labels and the change against the last period. */

/** Series colours of the charts: one fixed order, own steps for the light and the dark theme (PWA theme.css --viz-1..8). */
const VIZ_LIGHT = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'] as const;
const VIZ_DARK = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'] as const;

export function vizPalette(mode: 'light' | 'dark') {
  return { viz: mode === 'dark' ? VIZ_DARK : VIZ_LIGHT, other: mode === 'dark' ? '#6b7280' : '#9aa3ae' };
}

/** A round top of an axis: 1, 2, 2.5 or 5 times a power of ten. */
export function niceCeil(value: number) {
  if (value <= 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const normal = value / magnitude;
  return (normal <= 1 ? 1 : normal <= 2 ? 2 : normal <= 2.5 ? 2.5 : normal <= 5 ? 5 : 10) * magnitude;
}

/** Axis figures: «1.5k», «2M». */
export function shortNumber(value: number) {
  const size = Math.abs(value);
  const trim = (number: number) => Number(number.toFixed(1)).toString();
  if (size >= 1_000_000) return trim(value / 1_000_000) + 'M';
  if (size >= 1000) return trim(value / 1000) + 'k';
  return trim(value);
}

export function smoothPath(points: (readonly [number, number])[]) {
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
export function thinned(count: number, width: number, each = 64) {
  const step = Math.max(1, Math.ceil(count / Math.max(2, Math.floor(width / each))));
  return (index: number) => index % step === 0;
}

/** The trend chart's axis: from zero (or a round negative low) to a round high, five ticks. */
export function trendScale(values: number[]) {
  const high = niceCeil(Math.max(1, ...values));
  const lowest = Math.min(0, ...values);
  const low = lowest < 0 ? -niceCeil(-lowest) : 0;
  return { high, low, ticks: [0, 1, 2, 3, 4].map((step) => low + (high - low) * step / 4) };
}

/** The column chart's top; counts get whole ticks: the middle of the axis must not be half a check. */
export function columnHigh(values: number[]) {
  const nice = niceCeil(Math.max(1, ...values));
  return values.every((value) => Number.isInteger(value)) ? Math.ceil(nice) + Math.ceil(nice) % 2 : nice;
}

/** Change against the previous period in percent; null when there is nothing to compare with. */
export function overviewChange(current: number, previous: number | null | undefined) {
  if (previous == null) return null;
  // Against zero a percentage says nothing (it would be «+100%» everywhere).
  if (!previous) return null;
  return Math.round((current - previous) / Math.abs(previous) * 100);
}

// Intl ru-RU { day: 'numeric', month: 'short' }: Hermes builds without full Intl data print it differently.
const SHORT_MONTHS = ['янв.', 'февр.', 'мар.', 'апр.', 'мая', 'июн.', 'июл.', 'авг.', 'сент.', 'окт.', 'нояб.', 'дек.'];

/** «16 дек.» for an ISO day. */
export function overviewDay(iso: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return iso;
  return `${Number(match[3])} ${SHORT_MONTHS[Number(match[2]) - 1] ?? ''}`.trim();
}

/** The parts of a ring with their start and length along it; a gap separates neighbours. */
export function donutArcs<T extends { value: number }>(parts: T[], round: number, gap = 2.5) {
  const shown = parts.filter(({ value }) => value > 0);
  const total = shown.reduce((sum, { value }) => sum + value, 0);
  const space = shown.length > 1 ? gap : 0;
  let start = 0;
  return {
    total,
    arcs: shown.map((part) => {
      const length = part.value / total * round;
      const arc = { part, offset: start, dash: Math.max(0.5, length - space) };
      start += length;
      return arc;
    }),
  };
}

/** A part's share of the whole, in whole percent. */
export const sharePercent = (value: number, total: number) => total > 0 ? Math.round(Math.max(0, value) / total * 100) : 0;
