import type { AbcReport, AbcRow } from '@/services/api/statisticsAbc';

/** Pure parts of PWA pages/StatisticsAbcPage.tsx: the columns, the cell texts, the search and the print caption. */
export type AbcMetricKey = 'quantity' | 'revenue' | 'profit';
export type AbcColumn = { metric: AbcMetricKey; field: 'value' | 'share' | 'class'; title: string; accessibleTitle?: string };

export const ABC_COLUMNS: readonly AbcColumn[] = [
  { metric: 'quantity', field: 'value', title: 'Продажи' },
  { metric: 'quantity', field: 'share', title: 'Продажи, %' },
  { metric: 'revenue', field: 'value', title: 'Выручка' },
  { metric: 'revenue', field: 'share', title: 'Выручка, %' },
  { metric: 'profit', field: 'value', title: 'Прибыль' },
  { metric: 'profit', field: 'share', title: 'Прибыль, %' },
  { metric: 'quantity', field: 'class', title: 'Продажи', accessibleTitle: 'Класс продаж' },
  { metric: 'revenue', field: 'class', title: 'Выручка', accessibleTitle: 'Класс выручки' },
  { metric: 'profit', field: 'class', title: 'Прибыль', accessibleTitle: 'Класс прибыли' },
];

export const ABC_PARTIAL_HINT = 'Часть себестоимости или налогов по продажам неизвестна';

const amount = (value: number) => value.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** The profit columns need cost access, which the server reports in access.costs. */
export function abcColumns(costs: boolean) {
  return costs ? ABC_COLUMNS : ABC_COLUMNS.filter(({ metric }) => metric !== 'profit');
}

export function abcCellText(row: AbcRow, { metric, field }: AbcColumn, pieceUnit: string) {
  const value = row[metric]?.[field];
  if (value == null) return '—';
  if (typeof value === 'string') return value;
  if (field === 'share') return amount(value) + '%';
  return `${amount(value)} ${metric === 'quantity' ? pieceUnit : 'с'}`;
}

export function abcIsPartial(row: AbcRow, column: AbcColumn) {
  return column.metric === 'profit' && column.field === 'value' && row.profit?.partial === true;
}

/** The rows matching the search by name; each keeps its position in the server's list. */
export function abcRows(rows: readonly AbcRow[], search: string) {
  const needle = search.trim().toLocaleLowerCase('ru-RU');
  return rows.flatMap((row, index) => row.name.toLocaleLowerCase('ru-RU').includes(needle) ? [{ row, position: index + 1 }] : []);
}

const MONTHS_SHORT = ['янв.', 'февр.', 'мар.', 'апр.', 'мая', 'июн.', 'июл.', 'авг.', 'сент.', 'окт.', 'нояб.', 'дек.'];
/** «6 дек. 2026 г.» (Intl ru-RU dateStyle medium, UTC) for a calendar day. */
export function mediumDay(value: string) {
  const [year, month, day] = value.slice(0, 10).split('-').map(Number);
  return Number.isFinite(year) && month >= 1 && month <= 12 ? `${day} ${MONTHS_SHORT[month - 1]} ${year} г.` : value;
}

/** PWA dateCaption: a range of days, or one day when the period starts and ends on it or has no start. */
export function abcDateCaption({ from, to }: AbcReport['range']) {
  return from && from !== to ? `${mediumDay(from)} — ${mediumDay(to)}` : mediumDay(to);
}

/** The printed caption: the period («Всё время» without a start), then the chosen waiter and category. */
export function abcPrintCaption(data: AbcReport, waiterId: string, categoryId: string, allTime: string) {
  return [data.range.from ? abcDateCaption(data.range) : allTime,
    data.filters.waiters.find(({ id }) => id === waiterId)?.name,
    data.filters.categories.find(({ id }) => id === categoryId)?.name].filter(Boolean).join(' · ');
}
