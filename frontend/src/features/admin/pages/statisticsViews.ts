export const STATISTICS_LABELS = {
  overview: 'Обзор',
  sales: 'Продажи',
  expenses: 'Расходы',
  staff: 'Сотрудники',
  categories: 'Категории',
  products: 'Товары',
  modifiers: 'Модификаторы',
  abc: 'ABC-анализ',
  payments: 'Оплаты',
  taxes: 'Налоги',
} as const;

export type StatisticsView = keyof typeof STATISTICS_LABELS;

const statisticsOrder = ['overview', 'sales', 'expenses', 'staff', 'categories', 'products', 'modifiers', 'abc', 'payments', 'taxes'] as const;

/** As in Poster every report is its own menu item: no tabs inside a report page. */
export const STATISTICS_NAV = statisticsOrder.filter((key): key is StatisticsView => key in STATISTICS_LABELS)
  .map((key) => ({ key, label: STATISTICS_LABELS[key] }));

export function statisticsView(value: string | null): StatisticsView {
  return Object.keys(STATISTICS_LABELS).find((key): key is StatisticsView => key === value) ?? 'overview';
}
