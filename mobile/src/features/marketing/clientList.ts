// The rules of PWA features/admin/pages/marketing/ClientsPage.tsx: the columns, the filters and the sorting of the list.
import { financeMoney } from '@/features/finance/format';
import type { Client, ClientGroup } from '@/services/api/loyalty';
import { cardText, percentText } from './loyaltyValues';

const DAY = 86_400_000;
const dayFormat = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Asia/Bishkek', dateStyle: 'short' });
export const dayText = (value: string | null) => value ? dayFormat.format(new Date(value)) : '—';

export type ClientRow = Client & { group: string; percent: number };
/** The clients with the name and the percent of their group. */
export function withGroups(clients: Client[], groups: ClientGroup[]): ClientRow[] {
  const byId = new Map(groups.map((group) => [group.id, group]));
  return clients.map((client) => ({ ...client, group: byId.get(client.groupId)?.name ?? '—', percent: byId.get(client.groupId)?.percent ?? 0 }));
}

export type Visit = '' | '30' | 'lost30' | 'lost90' | 'never';
export const VISITS: { value: Exclude<Visit, ''>; label: string }[] = [
  { value: '30', label: 'Были за 30 дней' }, { value: 'lost30', label: 'Не были больше 30 дней' },
  { value: 'lost90', label: 'Не были больше 90 дней' }, { value: 'never', label: 'Ещё не покупали' },
];
function visited(client: Client, filter: Visit, now: number) {
  if (!filter) return true;
  if (filter === 'never') return !client.lastVisitAt;
  if (!client.lastVisitAt) return false;
  const days = (now - +new Date(client.lastVisitAt)) / DAY;
  return filter === '30' ? days <= 30 : days > (filter === 'lost30' ? 30 : 90);
}

/** What a column holds: `value` sorts the list and goes to the export, `text` is shown and printed. */
export const COLUMNS: { key: string; label: string; width: number; numeric?: boolean; value: (row: ClientRow) => string | number;
  text?: (row: ClientRow) => string }[] = [
  { key: 'name', label: 'ФИО', width: 230, value: (row) => row.name },
  { key: 'card', label: 'Номер карты', width: 130, value: (row) => row.cardNumber ?? '', text: (row) => cardText(row.cardNumber) },
  { key: 'group', label: 'Группа', width: 160, value: (row) => row.group },
  { key: 'percent', label: '%', width: 80, numeric: true, value: (row) => row.percent, text: (row) => percentText(row.percent) },
  { key: 'balance', label: 'Бонусы', width: 120, numeric: true, value: (row) => row.balance, text: (row) => financeMoney(row.balance) },
  { key: 'total', label: 'Сумма покупок', width: 140, numeric: true, value: (row) => row.totalPaid, text: (row) => financeMoney(row.totalPaid) },
  { key: 'checks', label: 'Чеков', width: 90, numeric: true, value: (row) => row.checks, text: (row) => String(row.checks) },
  { key: 'visit', label: 'Последний визит', width: 140, value: (row) => row.lastVisitAt ?? '', text: (row) => dayText(row.lastVisitAt) },
  { key: 'created', label: 'Дата добавления', width: 140, value: (row) => row.createdAt, text: (row) => dayText(row.createdAt) },
  { key: 'birthday', label: 'День рождения', width: 140, value: (row) => row.birthday ?? '',
    text: (row) => row.birthday?.split('-').reverse().join('.') ?? '—' },
  { key: 'comment', label: 'Комментарий', width: 200, value: (row) => row.comment ?? '' },
];
export const DEFAULT_COLUMNS = ['name', 'card', 'group', 'percent', 'balance', 'total'];
export const COLUMN_KEYS = COLUMNS.map(({ key }) => key);
export const shownText = (column: typeof COLUMNS[number], row: ClientRow) => column.text?.(row) ?? String(column.value(row));

export type ClientFilters = { search: string; groups: string[]; source: '' | 'app' | 'cafe'; visit: Visit; bonus: '' | 'yes' | 'no' };
export const NO_FILTERS: ClientFilters = { search: '', groups: [], source: '', visit: '', bonus: '' };
export type ClientSort = { key: string; ascending: boolean };
/** Figures and dates are looked at from the largest and the latest. */
export function nextSort(sort: ClientSort, key: string): ClientSort {
  if (sort.key === key) return { key, ascending: !sort.ascending };
  return { key, ascending: !(COLUMNS.find((column) => column.key === key)?.numeric || key === 'visit' || key === 'created') };
}

/** The clients on the page (without the trash), sorted by the chosen column. */
export function shownClients(all: ClientRow[], filters: ClientFilters, sort: ClientSort, now = Date.now()) {
  const text = filters.search.trim().toLocaleLowerCase('ru');
  const digits = text.replace(/\D/g, '').replace(/^0/, '');
  const column = COLUMNS.find(({ key }) => key === sort.key) ?? COLUMNS[0];
  return all.filter((row) => !row.archived
    && (!text || row.name.toLocaleLowerCase('ru').includes(text) || (digits.length > 2 && !!row.cardNumber?.includes(digits)))
    && (!filters.groups.length || filters.groups.includes(row.groupId))
    && (!filters.source || row.fromApp === (filters.source === 'app'))
    && (!filters.bonus || row.balance > 0 === (filters.bonus === 'yes'))
    && visited(row, filters.visit, now))
    .sort((a, b) => {
      const [left, right] = [column.value(a), column.value(b)];
      const order = typeof left === 'number' && typeof right === 'number' ? left - right : String(left).localeCompare(String(right), 'ru');
      return (sort.ascending ? order : -order) || a.name.localeCompare(b.name, 'ru');
    });
}
export const sumOf = (rows: ClientRow[], key: 'balance' | 'totalPaid' | 'checks') =>
  Math.round(rows.reduce((total, row) => total + row[key], 0) * 100) / 100;

/** The Excel sheet: figures as numbers, dates as they are shown, an empty cell for none. */
export function clientSheet(rows: ClientRow[], columns: typeof COLUMNS) {
  return {
    columns: columns.map(({ label, numeric, width }) => ({ label, width: Math.round(width / 7), format: numeric ? '# ##0.##' : undefined })),
    rows: rows.map((row) => columns.map((column) => ['visit', 'created', 'birthday'].includes(column.key)
      ? shownText(column, row).replace('—', '') : column.value(row))),
  };
}
