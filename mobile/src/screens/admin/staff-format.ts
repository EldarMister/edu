import { warehouseDateTimeIso } from '@/utils/warehouseTiming';

/** Formatting helpers of PWA pages/StaffPage.tsx (Bishkek time, as on the web). */
const calendarDay = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Asia/Bishkek', day: '2-digit', month: '2-digit', year: 'numeric' });
const calendarTime = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Asia/Bishkek', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export const staffTime = (iso: string) => calendarTime.format(new Date(iso));
export const staffDate = (iso: string) => calendarDay.format(new Date(iso));

/** Always «N ч M мин». */
export function durationLabel(min: number) {
  return `${Math.floor(min / 60)} ч ${min % 60} мин`;
}

/** «09:00 — 18:00 (9 ч 0 мин)»; an open shift ends with «…» and «в смене». */
export function shiftLabel(row: { shiftStart: string | null; shiftEnd: string | null; durationMin: number | null; shiftOpen?: boolean },
  openLabel = 'в смене') {
  if (!row.shiftStart) return '—';
  const start = staffTime(row.shiftStart);
  const end = row.shiftEnd ? staffTime(row.shiftEnd) : '…';
  const tail = row.durationMin != null ? durationLabel(row.durationMin) : row.shiftOpen ? openLabel : '';
  return `${start} — ${end}${tail ? ` (${tail})` : ''}`;
}

export function shiftStatusLabel(status: 'active' | 'unclosed' | 'closed') {
  if (status === 'active') return 'В смене';
  if (status === 'unclosed') return 'Не закрыта';
  return 'Завершена';
}

/** PWA inventoryTimeIso: a Bishkek wall-clock «YYYY-MM-DDTHH:mm» as an instant, undefined when invalid. */
export function shiftTimeIso(value: string) {
  const [date = '', time = ''] = value.split('T');
  return warehouseDateTimeIso({ date, time });
}
