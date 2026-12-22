import type { Strings } from './strings';

const NBSP = '\u00A0';

/** 12450.5 → «12 450,5». */
export function number(value: number): string {
  const [whole, part] = String(Math.round(Math.abs(value) * 100) / 100).split('.');
  return `${value < 0 ? '−' : ''}${whole!.replace(/\B(?=(\d{3})+$)/g, NBSP)}${part ? `,${part}` : ''}`;
}

export const som = (value: number) => `${number(value)}${NBSP}сом`;
export const signed = (value: number) => `${value > 0 ? '+' : ''}${number(value)}${NBSP}сом`;

const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** «Сегодня», «Вчера», «вс, 13 декабря», «пт, 14 ноября 2025». */
export function day(iso: string, t: Strings, now = new Date()): string {
  const d = new Date(iso);
  const ago = Math.round((dayStart(now) - dayStart(d)) / 86_400_000);
  if (ago === 0) return t.today;
  if (ago === 1) return t.yesterday;
  return t.date(t.weekdays[d.getDay()]!, d.getDate(), d.getMonth(), d.getFullYear() === now.getFullYear() ? null : d.getFullYear());
}

/** «2026-12»: the month in the phone's time zone. */
export const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

export function shiftMonth(key: string, by: number): string {
  const [year, month] = key.split('-').map(Number);
  return monthKey(new Date(year!, month! - 1 + by, 1));
}

/** «Декабрь», «Ноябрь 2025». */
export function monthName(key: string, t: Strings, now = new Date()): string {
  const [year, month] = key.split('-').map(Number);
  return `${t.months[month! - 1]}${year === now.getFullYear() ? '' : ` ${year}`}`;
}

export function time(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
