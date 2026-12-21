import { reportPeriodRange, type ReportPeriodPreset } from './reportPeriod';

/**
 * The period every statistics report shares (PWA useListPeriod('stats', …): statsPeriod/statsFrom/statsTo in the
 * address). Nothing chosen yet means each report opens with its own default.
 */
export type StatsPeriodChoice = { preset?: ReportPeriodPreset; from?: string; to?: string };

const iso = (value: Date) => value.toISOString().slice(0, 10);

/** PWA calendarDate(today, -29): the start of a custom period until one is picked. */
export function daysBefore(today: string, days: number) {
  const [year, month, day] = today.split('-').map(Number);
  return iso(new Date(Date.UTC(year, month - 1, day - days)));
}

/** PWA StatisticsAbcPage previousCalendarMonth: the same day of the previous month, clamped to its length. */
export function previousCalendarMonth(today: string) {
  const [year, month, day] = today.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month - 1, 0)).getUTCDate();
  return iso(new Date(Date.UTC(year, month - 2, Math.min(day, lastDay))));
}

/** PWA useListPeriod: the chosen preset or the report's default; a custom period without days starts from defaultFrom. */
export function resolveStatsPeriod(choice: StatsPeriodChoice, defaultPreset: ReportPeriodPreset, today: string,
  defaultFrom?: (today: string) => string) {
  const preset = choice.preset ?? defaultPreset;
  const range = reportPeriodRange(preset, today, choice.from || defaultFrom?.(today) || daysBefore(today, 29), choice.to || today);
  return { preset, range };
}
