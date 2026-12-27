import type { StatisticsExpenses } from '@/services/api/admin';
import { warehouseLocalTime } from '@/utils/warehouseTiming';
import { overviewDay } from './statisticsOverview';

/** Pure parts of PWA statistics-expenses.ts and StatisticsExpensesPage. */

type Groups = StatisticsExpenses['groups'];

/** Spent groups with a colour each; the tail beyond the palette is one grey «Другие». */
export function expenseParts(groups: Groups, t: (text: string) => string, { viz, other }: { viz: readonly string[]; other: string }) {
  const spent = groups.filter(({ amount }) => amount > 0);
  // One group over the limit needs no «Другие» for itself alone.
  const named = spent.length > viz.length ? spent.slice(0, viz.length - 1) : spent;
  const rest = spent.slice(named.length);
  return [
    ...named.map(({ name, amount }, index) => ({ name: t(name), value: amount, color: viz[index] })),
    ...(rest.length ? [{ name: t('Другие'), value: rest.reduce((sum, { amount }) => sum + amount, 0), color: other }] : []),
  ];
}

/** Categories most cafés post their expenses to; salaries and supplies have their own. */
export const USUAL_CATEGORIES = ['Аренда', 'Электричество', 'Вода и отопление', 'Интернет и связь', 'Хозтовары', 'Ремонт и оборудование', 'Реклама', 'Налоги и сборы'];

/** «12,5%», or a dash when there is nothing to take a share of. */
export const expenseShare = (value: number, whole: number) => whole > 0
  ? (value / whole * 100).toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + '%' : '—';

/** «25 дек. 2026»: the café's day of a payment. */
export function operationDate(instant: string) {
  const { date } = warehouseLocalTime(instant);
  return date ? `${overviewDay(date)} ${date.slice(0, 4)}` : '';
}

/** Every group brings its newest payments, so the newest of all are among them. */
export function latestExpenses(groups: Groups, count: number) {
  return groups.flatMap((group) => group.operations.map((entry) => ({ ...entry, group: group.name })))
    .sort((left, right) => right.occurredAt.localeCompare(left.occurredAt)).slice(0, count);
}
