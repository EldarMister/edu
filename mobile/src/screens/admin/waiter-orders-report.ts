import type { WaiterOrdersReportItem, WaiterOrdersReportResponse } from '@/services/api/admin';
import { displayOrderNumber, money } from '@/utils/format';

/** Pure parts of PWA pages/WaiterOrdersReport.tsx: columns, totals and CSV/print output. */
export const WAITER_REPORT_COLUMNS = ['dishName', 'orderNumber', 'waiterName', 'orderedAt', 'paidAt', 'tableNumber',
  'categoryName', 'quantity', 'unitPrice', 'amount'] as const;
export type WaiterReportColumn = typeof WAITER_REPORT_COLUMNS[number];
export const WAITER_REPORT_LABELS: Record<WaiterReportColumn, string> = {
  dishName: 'Блюдо',
  orderNumber: '№ заказа',
  waiterName: 'Сотрудник',
  orderedAt: 'Время заказа',
  paidAt: 'Время оплаты',
  tableNumber: 'Стол',
  categoryName: 'Категория',
  quantity: 'Кол-во',
  unitPrice: 'Цена',
  amount: 'Сумма',
};

export type DishTotal = { name: string; quantity: number; amount: number };
export type CategoryTotal = DishTotal & { dishes: DishTotal[] };

const reportDateTime = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Asia/Bishkek', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
});

/** Saved column order from older builds used «servedAt»; the dev report shows the payment time instead. */
export function resolveWaiterReportColumns(saved: readonly string[]) {
  const known = saved.map((key) => key === 'servedAt' ? 'paidAt' : key)
    .filter((key): key is WaiterReportColumn => (WAITER_REPORT_COLUMNS as readonly string[]).includes(key));
  const unique = [...new Set(known)];
  return unique.length ? unique : [...WAITER_REPORT_COLUMNS];
}

export function waiterReportValue(row: WaiterOrdersReportItem, key: WaiterReportColumn): string | number {
  if (key === 'orderedAt' || key === 'paidAt') return row[key] ? reportDateTime.format(new Date(row[key])) : '—';
  if (key === 'unitPrice' || key === 'amount') return money(row[key]);
  if (key === 'orderNumber') return displayOrderNumber(row[key]);
  return row[key] ?? '';
}

export function waiterReportCategories(rows: readonly WaiterOrdersReportItem[]): CategoryTotal[] {
  const categories = new Map<string, DishTotal & { dishes: Map<string, DishTotal> }>();
  for (const row of rows) {
    let category = categories.get(row.categoryName);
    if (!category) {
      category = { name: row.categoryName, quantity: 0, amount: 0, dishes: new Map() };
      categories.set(row.categoryName, category);
    }
    category.quantity += row.quantity;
    category.amount += row.amount;
    const dish = category.dishes.get(row.dishName) ?? { name: row.dishName, quantity: 0, amount: 0 };
    dish.quantity += row.quantity;
    dish.amount += row.amount;
    category.dishes.set(row.dishName, dish);
  }
  const byQuantity = (left: DishTotal, right: DishTotal) => right.quantity - left.quantity || right.amount - left.amount;
  return [...categories.values()]
    .map(({ name, quantity, amount, dishes }) => ({ name, quantity, amount, dishes: [...dishes.values()].sort(byQuantity) }))
    .sort(byQuantity);
}

/** Headings and rows for «Экспорт CSV» / «Печать», including the «Итого» row. */
export function waiterReportOutput({ view, columns, rows, categories, summary, format }: {
  view: 'orders' | 'dishes';
  columns: WaiterReportColumn[];
  rows: readonly WaiterOrdersReportItem[];
  categories: readonly CategoryTotal[];
  summary: WaiterOrdersReportResponse['summary'];
  format: 'print' | 'csv';
}) {
  const renderAmount = format === 'print' ? money : (amount: number) => amount.toFixed(2).replace('.', ',');
  const renderQuantity = (quantity: number) => String(quantity).replace('.', ',');
  const headings = view === 'orders' ? columns.map((key) => WAITER_REPORT_LABELS[key]) : ['Категория', 'Блюдо', 'Кол-во', 'Сумма'];
  const body = view === 'orders'
    ? rows.map((row) => columns.map((key) => {
      if (key === 'amount' || key === 'unitPrice') return renderAmount(row[key]);
      if (key === 'quantity') return renderQuantity(row.quantity);
      return String(waiterReportValue(row, key));
    }))
    : categories.flatMap((category) => category.dishes.map((dish) => [
      category.name, dish.name, renderQuantity(dish.quantity), renderAmount(dish.amount),
    ]));
  if (view === 'orders') {
    const quantity = rows.reduce((sum, row) => sum + row.quantity, 0);
    const amount = rows.reduce((sum, row) => sum + row.amount, 0);
    body.push(columns.map((key) => key === 'dishName' ? 'Итого' : key === 'quantity' ? renderQuantity(quantity)
      : key === 'amount' ? renderAmount(amount) : ''));
  } else {
    body.push(['Итого', '', renderQuantity(summary.dishesCount), renderAmount(summary.amount)]);
  }
  return { headings, rows: body };
}

/** PWA lib/report-output exportCsv: «;» separated, formula-like cells are prefixed with an apostrophe. */
export function reportCsv(headings: string[], rows: string[][]) {
  return [headings, ...rows].map((row) => row.map((value) => {
    const isNegativeNumber = /^-\d+(?:[   ]\d{3})*(?:[.,]\d+)?(?: с|%| сек\.)?$/.test(value);
    const safe = /^\s*[=+@-]/.test(value) && !isNegativeNumber ? "'" + value : value;
    return '"' + safe.replace(/"/g, '""') + '"';
  }).join(';')).join('\r\n');
}
