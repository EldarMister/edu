import { useColumnPreference } from '@/hooks/useColumnPreference';
import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import * as Print from 'expo-print';
import { useNavigation } from '@react-navigation/native';
import { ScrollView, View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { Select } from '@/components/Select';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { STATISTICS_LABELS, type StatisticsView } from '@/navigation/adminWorkspaceNavigation';
import type { StatisticsReports } from '@/services/api/admin';
import { colors, radius, spacing } from '@/theme';
import { RecordCard, RecordMetric, RecordSort, recordText, useRecordCards } from './RecordCards';
import { waitForNativePrintReturn } from './nativePrintLifecycle';
import { shareCsvText } from './print';
import { ColumnCheckbox, ColumnMenu } from './ColumnPopover';
import { ToolButton, WorkspaceHeaderActions, WorkspaceHeaderCount } from './WorkspaceHeader';
import { PartialCostText } from './MenuWorkspaceUi';
import { groupProductSales, productSalesMetrics } from './productSalesReport';

/** Port of PWA pages/StatisticsReport.tsx: one report table with search, filters, columns, totals, CSV and print. */
type ReportView = Exclude<StatisticsView, 'overview' | 'taxes' | 'abc' | 'receipts'>;
type Cell = string | number | null | undefined;
type Row = Record<string, Cell>;
type Column = { key: string; label: string; format?: 'money' | 'date' | 'duration' | 'percent'; width: number };
/** A cell as shown: its text and whether its cost is only partly known (marked with *). */
type DisplayCell = { value: string; partial: boolean };
const cash = (key: string, label: string, width = 128): Column => ({ key, label, format: 'money', width });
const date: Column = { key: 'date', label: 'Дата', format: 'date', width: 140 };
const orders: Column = { key: 'orders', label: 'Чеки', width: 86 };
const quantity: Column = { key: 'quantity', label: 'Кол-во', width: 96 };
const revenue = cash('revenue', 'Выручка');
const profit = cash('profit', 'Прибыль');
const cost = cash('cost', 'Себестоимость', 140);
const foodCost: Column = { key: 'foodCost', label: 'Фудкост', format: 'percent', width: 100 };
const markup: Column = { key: 'markup', label: 'Наценка', format: 'percent', width: 100 };
const avgCheck = cash('avgCheck', 'Средний чек');
const methods = [cash('cash', 'Наличные'), cash('card', 'Карта'), cash('qr', 'QR-код'), cash('other', 'Другие оплаты', 140)];

const COLUMNS: Record<ReportView, Column[]> = {
  sales: [
    { ...date, width: 123 }, { ...orders, width: 66 }, cash('paidAmount', 'Продажи до возвратов', 192),
    cash('refundedAmount', 'Возвраты', 99), { ...revenue, width: 93 }, cost, profit, { ...avgCheck, width: 121 }, cash('discount', 'Скидка', 83),
  ],
  products: [{ key: 'name', label: 'Товар', width: 190 }, { key: 'category', label: 'Категория', width: 150 }, { key: 'waiter', label: 'Официант', width: 150 },
    quantity, cash('discount', 'Скидка'), revenue, cost, profit, foodCost,
    cash('averagePrice', 'Средняя цена продажи', 190), cash('averageCost', 'Средняя себестоимость', 190), markup],
  staff: [{ key: 'name', label: 'Официант', width: 180 }, revenue, profit, orders, avgCheck,
    { key: 'avgSeconds', label: 'Среднее время', format: 'duration', width: 140 }],
  categories: [{ key: 'name', label: 'Категория', width: 180 }, quantity, cost, revenue, cash('tax', 'Сумма налога', 140), profit, foodCost],
  payments: [date, orders, ...methods, cash('total', 'Всего')],
};
const FIRST_COLUMN: Record<ReportView, string> = { sales: 'date', products: 'name', staff: 'name', categories: 'name', payments: 'date' };
const DEFAULT_SORT: Record<ReportView, string> = { sales: 'date', products: 'quantity', staff: 'name', categories: 'revenue', payments: 'date' };
const RATE_COLUMNS = ['averagePrice', 'averageCost', 'foodCost', 'markup'] as const;
const OPTIONAL_PRODUCT_COLUMNS = ['averagePrice', 'averageCost', 'markup'];
const PROTECTED_COLUMNS = new Set(['cost', 'profit', 'foodCost', 'averageCost', 'markup']);
const MONTHS_SHORT = ['янв.', 'февр.', 'мар.', 'апр.', 'мая', 'июн.', 'июл.', 'авг.', 'сент.', 'окт.', 'нояб.', 'дек.'];

const number = (value: number, digits = 3) => value.toLocaleString('ru-RU', { maximumFractionDigits: digits });
const fixed = (value: number) => value.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const shortDate = (value: string) => {
  const [year, month, day] = value.slice(0, 10).split('-').map(Number);
  return Number.isFinite(year) && month >= 1 ? `${day} ${MONTHS_SHORT[month - 1]} ${year} г.` : value;
};

export function formatReportValue(value: Cell, format?: Column['format']) {
  if (value == null) return '—';
  if (typeof value === 'string') return format === 'date' ? shortDate(value) : value;
  if (format === 'money') return fixed(value) + ' с';
  if (format === 'percent') return fixed(value) + '%';
  if (format === 'duration') return reportDuration(value);
  return number(value);
}

/** «4 мин 46 сек», «14 ч 10 мин» instead of a raw count of seconds. */
export function reportDuration(seconds: number) {
  const total = Math.max(0, Math.round(seconds));
  const hours = Math.floor(total / 3600), minutes = Math.floor(total % 3600 / 60), rest = total % 60;
  if (hours) return minutes ? `${hours} ч ${minutes} мин` : `${hours} ч`;
  if (minutes) return rest ? `${minutes} мин ${rest} сек` : `${minutes} мин`;
  return `${rest} сек`;
}

/** PWA matchesDish: product keys start with the menu ID, followed by the name snapshot and category. */
export function matchesDish(productKey: string | undefined, dishId: string) {
  return !!productKey && productKey.startsWith('[' + JSON.stringify(dishId) + ',');
}

function sum(rows: Row[], key: string) {
  return rows.reduce<number>((total, row) => total + (typeof row[key] === 'number' ? row[key] as number : 0), 0);
}
const numeric = (value: Cell) => typeof value === 'number' ? value : 0;

/** Like Poster, a line without a known cost counts with zero cost in the totals, so its profit is its revenue. */
function knownTotal(rows: Row[], key: string) {
  if (key === 'cost') return rows.reduce<number>((total, row) => total + (typeof row.cost === 'number' ? row.cost : numeric(row.partialCost)), 0);
  if (key !== 'profit') return sum(rows, key);
  return rows.reduce<number>((total, row) => total + (typeof row.profit === 'number' ? row.profit
    : typeof row.partialProfit === 'number' ? row.partialProfit : numeric(row.revenue) - numeric(row.tax)), 0);
}

function totalFor(rows: Row[], column: Column): number | null {
  const { key, format } = column;
  if (key === 'avgSeconds') {
    // The average time of all receipts: each waiter's average weighted by their receipts.
    const timed = rows.filter((row) => typeof row.avgSeconds === 'number' && numeric(row.orders) > 0);
    const checks = sum(timed, 'orders');
    return checks ? timed.reduce<number>((total, row) => total + numeric(row.avgSeconds) * numeric(row.orders), 0) / checks : null;
  }
  if (format === 'date' || format === 'duration' || ['name', 'category', 'waiter'].includes(key)) return null;
  if (key === 'avgCheck') {
    const checks = sum(rows, 'orders');
    return checks ? sum(rows, 'revenue') / checks : 0;
  }
  const rate = RATE_COLUMNS.find((entry) => entry === key);
  if (rate) return productSalesMetrics({ quantity: sum(rows, 'quantity'), revenue: sum(rows, 'revenue'),
    cost: knownTotal(rows, 'cost'), profit: knownTotal(rows, 'profit') })[rate];
  // A row whose cost is only partly known still has a figure to add up.
  const partial = key === 'cost' ? 'partialCost' : key === 'profit' ? 'partialProfit' : null;
  return rows.length && rows.every((row) => row[key] == null && (!partial || row[partial] == null)) ? null : knownTotal(rows, key);
}

/** A day (or a line) whose cost is only partly known shows the known part, marked. */
function detailCell(row: Row, { key, format }: Column): DisplayCell {
  if (key === 'profit' && row.profit == null && typeof row.partialProfit === 'number') {
    return { value: formatReportValue(row.partialProfit, format), partial: true };
  }
  if (key === 'cost' && row.cost == null && typeof row.partialCost === 'number') {
    return { value: formatReportValue(row.partialCost, format), partial: true };
  }
  return { value: formatReportValue(row[key], format), partial: false };
}

function choices(rows: Row[], key: string, label: string, all: string) {
  const values = new Map<string, string>();
  for (const row of rows) values.set(String(row[key]), String(row[label]));
  return [{ value: '', label: all }, ...Array.from(values, ([value, caption]) => ({ value, label: caption, translate: false }))
    .sort((a, b) => a.label.localeCompare(b.label, 'ru'))];
}

function htmlEscape(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
}

const rangeDate = (value: string) => {
  const day = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeZone: 'Asia/Bishkek' });
  return day.format(new Date(value));
};

export function StatisticsReport({ view, data, periodFilter, before, product, onClearProduct }: {
  view: ReportView; data: StatisticsReports; periodFilter?: React.ReactNode;
  /** «Товары» narrowed to one menu product (PWA statsProductId/statsProductName), opened from ABC. */
  product?: { id: string; name: string } | null;
  onClearProduct?: () => void;
  /** Shown inside the report's card above the table (the revenue chart of «Продажи»). */
  before?: React.ReactNode;
}) {
  const t = useT();
  const width = useWindowDimensions().width;
  const navigation = useNavigation<{ navigate: (screen: 'Admin', params: object) => void }>();
  const { canAction, canSection } = usePermissions();
  const seeCosts = canSection('warehouse') && canAction('warehouseCosts') && canAction('warehouseReports');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [employee, setEmployee] = useState('');
  const [payment, setPayment] = useState('');
  const [grouping, setGrouping] = useColumnPreference<'variants' | 'waiters'>('statistics-products-breakdown', []);
  const showVariants = grouping.includes('variants');
  const showWaiters = grouping.includes('waiters');
  const defaultHidden = view === 'products' ? OPTIONAL_PRODUCT_COLUMNS : [];
  const [hidden, setHidden] = useColumnPreference<string>('statistics-' + view, defaultHidden);
  const [sort, setSort] = useState({ key: DEFAULT_SORT[view], ascending: view === 'staff' });
  const [output, setOutput] = useState<'csv' | 'print' | null>(null);
  const outputController = useRef<AbortController | null>(null);
  const [outputError, setOutputError] = useState('');
  useEffect(() => () => outputController.current?.abort(), []);

  const title = t(STATISTICS_LABELS[view]);
  // A category with nothing sold in the period is an empty line, as Poster leaves it out.
  const source: Row[] = view === 'categories' ? (data.categories ?? []).filter((row) => row.quantity || row.revenue || row.cost).map((row) => ({
    ...row, foodCost: row.cost != null && row.revenue > 0 ? 100 * row.cost / row.revenue : null,
  })) : (data[view] ?? []) as Row[];
  const allColumns = COLUMNS[view].filter(({ key }) => {
    if (PROTECTED_COLUMNS.has(key)) return seeCosts;
    if (view === 'products' && key === 'waiter') return showWaiters || !!employee;
    if (view !== 'payments') return true;
    if (payment) return key === 'date' || key === payment;
    return key !== 'other' || source.some((row) => row.other !== 0);
  });
  const columns = allColumns.filter(({ key }) => !hidden.includes(key));
  const effectiveSort = columns.some(({ key }) => key === sort.key) ? sort : { key: DEFAULT_SORT[view], ascending: false };
  const text = search.trim().toLocaleLowerCase('ru');
  const matches = (row: Row) => {
    if (category && row[view === 'categories' ? 'id' : 'categoryId'] !== category) return false;
    if (employee && row[view === 'staff' ? 'id' : 'waiterId'] !== employee) return false;
    if (payment && !row[payment]) return false;
    return !text || ['name', 'category', 'waiter'].some((key) => String(row[key] ?? '').toLocaleLowerCase('ru').includes(text));
  };
  const focusedProduct = view === 'products' ? product ?? null : null;
  const filtered: Row[] = view === 'products'
    ? groupProductSales((data.products ?? []).filter((row) => (!focusedProduct || matchesDish(row.productKey, focusedProduct.id))
      && matches(row as Row)), showVariants, showWaiters) as Row[]
    : source.filter(matches);
  const rows = filtered.sort((a, b) => {
    const left = a[effectiveSort.key], right = b[effectiveSort.key];
    if (left == null || right == null) return left == null ? (right == null ? 0 : 1) : -1;
    const difference = typeof left === 'number' && typeof right === 'number' ? left - right : String(left).localeCompare(String(right), 'ru');
    return effectiveSort.ascending ? difference : -difference;
  });
  const displayedRows = rows.map((row) => columns.map((column) => detailCell(row, column)));
  // Lines without a known cost count with zero cost in the totals: the cost figures there are marked like those lines.
  const partialTotals = rows.some((row) => row.profit === null && numeric(row.revenue) > 0);
  const totals = columns.map((column, index): DisplayCell => {
    if (index === 0) return { value: t('Итого'), partial: false };
    const value = formatReportValue(totalFor(rows, column), column.format);
    if (value === '—' && column.format !== 'money' && column.format !== 'percent') return { value: '', partial: false };
    return { value, partial: partialTotals && value !== '—' && PROTECTED_COLUMNS.has(column.key) && column.key !== 'averageCost' };
  });
  const hasPartial = totals.some(({ partial }) => partial) || displayedRows.some((row) => row.some(({ partial }) => partial));
  const partialCostHint = t('Без учёта позиций, у которых нет себестоимости');
  const partialCostNote = '* ' + partialCostHint;
  const headings = columns.map(({ label }) => t(label));
  const outputRows = () => [...displayedRows, totals].map((row) => row.map(({ value, partial }) => partial ? value + '*' : value));
  const caption = data.range?.from && data.range.to
    ? rangeDate(data.range.from) + ' — ' + rangeDate(new Date(Date.parse(data.range.to) - 1).toISOString())
    : t('Всё время');
  const showSearch = view === 'products' || view === 'categories' || view === 'staff';
  const linkPaidChecks = (view === 'sales' || view === 'payments') && canSection('orders');
  const tableWidth = columns.reduce((total, column) => total + column.width, 0);
  const stretch = Math.max(0, width - 2 * spacing.lg - tableWidth - 2);
  const cellWidth = (column: Column, index: number) => column.width +
    (view === 'sales' ? stretch * column.width / tableWidth : index === 0 ? stretch : 0);
  const filtersActive = !!(search || category || employee || payment || focusedProduct);
  // Phones: blocks instead of the table scrolled sideways.
  const cards = useRecordCards();

  async function exportReport(action: 'csv' | 'print') {
    if (outputController.current) return;
    const controller = new AbortController();
    outputController.current = controller;
    setOutput(action);
    setOutputError('');
    const values = outputRows();
    try {
      if (action === 'csv') {
        const body = [headings, ...values].map((row) => row.map((value) => {
          const isNumber = /^-\d+(?:[\u00a0\u202f ]\d{3})*(?:[.,]\d+)?(?:(?: с|%)\*?| сек\.)?$/.test(value);
          const safe = /^\s*[=+\-@]/.test(value) && !isNumber ? "'" + value : value;
          return '"' + safe.replace(/"/g, '""') + '"';
        }).join(';')).join('\r\n');
        await shareCsvText(title, body, controller.signal);
      } else {
        const render = (row: string[], tag: 'th' | 'td') =>
          '<tr>' + row.map((value) => `<${tag}>${htmlEscape(value)}</${tag}>`).join('') + '</tr>';
        const body = values.slice(0, -1);
        const footer = values[values.length - 1];
        const html = `<!doctype html><html lang="ru"><meta charset="utf-8"><style>
          @page { size: landscape; margin: 10mm; } body { font: 12px Arial, sans-serif; color: black; background: white; }
          table { width: 100%; border-collapse: collapse; } td, th { padding: 6px; border: 1px solid #ccc; text-align: left; }
          tfoot { font-weight: bold; } tr { break-inside: avoid; }
          </style><h1>${htmlEscape(title)}</h1><p>${htmlEscape(caption)}</p>
          <table><thead>${render(headings, 'th')}</thead><tbody>${body.map((row) => render(row, 'td')).join('')}</tbody>
          <tfoot>${render(footer, 'td')}</tfoot></table>${hasPartial
            ? `<h2>${htmlEscape(t('Себестоимость'))}</h2><p style="white-space: pre-wrap">${htmlEscape(partialCostNote)}</p>` : ''}</html>`;
        await waitForNativePrintReturn(() => Print.printAsync({ html, orientation: Print.Orientation.landscape }), controller.signal);
      }
    } catch (error) {
      if (!controller.signal.aborted) setOutputError(apiError(error));
    } finally {
      outputController.current = null;
      if (!controller.signal.aborted) setOutput(null);
    }
  }

  function openChecks(row: Row, key: string) {
    const methodKey = key === 'date' ? payment : key;
    const method = methods.find((entry) => entry.key === methodKey && entry.key !== 'other');
    navigation.navigate('Admin', { section: 'orders', ordersFilter: {
      tab: 'paid', dateField: 'closed', from: row.date, to: row.date, ...(method ? { paymentMethod: method.key } : {}),
    } });
  }

  function cell(row: Row, column: Column, index: number, card = false) {
    const shown = detailCell(row, column);
    const value = shown.value;
    const numberAlign = typeof row[column.key] === 'number' || (column.format && column.format !== 'date');
    const style = card ? index === 0 ? recordText.title : recordText.value
      : [styles.cell, { width: cellWidth(column, index) }, numberAlign && styles.numeric];
    const methodKey = column.key === 'date' ? payment : column.key;
    const method = methods.find((entry) => entry.key === methodKey && entry.key !== 'other');
    const link = linkPaidChecks && typeof row.date === 'string' && (column.key === 'date' || (view === 'payments' && !!row[column.key]))
      && (!methodKey || !!method);
    if (shown.partial) return <PartialCostText key={column.key} style={style} hint={partialCostHint}>{value}</PartialCostText>;
    if (!link) return <Text key={column.key} style={style}>{value}</Text>;
    const label = [t('Закрытые чеки'), formatReportValue(row.date, 'date')];
    if (method) label.push(t(method.label));
    if (column.key !== 'date') label.push(value);
    return <FastPressable key={column.key} accessibilityRole="link" accessibilityLabel={label.join(' · ')}
      onPress={() => openChecks(row, column.key)} style={card ? undefined : { width: cellWidth(column, index) }}>
      <Text style={card ? [style, styles.link] : [styles.cell, numberAlign && styles.numeric, styles.link]}>{value}</Text>
    </FastPressable>;
  }

  return <>
    <WorkspaceHeaderCount count={rows.length} />
    <WorkspaceHeaderActions>
      {periodFilter}
      {view !== 'payments' ? <ColumnMenu onReset={() => {
        setHidden(defaultHidden);
        if (view === 'products') setGrouping([]);
      }}>
        {view === 'products' ? <View style={styles.grouping}>
          <ColumnCheckbox checked={showVariants} onChange={(checked) =>
            setGrouping(checked ? [...grouping, 'variants'] : grouping.filter((entry) => entry !== 'variants'))}>Варианты отдельными строками</ColumnCheckbox>
          <ColumnCheckbox checked={showWaiters} onChange={(checked) =>
            setGrouping(checked ? [...grouping, 'waiters'] : grouping.filter((entry) => entry !== 'waiters'))}>Официанты отдельными строками</ColumnCheckbox>
        </View> : null}
        {allColumns.map(({ key, label }) => <ColumnCheckbox key={key} checked={!hidden.includes(key)} disabled={key === FIRST_COLUMN[view]}
          onChange={(checked) => setHidden(checked ? hidden.filter((entry) => entry !== key) : [...hidden, key])}>{label}</ColumnCheckbox>)}
      </ColumnMenu> : null}
      {canAction('exportReports') ? <ToolButton icon={<PwaIcon name="export" size={20} color={colors.primary} />} label="Экспорт CSV"
        disabled={!rows.length || output !== null} onPress={() => void exportReport('csv')} /> : null}
      <ToolButton icon={<PwaIcon name="adminPrinter" size={20} color={colors.primary} />} label="Печать"
        disabled={!rows.length || output !== null} onPress={() => void exportReport('print')} />
    </WorkspaceHeaderActions>
    {outputError ? <Text style={styles.error} accessibilityRole="alert">{outputError}</Text> : null}
    <View style={styles.card}>
      {before ? <View style={[styles.before, width >= 640 && styles.beforeWide]}>{before}</View> : null}
      {showSearch || view === 'payments' ? <View style={styles.toolbar}>
        {showSearch ? <View style={styles.search}>
          <PwaIcon name="search" size={16} color={colors.textMuted} strokeWidth={1.7} />
          <TextInput value={search} onChangeText={setSearch} style={styles.searchInput} placeholder={t('Быстрый поиск')}
            placeholderTextColor={colors.textLight} accessibilityLabel={t('Быстрый поиск')} maxLength={160} />
          {search ? <FastPressable accessibilityLabel={`${t('Очистить')}: ${t('Быстрый поиск')}`} onPress={() => setSearch('')} hitSlop={6}>
            <PwaIcon name="close" size={14} color={colors.textMuted} />
          </FastPressable> : null}
        </View> : null}
        {view === 'products' || view === 'categories' ? <Select title="Категории" value={category} onChange={setCategory} style={styles.select}
          options={choices(source, view === 'products' ? 'categoryId' : 'id', view === 'products' ? 'category' : 'name', 'Все категории')} /> : null}
        {view === 'products' || view === 'staff' ? <Select title="Официант" value={employee} onChange={setEmployee} style={styles.select}
          options={choices(source, view === 'products' ? 'waiterId' : 'id', view === 'products' ? 'waiter' : 'name', 'Все сотрудники')} /> : null}
        {view === 'payments' ? <Select title="Оплаты" value={payment} onChange={setPayment} style={styles.select}
          options={[{ value: '', label: 'Все оплаты' }, ...methods.filter(({ key }) => key !== 'other' || source.some((row) => row.other !== 0))
            .map(({ key, label }) => ({ value: key, label }))]} /> : null}
        {focusedProduct?.name ? <Text style={styles.product}>{focusedProduct.name}</Text> : null}
        {filtersActive ? <FastPressable accessibilityRole="button" style={styles.reset}
          onPress={() => {
            setSearch(''); setCategory(''); setEmployee(''); setPayment('');
            if (focusedProduct) onClearProduct?.();
          }}>
          <Text style={styles.resetText} translate>Сбросить всё</Text>
        </FastPressable> : null}
      </View> : null}
      {cards ? <View accessibilityLabel={title}>
        {rows.length ? <RecordSort columns={columns} active={effectiveSort.key} descending={!effectiveSort.ascending}
          onSort={(key) => setSort({ key, ascending: effectiveSort.key === key ? !effectiveSort.ascending : true })} /> : null}
        {rows.map((row, index) => <RecordCard key={String(row.date ?? row.id) + ':' + index} title={cell(row, columns[0], 0, true)}>
          {columns.slice(1).map((column, columnIndex) => <RecordMetric key={column.key} label={column.label}>
            {cell(row, column, columnIndex + 1, true)}
          </RecordMetric>)}
        </RecordCard>)}
        {rows.length ? <RecordCard title={totals[0].value}>
          {columns.slice(1).map((column, columnIndex) => {
            const { value, partial } = totals[columnIndex + 1];
            return !value ? null : <RecordMetric key={column.key} label={column.label}>
              {partial ? <PartialCostText style={[recordText.value, styles.strong]} hint={partialCostHint}>{value}</PartialCostText>
                : <Text style={[recordText.value, styles.strong]}>{value}</Text>}
            </RecordMetric>;
          })}
        </RecordCard> : null}
      </View> : <ScrollView horizontal showsHorizontalScrollIndicator keyboardShouldPersistTaps="handled" accessibilityLabel={title}>
        <View>
          <View style={[styles.row, styles.head]}>
            {columns.map((column, index) => {
              const active = effectiveSort.key === column.key;
              const right = column.format === 'money' || column.format === 'duration' || column.format === 'percent'
                || column.key === 'quantity' || column.key === 'orders';
              return <FastPressable key={column.key} style={{ width: cellWidth(column, index) }} accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => setSort({ key: column.key, ascending: active ? !effectiveSort.ascending : true })}>
                <Text style={[styles.cell, styles.header, right && styles.numeric]}>
                  {t(column.label)}{active ? (effectiveSort.ascending ? ' ↑' : ' ↓') : ''}
                </Text>
              </FastPressable>;
            })}
          </View>
          {rows.map((row, index) => <View key={String(row.date ?? row.id) + ':' + index} style={styles.row}>
            {columns.map((column, columnIndex) => cell(row, column, columnIndex))}
          </View>)}
          {rows.length ? <View style={[styles.row, styles.total]}>
            {totals.map(({ value, partial }, index) => {
              const style = [styles.cell, styles.strong, { width: cellWidth(columns[index], index) }, index > 0 && styles.numeric];
              return partial ? <PartialCostText key={columns[index].key} style={style} hint={partialCostHint}>{value}</PartialCostText>
                : <Text key={columns[index].key} style={style}>{value}</Text>;
            })}
          </View> : null}
        </View>
      </ScrollView>}
      {!rows.length ? <Text style={styles.empty} translate>Нет данных за период</Text> : null}
      {hasPartial ? <Text style={styles.note}>{partialCostNote}</Text> : null}
    </View>
  </>;
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.card, overflow: 'hidden' },
  before: { padding: spacing.lg, borderBottomWidth: 1, borderBottomColor: colors.border },
  beforeWide: { padding: 20 },
  note: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md, fontSize: 12, color: colors.textMuted },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, padding: spacing.lg },
  grouping: { marginBottom: 4, paddingBottom: 4, borderBottomWidth: 1, borderBottomColor: colors.border },
  search: { minWidth: 180, flexGrow: 1, flexBasis: 200, height: 36, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm,
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, gap: 8, backgroundColor: colors.card },
  searchInput: { flex: 1, height: 34, fontSize: 14, color: colors.textPrimary, paddingVertical: 0 },
  select: { height: 36, borderRadius: radius.sm, minWidth: 150 },
  reset: { paddingHorizontal: spacing.sm, minHeight: 36, justifyContent: 'center' },
  resetText: { fontSize: 14, color: colors.primary },
  product: { fontSize: 14, fontWeight: '500', color: colors.textSecondary },
  row: { flexDirection: 'row', minHeight: 52, alignItems: 'center', borderBottomWidth: 1, borderBottomColor: colors.border },
  head: { minHeight: 46 },
  cell: { paddingVertical: 14, paddingHorizontal: spacing.lg, color: colors.textPrimary, fontSize: 14 },
  header: { color: colors.textMuted, fontWeight: '500', paddingVertical: 13 },
  numeric: { textAlign: 'right', fontVariant: ['tabular-nums'] },
  link: { color: colors.primary, fontWeight: '500' },
  total: { backgroundColor: colors.background, borderBottomWidth: 0 },
  strong: { fontWeight: '600' },
  empty: { color: colors.textMuted, textAlign: 'center', padding: 32 },
  error: { color: colors.danger, fontSize: 14 },
});
