import { ColumnCheckbox, ColumnPopover } from '../components/ColumnPopover';
import { IconExport, IconPrinter } from '@/features/admin/components/icons';
import { ToolButton } from '@/features/admin/components/ToolButton';
import { useState, type ReactNode } from 'react';
import { ColumnButton } from '../components/ColumnControl';
import { Link, useLocation } from 'react-router-dom';
import { useColumnPreference } from '@/hooks/useColumnPreference';
import { Select } from '@/components/Select';
import { usePermissions } from '@/hooks/usePermissions';
import { useT } from '@/lib/i18n';
import { exportCsv, printReport } from '@/lib/report-output';
import { usePageFilters } from './warehouse/workspace-route';
import type { StatisticsReports } from '../api';
import { WorkspaceHeaderActions, WorkspaceHeaderCount } from './WorkspaceHeader';
import { WorkspaceSearch } from './WorkspaceSearch';
import { STATISTICS_LABELS } from './statisticsViews';
import { groupProductSales, productSalesMetrics } from './product-sales-report';
import { PartialCostMark } from './warehouse/PartialCost';

export type StatisticsReportView = Exclude<keyof StatisticsReports, 'range'>;
type Row = Record<string, string | number | null>;
type Column = { key: string; label: string; format?: 'money' | 'date' | 'duration' | 'percent' };
type DisplayCell = { value: string; partial: boolean };
const cash = (key: string, label: string): Column => ({ key, label, format: 'money' });
const date = { key: 'date', label: 'Дата', format: 'date' } as const;
const orders = { key: 'orders', label: 'Чеки' };
const quantity = { key: 'quantity', label: 'Кол-во' };
const revenue = cash('revenue', 'Выручка');
const profit = cash('profit', 'Прибыль');
const cost = cash('cost', 'Себестоимость');
const foodCost = { key: 'foodCost', label: 'Фудкост', format: 'percent' } as const;
const markup = { key: 'markup', label: 'Наценка', format: 'percent' } as const;
const avgCheck = cash('avgCheck', 'Средний чек');
const methods = [cash('cash', 'Наличные'), cash('card', 'Карта'), cash('qr', 'QR-код'), cash('other', 'Другие оплаты')];

const columns: Record<StatisticsReportView, Column[]> = {
  sales: [date, orders, cash('paidAmount', 'Продажи до возвратов'), cash('refundedAmount', 'Возвраты'), revenue, cost, profit, avgCheck, cash('discount', 'Скидка')],
  products: [{ key: 'name', label: 'Товар' }, { key: 'category', label: 'Категория' }, { key: 'waiter', label: 'Официант' },
    quantity, cash('discount', 'Скидка'), revenue, cost, profit, foodCost,
    cash('averagePrice', 'Средняя цена продажи'), cash('averageCost', 'Средняя себестоимость'), markup],
  staff: [{ key: 'name', label: 'Официант' }, revenue, profit, orders, avgCheck,
    { key: 'avgSeconds', label: 'Среднее время', format: 'duration' }],
  categories: [{ key: 'name', label: 'Категория' }, quantity, cost, revenue, cash('tax', 'Сумма налога'), profit,
    foodCost],
  modifiers: [{ key: 'name', label: 'Модификатор' }, { key: 'set', label: 'Набор' }, quantity, revenue, cost, profit],
  payments: [date, orders, ...methods, cash('total', 'Всего')],
};
const firstColumn = { sales: 'date', products: 'name', staff: 'name', categories: 'name', modifiers: 'name', payments: 'date' };
const defaultSort = { sales: 'date', products: 'quantity', staff: 'name', categories: 'revenue', modifiers: 'quantity', payments: 'date' };
const rateColumns = ['averagePrice', 'averageCost', 'foodCost', 'markup'] as const;
const optionalProductColumns = 'averagePrice,averageCost,markup';
const protectedColumns = new Set(['cost', 'profit', 'foodCost', 'averageCost', 'markup']);
const number = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 });
const percent = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const currency = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const shortDate = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

function matchesDish(productKey: string, dishId: string) {
  // Product keys start with the menu ID, followed by the name snapshot and category.
  return productKey.startsWith('[' + JSON.stringify(dishId) + ',');
}

function formatValue(value: Row[string], format?: Column['format']) {
  if (value == null) return '—';
  if (typeof value === 'string') return format === 'date' ? shortDate.format(new Date(value + 'T00:00:00Z')) : value;
  if (format === 'money') return currency.format(value) + ' с';
  if (format === 'percent') return percent.format(value) + '%';
  if (format === 'duration') return duration(value);
  return number.format(value);
}

/** «4 мин 46 сек», «14 ч 10 мин» instead of a raw count of seconds. */
function duration(seconds: number) {
  const total = Math.max(0, Math.round(seconds));
  const hours = Math.floor(total / 3600), minutes = Math.floor(total % 3600 / 60), rest = total % 60;
  if (hours) return minutes ? `${hours} ч ${minutes} мин` : `${hours} ч`;
  if (minutes) return rest ? `${minutes} мин ${rest} сек` : `${minutes} мин`;
  return `${rest} сек`;
}

function sum(rows: Row[], key: string) {
  return rows.reduce((total, row) => total + (typeof row[key] === 'number' ? row[key] : 0), 0);
}

const numeric = (value: Row[string]) => typeof value === 'number' ? value : 0;

/** Like Poster, stock without a confirmed price counts in the totals at its last known price. */
function knownTotal(rows: Row[], key: string) {
  if (key === 'cost') return rows.reduce((total, row) => total + (typeof row.cost === 'number' ? row.cost : numeric(row.partialCost)), 0);
  if (key !== 'profit') return sum(rows, key);
  return rows.reduce((total, row) => total + (typeof row.profit === 'number' ? row.profit
    : typeof row.partialProfit === 'number' ? row.partialProfit : numeric(row.revenue) - numeric(row.tax)), 0);
}

function totalFor(rows: Row[], column: Column) {
  const { key, format } = column;
  if (key === 'avgSeconds') {
    // The average time of all receipts: each waiter's average weighted by their receipts.
    const timed = rows.filter((row) => typeof row.avgSeconds === 'number' && numeric(row.orders) > 0);
    const orders = sum(timed, 'orders');
    return orders ? timed.reduce((total, row) => total + numeric(row.avgSeconds) * numeric(row.orders), 0) / orders : null;
  }
  if (format === 'date' || format === 'duration' || ['name', 'category', 'waiter', 'set'].includes(key)) return null;
  if (key === 'avgCheck') {
    const checks = sum(rows, 'orders');
    return checks ? sum(rows, 'revenue') / checks : 0;
  }
  const rate = rateColumns.find((column) => column === key);
  if (rate) return productSalesMetrics({ quantity: sum(rows, 'quantity'), revenue: sum(rows, 'revenue'),
    cost: knownTotal(rows, 'cost'), profit: knownTotal(rows, 'profit'),
  })[rate];
  // A row whose cost is only partly known still has a figure to add up.
  const partial = key === 'cost' ? 'partialCost' : key === 'profit' ? 'partialProfit' : null;
  return rows.length && rows.every((row) => row[key] == null && (!partial || row[partial] == null)) ? null : knownTotal(rows, key);
}

function detailCell(row: Row, { key, format }: Column): DisplayCell {
  if (key === 'profit' && row.profit == null && typeof row.partialProfit === 'number') {
    return { value: formatValue(row.partialProfit, format), partial: true };
  }
  if (key === 'cost' && row.cost == null && typeof row.partialCost === 'number') {
    return { value: formatValue(row.partialCost, format), partial: true };
  }
  return { value: formatValue(row[key], format), partial: false };
}

function choices(rows: Row[], key: string, label: string, all: string) {
  const values = new Map<string, string>();
  for (const row of rows) values.set(String(row[key]), String(row[label]));
  return [{ value: '', label: all }, ...Array.from(values, ([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label, 'ru'))];
}

export function StatisticsReport({ report, data, before }: { report: StatisticsReportView; data: StatisticsReports; before?: ReactNode }) {
  const t = useT();
  const { pathname } = useLocation();
  const { canAction, canSection } = usePermissions();
  const seeCosts = canSection('warehouse') && canAction('warehouseCosts') && canAction('warehouseReports');
  const [columnAnchor, setColumnAnchor] = useState<HTMLButtonElement | null>(null);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [employee, setEmployee] = useState('');
  const [payment, setPayment] = useState('');
  const [{ statsProductId, statsProductName }, updateRouteFilters] = usePageFilters({ statsProductId: '', statsProductName: '' });
  const focusedProduct = report === 'products' ? statsProductId : '';
  const [productBreakdown, setProductBreakdown] = useColumnPreference('statistics-products-breakdown');
  const grouping = productBreakdown.split(',').filter(Boolean);
  const showVariants = grouping.includes('variants');
  const showWaiters = grouping.includes('waiters');
  function setGrouping(key: 'variants' | 'waiters', checked: boolean) {
    setProductBreakdown((checked ? [...grouping, key] : grouping.filter((entry) => entry !== key)).join(','));
  }
  const defaultHiddenColumns = report === 'products' ? optionalProductColumns : '';
  const [hiddenColumns, setHiddenColumns] = useColumnPreference(`statistics-${report}`, defaultHiddenColumns);
  const hidden = hiddenColumns.split(',').filter(Boolean);
  const [sort, setSort] = useState({ key: defaultSort[report], ascending: report === 'staff' });
  const [printBlocked, setPrintBlocked] = useState(false);
  const title = t(STATISTICS_LABELS[report]);
  // A category with nothing sold in the period is an empty line, as Poster leaves it out.
  const source: Row[] = report === 'categories' ? data.categories.filter((row) => row.quantity || row.revenue || row.cost).map((row) => ({
    ...row, foodCost: row.cost != null && row.revenue > 0 ? 100 * row.cost / row.revenue : null,
  })) : data[report] ?? [];
  const allColumns = columns[report].filter(({ key }) => {
    if (protectedColumns.has(key)) return seeCosts;
    if (report === 'products' && key === 'waiter') return showWaiters || !!employee;
    if (report !== 'payments') return true;
    if (payment) return key === 'date' || key === payment;
    return key !== 'other' || source.some((row) => row.other !== 0);
  });
  const visible = allColumns.filter(({ key }) => !hidden.includes(key));
  const effectiveSort = visible.some(({ key }) => key === sort.key) ? sort : { key: defaultSort[report], ascending: false };
  const text = search.trim().toLocaleLowerCase('ru');
  const matchesFilters = (row: Row) => {
    if (category && row[report === 'categories' ? 'id' : 'categoryId'] !== category) return false;
    if (employee && row[report === 'staff' ? 'id' : 'waiterId'] !== employee) return false;
    if (payment && !row[payment]) return false;
    return !text || ['name', 'category', 'waiter', 'set'].some((key) => String(row[key] ?? '').toLocaleLowerCase('ru').includes(text));
  };
  const filtered: Row[] = report === 'products' ? groupProductSales(data.products.filter((row) =>
    (!focusedProduct || matchesDish(row.productKey, focusedProduct)) && matchesFilters(row)), showVariants, showWaiters)
    : source.filter(matchesFilters);
  const rows = filtered.sort((a, b) => {
    const left = a[effectiveSort.key], right = b[effectiveSort.key];
    if (left == null || right == null) return left == null ? (right == null ? 0 : 1) : -1;
    const difference = typeof left === 'number' && typeof right === 'number' ? left - right : String(left).localeCompare(String(right), 'ru');
    return effectiveSort.ascending ? difference : -difference;
  });
  const displayedRows = rows.map((row) => visible.map((column) => detailCell(row, column)));
  // The totals include lines without a confirmed cost, so the cost figures there are marked like those lines.
  const partialTotals = rows.some((row) => row.profit === null && numeric(row.revenue) > 0);
  const totals = visible.map((column, index): DisplayCell => {
    if (index === 0) return { value: t('Итого'), partial: false };
    const value = formatValue(totalFor(rows, column), column.format);
    if (value === '—' && column.format !== 'money' && column.format !== 'percent') {
      return { value: '', partial: false };
    }
    return { value, partial: partialTotals && value !== '—' && protectedColumns.has(column.key) && column.key !== 'averageCost' };
  });
  const hasPartial = totals.some(({ partial }) => partial) || displayedRows.some((row) => row.some(({ partial }) => partial));
  const partialCostHint = t('У части товара нет подтверждённой цены: он посчитан по последней известной');
  const partialCostNote = '* ' + partialCostHint;
  const headings = visible.map(({ label }) => t(label));
  const outputRows = () => [...displayedRows, totals].map((row) =>
    row.map(({ value, partial }) => partial ? value + '*' : value));
  const rangeDate = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeZone: 'Asia/Bishkek' });
  const caption = data.range.from
    ? rangeDate.format(new Date(data.range.from)) + ' — ' + rangeDate.format(new Date(Date.parse(data.range.to) - 1))
    : t('Всё время');
  const showSearch = report === 'products' || report === 'categories' || report === 'modifiers' || report === 'staff';
  const linkPaidChecks = (report === 'sales' || report === 'payments') && canSection('orders');

  function displayCell({ value, partial }: DisplayCell) {
    return partial ? <PartialCostMark hint={partialCostHint}>{value}</PartialCostMark> : value;
  }

  function renderCell(row: Row, key: string, cell: DisplayCell) {
    const { value } = cell;
    if (!linkPaidChecks || typeof row.date !== 'string') return displayCell(cell);
    if (key !== 'date' && (report !== 'payments' || !row[key])) return value;
    const methodKey = key === 'date' ? payment : key;
    const method = methods.find((entry) => entry.key === methodKey && entry.key !== 'other');
    if (methodKey && !method) return value;
    const search = new URLSearchParams({ section: 'orders', ordersTab: 'paid', ordersDateField: 'closed',
      ordersPeriod: 'custom', ordersFrom: row.date, ordersTo: row.date });
    if (method) search.set('ordersPaymentMethod', method.key);
    const label = [t('Закрытые чеки'), formatValue(row.date, 'date')];
    if (method) label.push(t(method.label));
    if (key !== 'date') label.push(value);
    return <Link className="font-medium text-primary hover:underline" to={{ pathname, search: search.toString() }}
      aria-label={label.join(' · ')}>{value}</Link>;
  }

  return <>
    <WorkspaceHeaderCount count={rows.length} />
    <WorkspaceHeaderActions>
      {report !== 'payments' && <>
        <ColumnButton expanded={!!columnAnchor} onClick={(event) => setColumnAnchor(columnAnchor ? null : event.currentTarget)} />
        {columnAnchor && <ColumnPopover anchor={columnAnchor} onClose={() => setColumnAnchor(null)} onReset={() => {
          setHiddenColumns(defaultHiddenColumns);
          if (report === 'products') setProductBreakdown('');
        }}>
          {report === 'products' && <div className="mb-1 border-b border-border pb-1">
            <ColumnCheckbox checked={showVariants} onChange={(checked) => setGrouping('variants', checked)}>
              {t('Варианты отдельными строками')}
            </ColumnCheckbox>
            <ColumnCheckbox checked={showWaiters} onChange={(checked) => setGrouping('waiters', checked)}>
              {t('Официанты отдельными строками')}
            </ColumnCheckbox>
          </div>}
          {allColumns.map(({ key, label }) => (
            <ColumnCheckbox key={key} checked={!hidden.includes(key)} disabled={key === firstColumn[report]}
              onChange={(checked) => setHiddenColumns((checked ? hidden.filter((entry) => entry !== key) : [...hidden, key]).join(','))}>
              {t(label)}
            </ColumnCheckbox>
          ))}
        </ColumnPopover>}
      </>}
      {canAction('exportReports') && <ToolButton icon={<IconExport aria-hidden="true" />} label={t('Экспорт CSV')} disabled={!rows.length}
        onClick={() => exportCsv(title, headings, outputRows())} />}
      <ToolButton icon={<IconPrinter aria-hidden="true" />} label={t('Печать')} disabled={!rows.length}
        onClick={() => setPrintBlocked(!printReport(title, caption, headings, outputRows(),
          hasPartial ? { title: t('Себестоимость'), text: partialCostNote } : undefined))} />
    </WorkspaceHeaderActions>
    {printBlocked && <p role="alert" className="text-sm text-danger">{t('Разрешите всплывающие окна и повторите печать.')}</p>}
    <div className="poster-report-surface">
      {before}
      {(showSearch || report === 'payments') && <div className="poster-toolbar">
        {showSearch && <WorkspaceSearch className="[&_.input]:pl-8 [&_.input]:pr-8" value={search} onChange={setSearch}
          label={t('Быстрый поиск')} placeholder={t('Быстрый поиск')} />}
        {(report === 'products' || report === 'categories') && <Select className="h-9 rounded-lg text-sm" ariaLabel={t('Категории')} value={category} onChange={setCategory}
          options={choices(source, report === 'products' ? 'categoryId' : 'id', report === 'products' ? 'category' : 'name', t('Все категории'))} />}
        {(report === 'products' || report === 'staff') && <Select className="h-9 rounded-lg text-sm" ariaLabel={t('Официант')} value={employee} onChange={setEmployee}
          options={choices(source, report === 'products' ? 'waiterId' : 'id', report === 'products' ? 'waiter' : 'name', t('Все сотрудники'))} />}
        {report === 'payments' && <Select className="h-9 rounded-lg text-sm" ariaLabel={t('Оплаты')} value={payment} onChange={setPayment}
          options={[{ value: '', label: t('Все оплаты') }, ...methods.filter(({ key }) => key !== 'other' || source.some((row) => row.other !== 0))
            .map(({ key, label }) => ({ value: key, label: t(label) }))]} />}
        {focusedProduct && statsProductName && <span className="text-sm font-medium text-text-secondary">{statsProductName}</span>}
        {(search || category || employee || payment || focusedProduct) && <button type="button" className="px-2 text-sm text-primary"
          onClick={() => {
            setSearch(''); setCategory(''); setEmployee(''); setPayment('');
            if (focusedProduct) updateRouteFilters({ statsProductId: '', statsProductName: '' });
          }}>{t('Сбросить всё')}</button>}
      </div>}
      <div className="overflow-x-auto" role="region" aria-label={title} tabIndex={0}>
        <table className="poster-table poster-register-table w-full whitespace-nowrap text-sm">
          <thead><tr>
            {visible.map(({ key, label, format }) => <th key={key} scope="col" className={
              (format === 'money' || format === 'duration' || format === 'percent' || key === 'quantity' || key === 'orders' ? 'text-right' : 'text-left')}
              aria-sort={effectiveSort.key === key ? (effectiveSort.ascending ? 'ascending' : 'descending') : undefined}>
              <button type="button" className="hover:text-primary" onClick={() => setSort({ key, ascending: effectiveSort.key === key ? !effectiveSort.ascending : true })}>
                {t(label)}{effectiveSort.key === key ? (effectiveSort.ascending ? ' ↑' : ' ↓') : ''}
              </button>
            </th>)}
          </tr></thead>
          <tbody>
            {rows.map((row, index) => <tr key={String(row.date ?? row.id) + ':' + index} className="hover:bg-background">
              {visible.map(({ key, format }, columnIndex) => <td key={key} className={'text-text-primary ' +
                (typeof row[key] === 'number' || format && format !== 'date' ? 'text-right tabular-nums' : 'text-left')}>
                {renderCell(row, key, displayedRows[index][columnIndex])}
              </td>)}
            </tr>)}
            {!rows.length && <tr><td colSpan={visible.length} className="p-8 text-center text-text-muted">{t('Нет данных за период')}</td></tr>}
          </tbody>
          {!!rows.length && <tfoot className="font-semibold text-text-primary"><tr>
            {totals.map((cell, index) => <td key={visible[index].key} className={'px-4 ' + (index ? 'text-right tabular-nums' : 'text-left')}>
              {displayCell(cell)}
            </td>)}
          </tr></tfoot>}
        </table>
      </div>
      {report === 'modifiers' && seeCosts && rows.length > 0 && <p className="px-4 pb-3 pt-2 text-xs text-text-muted">
        {t('У замены посчитан весь новый ингредиент. Сэкономленный ингредиент блюда здесь не вычитается.')}</p>}
      {hasPartial && <p className="px-4 pb-3 pt-2 text-xs text-text-muted">{partialCostNote}</p>}
    </div>
  </>;
}
