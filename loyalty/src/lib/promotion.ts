import type { Promotion } from '../api/types';
import { number, som } from './format.ts';
import type { Strings } from './strings';

/** «−15%», «−300 сом». */
export const promotionSize = ({ percent, amount }: Promotion) => `−${percent === null ? som(amount ?? 0) : `${number(percent)}%`}`;

/** 1 is Monday: [1, 2, 3, 5] → «пн–ср, пт». */
function daysOf(weekdays: number[], t: Strings): string {
  const runs: number[][] = [];
  for (const day of weekdays) {
    const run = runs.at(-1);
    if (run && run.at(-1) === day - 1) run.push(day); else runs.push([day]);
  }
  const name = (day: number) => t.weekdays[day % 7]!;
  return runs.map((run) => (run.length > 2 ? `${name(run[0]!)}–${name(run.at(-1)!)}` : run.map(name).join(', '))).join(', ');
}

/** What it is for and when it works, a line each. */
export function promotionTerms(p: Promotion, t: Strings, now = new Date()): string[] {
  const words = t.promotion;
  const what = [
    p.only.length ? words.only(p.only.join(', ')) : words.everything,
    p.except.length ? words.except(p.except.join(', ')) : null,
    p.minAmount > 0 ? words.from(som(p.minAmount)) : null,
    p.minQuantity > 1 ? words.fromDishes(p.minQuantity) : null,
  ];
  const [year, month, day] = (p.until ?? '').split('-').map(Number);
  const when = [
    p.birthday ? words.birthday : null,
    p.weekdays.length ? daysOf(p.weekdays, t) : null,
    p.hours ? `${p.hours.from}–${p.hours.to}` : null,
    // A year ahead is as good as always.
    year && year <= now.getFullYear() + 1 ? words.until(t.period.shortDate(day!, month! - 1), year === now.getFullYear() ? null : year) : null,
  ];
  return [what, when].map((parts) => parts.filter(Boolean).join(' · ')).filter(Boolean);
}
