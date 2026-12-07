import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { apiError } from '@/lib/api';
import { money } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { exportCsv, printReport } from '@/lib/report-output';
import { usePermissions } from '@/hooks/usePermissions';
import { IconExport, IconPrinter } from '../components/icons';
import { ToolButton } from '../components/ToolButton';
import { WorkspacePending } from '../components/WorkspacePending';
import { OverviewPaymentsChart, OverviewRevenueChart, OverviewRhythmCharts } from './StatisticsOverviewCharts';
import { WorkspaceHeaderActions } from './WorkspaceHeader';
import {
  overviewDelta, overviewPeriodQuery, useStatisticsOverview,
  type OverviewAmount, type OverviewTotals, type StatisticsOverview,
} from './statistics-overview-api';
import { useListPeriod } from './warehouse/ListPeriodFilter';
import { PartialCostMark } from './warehouse/PartialCost';
import { REPORT_PERIODS } from './warehouse/ReportPeriodFilter';
import './statistics-overview.css';

type MetricValue = number | OverviewAmount | null;
type Format = 'money' | 'count';
type Metric = { label: string; value: MetricValue; previous?: MetricValue; format?: Format; lowerIsBetter?: boolean };

const dates = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeZone: 'UTC' });
const count = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 });
const percent = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1, signDisplay: 'exceptZero' });
const partialHint = 'Без учёта позиций, у которых нет себестоимости';
const partialProfitHint = 'У части позиций неизвестна себестоимость или не распределён налог';

function rangeLabel(range: StatisticsOverview['range'] | NonNullable<StatisticsOverview['previousRange']>) {
  const from = new Date(range.from + 'T00:00:00Z');
  const to = new Date(range.to + 'T00:00:00Z');
  const label = range.from === range.to ? dates.format(to) : dates.format(from) + ' — ' + dates.format(to);
  return 'cutAt' in range && range.cutAt ? label + ' · до ' + range.cutAt : label;
}

function valueOf(value: MetricValue | undefined) {
  return typeof value === 'object' && value !== null ? value.value : value;
}

function formatted(value: Exclude<MetricValue, null>, format?: Format) {
  const amount = typeof value === 'number' ? value : value.value;
  return format === 'count' ? count.format(amount) : money(amount);
}

function exportValue(value: MetricValue | undefined, format?: Format) {
  if (value == null) return '';
  return formatted(value, format) + (typeof value === 'object' && value.partial ? '*' : '');
}

function changeLabel(change: number | null) {
  return change == null ? '—' : percent.format(change) + '%';
}

function MetricNumber({ value, format, hint = partialHint }: { value: MetricValue; format?: Format; hint?: string }) {
  const t = useT();
  if (value === null) return null;
  const text = formatted(value, format);
  return typeof value === 'object' && value.partial
    ? <PartialCostMark hint={t(hint)}>{text}</PartialCostMark>
    : <>{text}</>;
}

function primaryMetrics(totals: OverviewTotals, previous: OverviewTotals | null, access: StatisticsOverview['access']): Metric[] {
  const metrics: Metric[] = [
    { label: 'Общая выручка', value: totals.revenue.receipts, previous: previous?.revenue.receipts },
    { label: 'Чистая прибыль', value: access.profitLoss ? totals.netProfit : null, previous: previous?.netProfit },
    { label: 'Чеки', value: totals.checks, previous: previous?.checks, format: 'count' },
    { label: 'Себестоимость продаж', value: access.costs ? totals.salesCost : null, previous: previous?.salesCost, lowerIsBetter: true },
  ];
  return metrics.filter((item) => item.value !== null);
}

function financialBreakdown(totals: OverviewTotals, access: StatisticsOverview['access']): Metric[] {
  const metrics: Metric[] = [
    { label: 'Средний чек', value: totals.avgCheck },
    { label: 'Расходы', value: access.profitLoss ? totals.expenses : null },
    { label: 'Продажи товаров и техкарт', value: totals.revenue.products },
    { label: 'Доставка', value: totals.revenue.delivery },
    { label: 'Обслуживание', value: totals.revenue.service },
    { label: 'Другие доходы', value: access.profitLoss ? totals.revenue.otherIncome : null },
    { label: 'Доходы P&L', value: access.profitLoss ? totals.revenue.income : null },
    { label: 'Налоги с продаж', value: totals.salesTax },
    { label: 'Прибыль от продаж', value: access.costs ? totals.salesProfit : null },
    { label: 'Складские потери', value: access.profitLoss ? totals.stockLosses : null },
    { label: 'Скидки', value: totals.discounts },
    { label: 'Возвраты', value: totals.refunds.amount },
    { label: 'Чеки с возвратом', value: totals.refunds.checks, format: 'count' },
    { label: 'Продано позиций', value: totals.itemsSold, format: 'count' },
  ];
  return metrics.filter((item) => item.value !== null);
}

function reportLink(view: 'products' | 'payments' | 'sales', range: StatisticsOverview['range']) {
  const params = new URLSearchParams({ section: 'stats', view, statsPeriod: range.allTime ? 'all' : 'custom' });
  if (!range.allTime) {
    params.set('statsFrom', range.from);
    params.set('statsTo', range.to);
  }
  return '?' + params.toString();
}

function SectionLink({ to, children }: { to: string; children: ReactNode }) {
  return <Link className="statistics-overview-link" to={to}>
    {children}<span aria-hidden="true">→</span>
  </Link>;
}

function MetricBars({ current, previous }: { current: number; previous: number }) {
  const min = Math.min(0, current, previous);
  const span = Math.max(0, current, previous) - min;
  const position = (amount: number) => span === 0 ? 0 : (amount - min) / span * 100;
  const zero = position(0);

  return <dd className="statistics-overview-metric-bars" aria-hidden="true">
    {min < 0 && zero < 100 && <span className="statistics-overview-metric-zero" style={{ insetInlineStart: zero + '%' }} />}
    {[current, previous].map((amount, index) => <span className="statistics-overview-metric-track" key={index}>
      <span data-previous={index === 1} style={{
        insetInlineStart: Math.min(zero, position(amount)) + '%',
        width: Math.abs(position(amount) - zero) + '%',
      }} />
    </span>)}
  </dd>;
}

function OverviewMetrics({ metrics, previousCaption }: { metrics: Metric[]; previousCaption: string }) {
  const t = useT();
  return <section className="card statistics-overview-summary" aria-labelledby="overview-summary">
    <div className="statistics-overview-summary-heading">
      <div>
        <h2 id="overview-summary">{t('Итоги за период')}</h2>
        {previousCaption && <p className="statistics-overview-comparison">
          {t('Сравнение с периодом')} <strong>{previousCaption}</strong>
        </p>}
      </div>
      {previousCaption && <div className="statistics-overview-metric-legend" aria-hidden="true">
        <span>{t('За период')}</span><span>{t('Предыдущий период')}</span>
      </div>}
    </div>
    <dl className="statistics-overview-metrics">
      {metrics.map(({ label, value, previous, format, lowerIsBetter }) => {
        const current = valueOf(value);
        const baseline = valueOf(previous);
        const change = overviewDelta(current, baseline);
        const direction = (change ?? 0) * (lowerIsBetter ? -1 : 1);
        return <div key={label} className="statistics-overview-metric">
          <dt>{t(label)}</dt>
          <dd className="statistics-overview-metric-value"><MetricNumber value={value} format={format} /></dd>
          {previousCaption && <dd className="statistics-overview-metric-comparison">
            <span className="sr-only">{t('Изменение к предыдущему периоду')}: </span>
            <span className="statistics-overview-delta" data-trend={direction === 0 ? 'flat' : direction > 0 ? 'good' : 'bad'}>
              {changeLabel(change)}
            </span>
            {previous != null && <span className="statistics-overview-previous">
              <span className="sr-only">{t('Предыдущий период')}: </span><MetricNumber value={previous} format={format} />
            </span>}
          </dd>}
          {current != null && baseline != null && <MetricBars current={current} previous={baseline} />}
        </div>;
      })}
    </dl>
  </section>;
}

function OverviewTopProducts({ data }: { data: StatisticsOverview }) {
  const t = useT();
  const showCost = data.access.costs && data.topProducts.some((item) => item.cost !== null);
  const showProfit = data.access.costs && data.topProducts.some((item) => item.profit !== null);
  return <section className="card statistics-overview-panel" aria-labelledby="overview-products">
    <div className="statistics-overview-panel-heading">
      <h2 id="overview-products">{t('Популярные товары')}</h2>
      <SectionLink to={reportLink('products', data.range)}>{t('Отчёт по товарам')}</SectionLink>
    </div>
    {data.topProducts.length === 0 ? <p className="statistics-overview-empty">{t('Нет продаж товаров за период')}</p> : (
      <div className="statistics-overview-table-scroll" role="region" aria-labelledby="overview-products" tabIndex={0}>
        <table className="statistics-overview-table">
          <thead><tr>
            <th scope="col">{t('Товар')}</th><th scope="col">{t('Кол-во')}</th><th scope="col">{t('Выручка')}</th>
            {showCost && <th scope="col">{t('Себестоимость')}</th>}
            {showProfit && <th scope="col">{t('Прибыль')}</th>}
          </tr></thead>
          <tbody>{data.topProducts.map((item) => <tr key={item.key}>
            <th scope="row">{item.name}{item.category && <span>{item.category}</span>}</th>
            <td>{count.format(item.quantity)}</td>
            <td>{money(item.revenue)}</td>
            {showCost && <td><MetricNumber value={item.cost} /></td>}
            {showProfit && <td><MetricNumber value={item.profit} hint={partialProfitHint} /></td>}
          </tr>)}</tbody>
        </table>
      </div>
    )}
  </section>;
}

const kinds = { recipe: 'Техкарта', goods: 'Товар', set: 'Сет' } as const;
const unsoldPreviewSize = 6;

function OverviewUnsold({ unsold }: { unsold: StatisticsOverview['unsold'] }) {
  const t = useT();
  const [expanded, setExpanded] = useState(false);
  const items = expanded ? unsold.items : unsold.items.slice(0, unsoldPreviewSize);
  const expandable = unsold.items.length > unsoldPreviewSize;
  return <section className="card statistics-overview-panel" aria-labelledby="overview-unsold">
    <div className="statistics-overview-panel-heading">
      <h2 id="overview-unsold">{t('Товары без продаж')}</h2>
      <span className="statistics-overview-count">{count.format(unsold.count)}</span>
    </div>
    {unsold.count === 0 ? <p className="statistics-overview-empty">{t('Нет товаров без продаж за период')}</p> : <>
      <ul id="overview-unsold-items" className="statistics-overview-unsold">
        {items.map((item) => <li key={item.dishId}>
          <span>{item.name}</span>
          <small>{t(kinds[item.kind])}{item.category ? ' · ' + item.category : ''}</small>
        </li>)}
      </ul>
      {items.length < unsold.count && <p className="statistics-overview-limit">
        {t('Показано')}{' '}{count.format(items.length)}{' '}{t('из')}{' '}{count.format(unsold.count)}
      </p>}
      {expandable && <button type="button" className="statistics-overview-link" aria-expanded={expanded} aria-controls="overview-unsold-items"
        onClick={() => setExpanded((value) => !value)}>{t(expanded ? 'Свернуть список' : 'Показать ещё')}</button>}
    </>}
  </section>;
}

export function StatisticsOverviewPage() {
  const t = useT();
  const { canAction, canSection } = usePermissions();
  const period = useListPeriod('stats', 'week', t('Период'), REPORT_PERIODS);
  const query = useStatisticsOverview(overviewPeriodQuery(period.preset, new Date(), period.range.dateFrom ?? '', period.range.dateTo ?? ''));
  const [printBlocked, setPrintBlocked] = useState(false);
  const data = query.data;
  const canOutput = Boolean(data) && !query.isError;
  const metrics = data ? primaryMetrics(data.totals, data.previous, data.access) : [];
  const breakdown = data ? financialBreakdown(data.totals, data.access) : [];
  const previousBreakdown = data?.previous ? financialBreakdown(data.previous, data.access) : [];
  const comparisons = [...metrics, ...breakdown.map((metric) => ({
    ...metric, previous: previousBreakdown.find(({ label }) => label === metric.label)?.value,
  }))];
  const hasPartial = comparisons.some(({ value, previous }) =>
    (typeof value === 'object' && value?.partial) || (typeof previous === 'object' && previous?.partial));
  const showsPartial = hasPartial || (data?.access.costs && data.topProducts.some((item) => item.cost?.partial || item.profit?.partial));
  const title = t('Обзор');
  const previousCaption = data?.previousRange && data.previous ? rangeLabel(data.previousRange) : '';
  const exportColumns = [t('Показатель'), t('За период'), ...(previousCaption ? [t('Предыдущий период'), t('Изменение')] : [])];
  const exportRows = () => comparisons.map(({ label, value, previous, format }) => [
    t(label), exportValue(value, format),
    ...(previousCaption ? [exportValue(previous, format), changeLabel(overviewDelta(valueOf(value), valueOf(previous)))] : []),
  ]);
  const costFootnote = t('* В расчёт вошла только известная себестоимость.');
  const overviewFootnote = t('* В расчёт вошли известная себестоимость и распределённые налоги.');
  const pnlLink = data && canSection('finance') && data.access.profitLoss && data.range.from
    ? '?' + new URLSearchParams({ section: 'finance', view: 'profitLoss', pnlFrom: data.range.from, pnlTo: data.range.to }).toString()
    : null;

  return <>
    <WorkspaceHeaderActions>
      {canAction('exportReports') && <ToolButton icon={<IconExport aria-hidden="true" />} label={t('Экспорт CSV')} disabled={!canOutput}
        onClick={() => exportCsv(title, exportColumns, exportRows())} />}
      <ToolButton icon={<IconPrinter aria-hidden="true" />} label={t('Печать')} disabled={!canOutput} onClick={() => {
        if (!data) return;
        const caption = rangeLabel(data.range) + (previousCaption ? ' · ' + t('Предыдущий период') + ': ' + previousCaption : '');
        setPrintBlocked(!printReport(title, caption, exportColumns, exportRows(), hasPartial
          ? { title: t('Себестоимость'), text: costFootnote } : undefined));
      }} />
      {period.filter}
    </WorkspaceHeaderActions>
    <div className="workspace-stagger statistics-overview">
      {printBlocked && <p role="alert" className="text-sm text-danger">{t('Разрешите всплывающие окна и повторите печать.')}</p>}
      {query.isError ? <div className="card space-y-3 p-5">
        <p role="alert" className="text-danger">{apiError(query.error)}</p>
        <button type="button" className="btn-secondary btn-md" onClick={() => void query.refetch()}>{t('Повторить')}</button>
      </div> : query.isPending ? <WorkspacePending layout="overview" /> : data && <>
        <div className="card statistics-overview-panel statistics-overview-trend">
          <OverviewRevenueChart days={data.series.days} showSalesProfit={data.access.costs} />
          <SectionLink to={reportLink('sales', data.range)}>{t('Продажи по дням')}</SectionLink>
        </div>
        <div className="statistics-overview-summary-row">
          <OverviewMetrics metrics={metrics} previousCaption={previousCaption} />
          <div className="card statistics-overview-panel">
            <OverviewPaymentsChart payments={data.payments} />
            <SectionLink to={reportLink('payments', data.range)}>{t('Отчёт по оплатам')}</SectionLink>
          </div>
        </div>
        <details className="card statistics-overview-breakdown">
          <summary>{t(data.access.costs || data.access.profitLoss ? 'Состав выручки и прибыли' : 'Состав выручки')}</summary>
          <dl>{breakdown.map(({ label, value, format }) => <div key={label}>
            <dt>{t(label)}</dt><dd><MetricNumber value={value} format={format} /></dd>
          </div>)}</dl>
          {pnlLink && <SectionLink to={pnlLink}>{t('Прибыли и убытки (P&L)')}</SectionLink>}
        </details>

        <div className="card statistics-overview-panel">
          <OverviewRhythmCharts weekdays={data.series.weekdays} hours={data.series.hours} />
        </div>
        <div className="statistics-overview-lists">
          <OverviewTopProducts data={data} />
          <OverviewUnsold key={data.range.from + ':' + data.range.to} unsold={data.unsold} />
        </div>
        {showsPartial && <p className="statistics-overview-footnote">{overviewFootnote}</p>}
      </>}
    </div>
  </>;
}
