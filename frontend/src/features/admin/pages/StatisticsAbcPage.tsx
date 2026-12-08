import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Select } from '@/components/Select';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { printReport } from '@/lib/report-output';
import { IconPrinter } from '../components/icons';
import { ToolButton } from '../components/ToolButton';
import { WorkspacePending } from '../components/WorkspacePending';
import { WorkspaceHeaderActions, WorkspaceHeaderCount } from './WorkspaceHeader';
import { WorkspaceSearch } from './WorkspaceSearch';
import { useStatisticsAbc, type AbcReport, type AbcRow } from './statistics-abc-api';
import { useListPeriod } from './warehouse/ListPeriodFilter';
import { PartialCostMark } from './warehouse/PartialCost';
import { REPORT_PERIODS } from './warehouse/ReportPeriodFilter';
import { calendarDate } from './warehouse/warehouse-period';
import { usePageFilters } from './warehouse/workspace-route';

type Metric = 'quantity' | 'revenue' | 'profit';
type MetricColumn = { metric: Metric; field: 'value' | 'share' | 'class'; title: string; accessibleTitle?: string };

const columns: readonly MetricColumn[] = [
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

const classColors = { A: 'bg-success/[0.15]', B: 'bg-warning/[0.15]', C: 'bg-danger/[0.15]' };
const amount = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeZone: 'UTC' });
const partialHint = 'Часть себестоимости или налогов по продажам неизвестна';

function dateCaption({ from, to }: AbcReport['range']) {
  const date = (value: string) => day.format(new Date(`${value}T00:00:00Z`));
  return from && from !== to ? `${date(from)} — ${date(to)}` : date(to);
}

function previousCalendarMonth(today: Date) {
  const year = today.getUTCFullYear();
  const month = today.getUTCMonth();
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return calendarDate(new Date(Date.UTC(year, month - 1, Math.min(today.getUTCDate(), lastDay))));
}

function cellText(row: AbcRow, { metric, field }: MetricColumn, pieceUnit: string) {
  const value = row[metric]?.[field];
  if (value == null) return '—';
  if (typeof value === 'string') return value;
  if (field === 'share') return amount.format(value) + '%';
  return `${amount.format(value)} ${metric === 'quantity' ? pieceUnit : 'с'}`;
}

function isPartial(row: AbcRow, column: MetricColumn) {
  return column.metric === 'profit' && column.field === 'value' && row.profit?.partial === true;
}

function metricOptions(options: { id: string; name: string }[] | undefined, all: string) {
  return [{ value: '', label: all }, ...(options ?? []).map(({ id, name }) => ({ value: id, label: name }))];
}

export function StatisticsAbcPage() {
  const t = useT();
  const { pathname, search: routeSearch } = useLocation();
  const period = useListPeriod('stats', 'custom', t('Период'), REPORT_PERIODS, previousCalendarMonth);
  const [{ abcWaiter, abcCategory }, updateFilters] = usePageFilters({ abcWaiter: '', abcCategory: '' });
  const [search, setSearch] = useState('');
  const [printBlocked, setPrintBlocked] = useState(false);
  const report = useStatisticsAbc({ from: period.range.dateFrom, to: period.range.dateTo,
    waiterId: abcWaiter || undefined, categoryId: abcCategory || undefined });
  const data = report.data;
  const visibleColumns = data?.access.costs ? columns : columns.filter(({ metric }) => metric !== 'profit');
  const needle = search.trim().toLocaleLowerCase('ru-RU');
  const rows = (data?.rows ?? []).flatMap((row, index) => row.name.toLocaleLowerCase('ru-RU').includes(needle)
    ? [{ row, position: index + 1 }] : []);
  const showPartial = data?.access.costs && rows.some(({ row }) => row.profit?.partial);
  const title = 'ABC';
  const pieceUnit = t('шт.');
  const headings = ['#', t('Товар'), ...visibleColumns.map(({ title }) => t(title))];

  function print() {
    if (!data) return;
    const caption = [data.range.from ? dateCaption(data.range) : t('Всё время'),
      data.filters.waiters.find(({ id }) => id === abcWaiter)?.name,
      data.filters.categories.find(({ id }) => id === abcCategory)?.name].filter(Boolean).join(' · ');
    const output = rows.map(({ row, position }) => [String(position), row.name,
      ...visibleColumns.map((column) => cellText(row, column, pieceUnit) + (isPartial(row, column) ? '*' : ''))]);
    setPrintBlocked(!printReport(title, caption, headings, output,
      showPartial ? { title: t('Прибыль'), text: '* ' + t(partialHint) } : undefined));
  }

  function productReport(row: AbcRow) {
    if (!row.dishId) return row.name;
    const query = new URLSearchParams(routeSearch);
    query.set('view', 'products');
    query.set('statsProductId', row.dishId);
    query.set('statsProductName', row.name);
    query.delete('abcWaiter');
    query.delete('abcCategory');
    const from = data ? data.range.from : period.range.dateFrom;
    const to = data?.range.to ?? period.range.dateTo;
    if (from && to) {
      query.set('statsPeriod', 'custom');
      query.set('statsFrom', from);
      query.set('statsTo', to);
    } else {
      query.set('statsPeriod', 'all');
      query.delete('statsFrom');
      query.delete('statsTo');
    }
    return <Link className="font-medium text-primary hover:underline" to={{ pathname, search: query.toString() }}>{row.name}</Link>;
  }

  return <>
    <WorkspaceHeaderCount count={data && rows.length} />
    <WorkspaceHeaderActions>
      <ToolButton icon={<IconPrinter aria-hidden="true" />} label={t('Распечатать')} disabled={!rows.length || report.isError} onClick={print} />
      {period.filter}
    </WorkspaceHeaderActions>
    <div className="poster-report-surface">
      <div className="poster-toolbar">
        <WorkspaceSearch value={search} onChange={setSearch} label={t('Быстрый поиск')} placeholder={t('Быстрый поиск')} />
        <Select className="h-9 rounded-lg text-sm" ariaLabel={t('Официанты')} value={abcWaiter}
          onChange={(abcWaiter) => updateFilters({ abcWaiter })} disabled={!data}
          options={metricOptions(data?.filters.waiters, t('Все официанты'))} />
        <Select className="h-9 rounded-lg text-sm" ariaLabel={t('Категории')} value={abcCategory}
          onChange={(abcCategory) => updateFilters({ abcCategory })} disabled={!data}
          options={metricOptions(data?.filters.categories, t('Все категории'))} />
        {(search || abcWaiter || abcCategory) && <button type="button" className="px-2 text-sm text-primary" onClick={() => {
          setSearch('');
          updateFilters({ abcWaiter: '', abcCategory: '' });
        }}>{t('Сбросить всё')}</button>}
      </div>
      {printBlocked && <p role="alert" className="px-4 py-2 text-sm text-danger">{t('Разрешите всплывающие окна и повторите печать.')}</p>}
      {report.isError ? <div className="space-y-3 px-4 pb-4">
        <p role="alert" className="text-danger">{apiError(report.error)}</p>
        <button type="button" className="btn-secondary btn-md" onClick={() => void report.refetch()}>{t('Повторить')}</button>
      </div> : report.isPending ? <WorkspacePending /> : <div className="overflow-x-auto" role="region" aria-label={title} tabIndex={0}>
        <table className="poster-table poster-register-table w-full whitespace-nowrap text-sm">
          <thead><tr>
            <th scope="col" className="text-left">#</th>
            <th scope="col" className="text-left">{t('Товар')}</th>
            {visibleColumns.map(({ metric, field, title, accessibleTitle }) => <th scope="col" key={metric + field}
              aria-label={accessibleTitle && t(accessibleTitle)}
              className={`!whitespace-normal ${field === 'class' ? 'text-center' : 'text-right'}`}>{t(title)}</th>)}
          </tr></thead>
          <tbody>{rows.map(({ row, position }) => <tr key={row.id} className="hover:bg-background">
            <td>{position}</td>
            <th scope="row" className="text-left font-medium">{productReport(row)}</th>
            {visibleColumns.map((column) => {
              const { metric, field } = column;
              const text = cellText(row, column, pieceUnit);
              const rank = field === 'class' && row[metric]?.class;
              return <td key={metric + field} className={rank ? `text-center font-semibold text-text-primary ${classColors[rank]}` : 'text-right tabular-nums'}>
                {isPartial(row, column) ? <PartialCostMark hint={t(partialHint)}>{text}</PartialCostMark> : text}
              </td>;
            })}
          </tr>)}
          {!rows.length && <tr><td colSpan={headings.length} className="p-8 text-center text-text-muted">
            {t(needle ? 'Ничего не найдено' : 'Нет данных за период')}
          </td></tr>}</tbody>
        </table>
      </div>}
      {showPartial && <p className="px-4 py-3 text-sm text-text-muted">* {t(partialHint)}</p>}
    </div>
  </>;
}
