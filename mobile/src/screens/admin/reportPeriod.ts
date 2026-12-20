import { dateToIso } from '@/utils/calendarDate';

/** Pure parts of PWA warehouse/ReportPeriodFilter: the presets, the trigger's caption and picking a period on the days. */
export const REPORT_PERIODS = [
  { value: 'today', label: 'Сегодня' },
  { value: 'yesterday', label: 'Вчера' },
  { value: 'week', label: 'Последние 7 дней' },
  { value: 'month', label: 'Последние 30 дней' },
  { value: 'currentMonth', label: 'Этот месяц' },
  { value: 'lastMonth', label: 'Прошлый месяц' },
  { value: 'all', label: 'Всё время' },
] as const;
export type ReportPeriodPreset = typeof REPORT_PERIODS[number]['value'] | 'custom';
export type PresetOption = { value: Exclude<ReportPeriodPreset, 'custom'>; label: string };

const MONTHS_OF = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];

export function dayParts(day: string) {
  const [year, month, date] = day.split('-').map(Number);
  return { year, month: month - 1, date };
}
/** «20 декабря» (Intl ru-RU day numeric, month long). */
export const shortReportDay = (day: string) => { const { month, date } = dayParts(day); return `${date} ${MONTHS_OF[month]}`; };
/** «20 декабря 2026 г.» (Intl ru-RU dateStyle long). */
export const fullReportDay = (day: string) => { const { year, month, date } = dayParts(day); return `${date} ${MONTHS_OF[month]} ${year} г.`; };

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** PWA rangeCaption: the year is left out only when the whole period is in the current year. */
export function reportRangeCaption(from?: string, to?: string, today?: string) {
  if (!from || !to || !ISO_DAY.test(from) || !ISO_DAY.test(to)) return 'Выбрать период';
  const sameYear = from.slice(0, 4) === to.slice(0, 4);
  const endFormat = sameYear && (!today || to.slice(0, 4) === today.slice(0, 4)) ? shortReportDay : fullReportDay;
  if (from === to) return endFormat(to);
  return (sameYear ? shortReportDay : fullReportDay)(from) + ' — ' + endFormat(to);
}

/** Range of a preset relative to today (local calendar day, ISO). */
export function reportPeriodRange(preset: ReportPeriodPreset, today: string, from = '', to = ''): { dateFrom?: string; dateTo?: string } {
  if (preset === 'custom') return { dateFrom: from, dateTo: to };
  if (preset === 'all') return {};
  const { year, month, date } = dayParts(today);
  const day = (offset: number, monthOffset = 0, dayOfMonth = date) => {
    const value = new Date(0);
    value.setHours(12, 0, 0, 0);
    value.setFullYear(year, month + monthOffset, dayOfMonth + offset);
    return dateToIso(value);
  };
  if (preset === 'currentMonth') return { dateFrom: day(0, 0, 1), dateTo: today };
  if (preset === 'lastMonth') return { dateFrom: day(0, -1, 1), dateTo: day(0, 0, 0) };
  const back = { today: 0, yesterday: 1, week: 6, month: 29 }[preset];
  const start = day(-back);
  return { dateFrom: start, dateTo: preset === 'yesterday' ? start : today };
}

/**
 * Picking a period on the days, as the PWA does it with a pointer: a press marks the start (or, with a start, the
 * end under the finger), dragging across the days follows the finger, letting go picks the period. Two taps work
 * too: the first only marks the start.
 */
export type RangeDraft = { start: string; hover: string };
/** A press on a day: where it began, whether a start was already marked and whether it left that day. */
export type DayPress = { day: string; hadStart: boolean; moved: boolean };
export type PeriodPick = { from: string; to: string };

export const EMPTY_DRAFT: RangeDraft = { start: '', hover: '' };

export function orderedPeriod(first: string, last: string): PeriodPick {
  return last < first ? { from: last, to: first } : { from: first, to: last };
}

/** The highlighted days: the period being picked, or else the chosen one. */
export function draftRange({ start, hover }: RangeDraft, dateFrom?: string, dateTo?: string) {
  return {
    rangeStart: start ? (hover && hover < start ? hover : start) : dateFrom,
    rangeEnd: start ? (hover && hover > start ? hover : start) : dateTo,
  };
}

/** PWA pressDay. */
export function pressDay(draft: RangeDraft, day: string): { draft: RangeDraft; press: DayPress } {
  return {
    press: { day, hadStart: !!draft.start, moved: false },
    draft: draft.start ? { start: draft.start, hover: day } : { start: day, hover: '' },
  };
}

/** PWA enterDay: the finger (or, with a start, the pointer) reaches a day. A future day is not a stop. */
export function enterDay(draft: RangeDraft, press: DayPress | null, day: string, today: string): { draft: RangeDraft; press: DayPress | null } {
  if (day > today) return { draft, press };
  const next = press && day !== press.day ? { ...press, moved: true } : press;
  return { press: next, draft: next || draft.start ? { start: draft.start, hover: day } : draft };
}

/**
 * PWA releaseDay: the second tap ends the period; a drag ends it where it is let go, back on its first day for that
 * day alone. A single tap only marks the start.
 */
export function releaseDay(draft: RangeDraft, press: DayPress | null, day: string): PeriodPick | null {
  if (!press) return null;
  if (press.hadStart || press.moved || day !== press.day) return orderedPeriod(press.hadStart ? draft.start : press.day, day);
  return null;
}

/** Let go away from the days: a drag still ends on the last day it reached. */
export function releaseAway(draft: RangeDraft, press: DayPress | null): PeriodPick | null {
  return press?.moved && draft.hover ? orderedPeriod(press.hadStart ? draft.start : press.day, draft.hover) : null;
}

/** PWA chooseDay (no pointer: a screen reader or a hand target): the first pick marks the start, the second ends. */
export function chooseDay(draft: RangeDraft, day: string): { draft: RangeDraft; pick: PeriodPick | null } {
  if (!draft.start) return { draft: { start: day, hover: '' }, pick: null };
  return { draft, pick: orderedPeriod(draft.start, day) };
}

/**
 * The cell under a finger that came down at (`x`, `y`) inside cell `index` of a 7-column grid and moved by
 * (`dx`, `dy`); -1 off the grid. `stride` is a column's width with its gap, `row` a week's height.
 */
export function cellUnderFinger(index: number, x: number, y: number, dx: number, dy: number,
  { stride, row, rows }: { stride: number; row: number; rows: number }) {
  if (stride <= 0 || row <= 0 || index < 0) return -1;
  const left = (index % 7) * stride + x + dx;
  const top = Math.floor(index / 7) * row + y + dy;
  const column = Math.floor(left / stride);
  const week = Math.floor(top / row);
  return left < 0 || top < 0 || column > 6 || week >= rows ? -1 : week * 7 + column;
}
