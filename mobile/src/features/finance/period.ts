/** Port of the PWA ReportPeriodFilter presets used by FinancePeriod (warehouse-period.ts). */
export type FinancePreset = 'today' | 'yesterday' | 'week' | 'currentMonth' | 'lastMonth' | 'all' | 'custom';

export const FINANCE_PRESETS: { value: Exclude<FinancePreset, 'all' | 'custom'>; label: string }[] = [
  { value: 'today', label: 'Сегодня' },
  { value: 'yesterday', label: 'Вчера' },
  { value: 'week', label: 'Последние 7 дней' },
  { value: 'currentMonth', label: 'Этот месяц' },
  { value: 'lastMonth', label: 'Прошлый месяц' },
];

const dayIso = (time: number) => new Date(time).toISOString().slice(0, 10);

export function shiftDay(day: string, offset: number) {
  return dayIso(Date.parse(day + 'T00:00:00Z') + offset * 86_400_000);
}

export function financePresetRange(preset: Exclude<FinancePreset, 'all' | 'custom'>, today: string) {
  const date = new Date(today + 'T00:00:00Z');
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  if (preset === 'lastMonth') return { from: dayIso(Date.UTC(year, month - 1, 1)), to: dayIso(Date.UTC(year, month, 0)) };
  if (preset === 'currentMonth') return { from: dayIso(Date.UTC(year, month, 1)), to: today };
  if (preset === 'yesterday') {
    const yesterday = shiftDay(today, -1);
    return { from: yesterday, to: yesterday };
  }
  return { from: preset === 'week' ? shiftDay(today, -6) : today, to: today };
}

const fullDay = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'long', timeZone: 'UTC' });
const shortDay = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', timeZone: 'UTC' });

/** Same caption as the PWA period trigger: «1 — 30 ноября» or «1 декабря 2025 г. — 30 ноября 2026 г.». */
export function financeRangeCaption(from?: string, to?: string) {
  if (!from || !to) return 'Выбрать период';
  const start = new Date(from + 'T00:00:00Z');
  const end = new Date(to + 'T00:00:00Z');
  if (!Number.isFinite(+start) || !Number.isFinite(+end)) return 'Выбрать период';
  const formatter = start.getUTCFullYear() === end.getUTCFullYear() ? shortDay : fullDay;
  return from === to ? formatter.format(start) : formatter.format(start) + ' — ' + formatter.format(end);
}

export function financePresetFor(from: string, to: string, today: string, all?: { from: string; to: string }): FinancePreset {
  if (all && all.from === from && all.to === to) return 'all';
  return FINANCE_PRESETS.find(({ value }) => {
    const range = financePresetRange(value, today);
    return range.from === from && range.to === to;
  })?.value ?? 'custom';
}
