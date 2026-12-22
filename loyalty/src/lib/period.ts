import { monthKey, monthName } from './format.ts';
import type { Strings } from './strings';

/** Kinds that are counted from today; `custom` is what the customer picked in the calendar. */
export const KINDS = ['day', 'week', 'twoWeeks', 'month', 'year', 'last7', 'last30', 'all'] as const;
export type Kind = (typeof KINDS)[number];

/** Whole days, both included, like «2026-12-31» in the phone's time zone; null — no limit on that side. */
export interface Period {
  kind: Kind | 'custom';
  from: string | null;
  to: string | null;
}

export const dayKey = (d: Date) => `${monthKey(d)}-${String(d.getDate()).padStart(2, '0')}`;

export function dateOf(key: string): Date {
  const [year, month, date] = key.split('-').map(Number);
  return new Date(year!, month! - 1, date ?? 1);
}

function plus(key: string, days: number): string {
  const d = dateOf(key);
  d.setDate(d.getDate() + days);
  return dayKey(d);
}

/** The period of this kind that `now` falls into. */
export function periodOf(kind: Kind, now = new Date()): Period {
  const today = dayKey(now);
  const monday = plus(today, -((now.getDay() + 6) % 7));
  const [year, month] = [now.getFullYear(), now.getMonth()];
  switch (kind) {
    case 'day': return { kind, from: today, to: today };
    case 'week': return { kind, from: monday, to: plus(monday, 6) };
    case 'twoWeeks': return { kind, from: plus(monday, -7), to: plus(monday, 6) };
    case 'month': return { kind, from: dayKey(new Date(year, month, 1)), to: dayKey(new Date(year, month + 1, 0)) };
    case 'year': return { kind, from: `${year}-01-01`, to: `${year}-12-31` };
    case 'last7': return { kind, from: plus(today, -6), to: today };
    case 'last30': return { kind, from: plus(today, -29), to: today };
    case 'all': return { kind, from: null, to: null };
  }
}

/** The period right before or right after, of the same length. */
export function stepPeriod(period: Period, by: 1 | -1): Period {
  const { kind, from, to } = period;
  if (!from || !to) return period;
  const start = dateOf(from);
  if (kind === 'month') return periodOf(kind, new Date(start.getFullYear(), start.getMonth() + by, 1));
  if (kind === 'year') return periodOf(kind, new Date(start.getFullYear() + by, 0, 1));
  const days = Math.round((dateOf(to).getTime() - start.getTime()) / 86_400_000) + 1;
  return { kind, from: plus(from, by * days), to: plus(to, by * days) };
}

/** Nothing can be bought tomorrow. */
export const hasLater = ({ to }: Period, now = new Date()) => to !== null && to < dayKey(now);

/** «Этот месяц», «Ноябрь», «7–13 декабря», «30 ноя – 13 дек», «28.12.25 – 03.01.26». */
export function periodName(period: Period, t: Strings, now = new Date()): string {
  const { kind, from, to } = period;
  if (!from || !to) return t.period.kinds.all;
  if (kind !== 'custom' && periodOf(kind, now).from === from) return t.period.current[kind];
  if (kind === 'month') return monthName(from, t, now);
  if (kind === 'year') return from.slice(0, 4);
  if (from === to && from === plus(dayKey(now), -1)) return t.yesterday;
  const [a, b] = [dateOf(from), dateOf(to)];
  const old = b.getFullYear() === now.getFullYear() ? null : b.getFullYear();
  if (from.slice(0, 7) === to.slice(0, 7)) {
    return t.period.inMonth(from === to ? `${a.getDate()}` : `${a.getDate()}–${b.getDate()}`, b.getMonth(), old);
  }
  if (old === null && a.getFullYear() === b.getFullYear()) {
    return `${t.period.shortDate(a.getDate(), a.getMonth())} – ${t.period.shortDate(b.getDate(), b.getMonth())}`;
  }
  const digits = (key: string) => `${key.slice(8)}.${key.slice(5, 7)}.${key.slice(2, 4)}`;
  return `${digits(from)} – ${digits(to)}`;
}
