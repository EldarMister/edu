export const STATISTICS_LABELS = {
  overview: 'Обзор',
  sales: 'Продажи',
  staff: 'Сотрудники',
  categories: 'Категории',
  products: 'Товары',
  abc: 'ABC-анализ',
  payments: 'Оплаты',
  taxes: 'Налоги',
} as const;

export type StatisticsView = keyof typeof STATISTICS_LABELS;

/** As in Poster every report is its own menu item: no tabs inside a report page. */
export const STATISTICS_NAV = (Object.keys(STATISTICS_LABELS) as StatisticsView[])
  .map((key) => ({ key, label: STATISTICS_LABELS[key] }));

export function statisticsView(value: string | null): StatisticsView {
  return Object.keys(STATISTICS_LABELS).find((key): key is StatisticsView => key === value) ?? 'overview';
}
