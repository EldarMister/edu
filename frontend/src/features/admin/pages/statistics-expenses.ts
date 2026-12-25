import type { StatisticsExpenses } from '../api';
import { VIZ, VIZ_OTHER } from './StatisticsCharts';

const SLOTS = VIZ.length - 1;

/** Spent groups with a colour each; the tail beyond the palette is one grey «Другие». */
export function expenseParts(groups: StatisticsExpenses['groups'], t: (text: string) => string) {
  const spent = groups.filter(({ amount }) => amount > 0);
  // One group over the limit needs no «Другие» for itself alone.
  const named = spent.length > VIZ.length ? spent.slice(0, SLOTS) : spent;
  const rest = spent.slice(named.length);
  return [
    ...named.map(({ name, amount }, index) => ({ name: t(name), value: amount, color: VIZ[index] as string })),
    ...(rest.length ? [{ name: t('Другие'), value: rest.reduce((sum, { amount }) => sum + amount, 0), color: VIZ_OTHER as string }] : []),
  ];
}

/** Categories most cafés post their expenses to; salaries and supplies have their own. */
export const USUAL_CATEGORIES = ['Аренда', 'Электричество', 'Вода и отопление', 'Интернет и связь', 'Хозтовары', 'Ремонт и оборудование', 'Реклама', 'Налоги и сборы'];
