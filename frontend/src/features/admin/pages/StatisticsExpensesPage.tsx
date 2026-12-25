import { Fragment, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { isAxiosError } from 'axios';
import { useQueryClient } from '@tanstack/react-query';
import { usePermissions } from '@/hooks/usePermissions';
import { api, apiError } from '@/lib/api';
import { money } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { WorkspacePending } from '../components/WorkspacePending';
import { useStatisticsExpenses, type StatisticsExpenses } from '../api';
import { BlockSettings, change, dayLabel, Empty, Panel, SummaryCard, useShownBlocks, type Figure } from './StatisticsBlocks';
import { DonutChart, LegendToggle, TrendChart, VIZ } from './StatisticsCharts';
import { expenseParts, USUAL_CATEGORIES } from './statistics-expenses';
import { WorkspaceHeaderActions } from './WorkspaceHeader';
import { useListPeriod } from './warehouse/ListPeriodFilter';
import { REPORT_PERIODS } from './warehouse/ReportPeriodFilter';

const operationDay = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Asia/Bishkek', day: 'numeric', month: 'short', year: 'numeric' });
const operationDate = (value: string) => operationDay.format(new Date(value)).replace(' г.', '');
const share = (value: number, whole: number) => whole > 0 ? (value / whole * 100).toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + '%' : '—';
const ADD_EXPENSE = '?section=finance&view=transactions&editor=financeTransaction';

const COLOR = { expenses: VIZ[1], revenue: VIZ[0] } as const;
const LATEST_SHOWN = 8;

/** What the owner can switch on and off, as on the overview. */
const TILES = [['tile:total', 'Расходы за период'], ['tile:revenue', 'Выручка за период'], ['tile:share', 'Доля от выручки'],
  ['tile:average', 'В среднем в день'], ['tile:count', 'Платежей'], ['tile:salary', 'Зарплата к выплате'], ['tile:debt', 'Долг за поставки'], ['tile:pending', 'В открытых сменах']] as const;
const BLOCKS = [['trend', 'График за период'], ['parts', 'На что ушли деньги'], ['latest', 'Последние расходы'], ['table', 'Расходы по статьям']] as const;

/** Where the money went: rent, power, salaries, products — by the day it was paid. Built like the overview. */
export function StatisticsExpensesPage() {
  const t = useT();
  const { pathname } = useLocation();
  const { canEditSection } = usePermissions();
  const mayEdit = canEditSection('finance');
  const { preset, range, filter } = useListPeriod('stats', 'currentMonth', t('Период'), REPORT_PERIODS);
  const { shown, setShown, reset } = useShownBlocks('statistics-expenses');
  const report = useStatisticsExpenses(preset === 'all' ? {} : { from: range.dateFrom, to: range.dateTo });
  const d = report.data;
  const none = t('Расходов за период нет');
  const series = d ? [
    { key: 'series:expenses', name: t('Расходы'), color: COLOR.expenses, values: d.series.map(({ amount }) => amount) },
    { key: 'series:revenue', name: t('Выручка'), color: COLOR.revenue, values: d.series.map(({ revenue }) => revenue) },
  ] : [];
  // At least one line always stays on the chart.
  const visibleSeries = series.some(({ key }) => shown(key)) ? series.filter(({ key }) => shown(key)) : series.slice(0, 1);
  return (
    <div className="space-y-4 overflow-x-hidden">
      <WorkspaceHeaderActions>
        {mayEdit && <Link to={pathname + ADD_EXPENSE} className="btn-primary btn-md">{t('Добавить расход')}</Link>}
        <BlockSettings shown={shown} setShown={setShown} onReset={reset} groups={[
          { title: 'Показатели', items: TILES.filter(([key]) => key !== 'tile:debt' || !d || !!d.supplies) },
          { title: 'Диаграммы и блоки', items: [...BLOCKS] },
        ]} />
        {filter}
      </WorkspaceHeaderActions>
      {report.isError ? <div className="card space-y-3 p-5">
        <p role="alert" className="text-danger">{apiError(report.error)}</p>
        <button type="button" className="btn-secondary btn-md" onClick={() => void report.refetch()}>{t('Повторить')}</button>
      </div> : !d ? <WorkspacePending layout="overview" /> : (
        <div className="workspace-stagger space-y-4">
          <Headline data={d} shown={shown} />
          {mayEdit && !d.hasCategories && <UsualCategories />}
          {shown('trend') && (
            <section className="card p-4 sm:p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <h3 className="text-base font-semibold text-text-primary">{t('График за период')}</h3>
                <LegendToggle onToggle={(key) => setShown(key, !shown(key))}
                  items={series.map(({ key, name, color }) => ({ key, name, color, on: visibleSeries.some((item) => item.key === key) }))} />
              </div>
              <TrendChart labels={d.series.map((point) => point.week ? t('нед.') + ' ' + dayLabel(point.week) : dayLabel(point.date!))}
                series={visibleSeries} format={money} empty={none} />
            </section>
          )}
          {(shown('parts') || shown('latest')) && <div className="grid gap-4 lg:grid-cols-2">
            {shown('parts') && <Panel title={t('На что ушли деньги')}>
              {d.total > 0 ? <DonutChart parts={expenseParts(d.groups, t)} format={money} total={t('Потрачено')} /> : <Empty>{none}</Empty>}
            </Panel>}
            {shown('latest') && <LatestExpenses data={d} />}
          </div>}
          {shown('table') && <ExpenseTable data={d} />}
        </div>
      )}
    </div>
  );
}

function Headline({ data, shown }: { data: StatisticsExpenses; shown: (key: string) => boolean }) {
  const t = useT();
  const { supplies, previousRange } = data;
  const main: Figure[] = ([
    { key: 'tile:total', label: 'Расходы за период', value: money(data.total), delta: change(data.total, data.previousTotal), plain: true },
    { key: 'tile:revenue', label: 'Выручка за период', value: money(data.revenue), delta: null },
    { key: 'tile:share', label: 'Доля от выручки', value: share(data.total, data.revenue), delta: null },
  ] as Figure[]).filter(({ key }) => shown(key));
  const counters: Figure[] = ([
    { key: 'tile:average', label: 'В среднем в день', value: money(data.total / Math.max(1, data.range.days)), delta: null },
    { key: 'tile:count', label: 'Платежей', value: String(data.groups.reduce((sum, { count }) => sum + count, 0)), delta: null },
    { key: 'tile:salary', label: 'Зарплата к выплате', value: money(data.unpaidSalary), delta: null, hint: data.unpaidSalary > 0 ? t('начислена, но не выдана') : undefined },
    ...(supplies ? [{ key: 'tile:debt', label: 'Долг за поставки', value: money(supplies.debt), delta: null,
      hint: supplies.debt > 0 ? t('поставки этого периода') : undefined }] : []),
    { key: 'tile:pending', label: 'В открытых сменах', value: money(data.pending), delta: null, hint: data.pending > 0 ? t('войдут после закрытия смены') : undefined },
  ] as Figure[]).filter(({ key }) => shown(key));
  return <SummaryCard main={main} counters={counters} footnote={previousRange && data.previousTotal != null && shown('tile:total') && <>
    {t('Прошлый период')}: {dayLabel(previousRange.from)} — {dayLabel(previousRange.to)}
    {previousRange.cutAt ? ` (${t('до')} ${previousRange.cutAt})` : ''} · {money(data.previousTotal)}
  </>} />;
}

function LatestExpenses({ data }: { data: StatisticsExpenses }) {
  const t = useT();
  const { pathname } = useLocation();
  // Every group brings its newest payments, so the newest of all are among them.
  const latest = data.groups.flatMap((group) => group.operations.map((entry) => ({ ...entry, group: group.name })))
    .sort((left, right) => right.occurredAt.localeCompare(left.occurredAt)).slice(0, LATEST_SHOWN);
  return (
    <Panel title={t('Последние расходы')} note={<Link to={pathname + '?section=finance&view=transactions'} className="font-medium text-primary hover:underline">{t('Транзакции')}</Link>}>
      {!latest.length ? <Empty>{t('Расходов за период нет')}</Empty> : <ul className="divide-y divide-border text-sm">
        {latest.map((entry) => (
          <li key={entry.id} className="flex items-baseline gap-3 py-2.5 first:pt-0 last:pb-0">
            <span className="min-w-0">
              <span className="block truncate font-medium text-text-primary">{t(entry.group)}</span>
              <span className="block truncate text-xs text-text-muted">{[operationDate(entry.occurredAt), entry.party, entry.note].filter(Boolean).join(' · ')}</span>
            </span>
            <span className="ml-auto shrink-0 font-semibold tabular-nums text-text-primary">{money(entry.amount)}</span>
          </li>
        ))}
      </ul>}
    </Panel>
  );
}

/** A new café has no categories, so there is nowhere to post rent or power. */
function UsualCategories() {
  const t = useT();
  const cache = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function add() {
    setBusy(true);
    setError('');
    try {
      for (const name of USUAL_CATEGORIES) {
        try { await api.post('/admin/finance/categories', { name, kind: 'expense', showOnPos: true }); }
        // Added before the connection broke: a second try goes on from there.
        catch (failure) { if (!isAxiosError(failure) || failure.response?.status !== 409) throw failure; }
      }
      // Only now, so that the card stays until every category is there.
      await cache.invalidateQueries({ queryKey: ['admin'] });
    } catch (failure) { setError(apiError(failure)); } finally { setBusy(false); }
  }
  return (
    <section className="card p-4 sm:p-5">
      <h3 className="text-base font-semibold text-text-primary">{t('Заведите статьи расходов')}</h3>
      <p className="mt-1 text-sm text-text-secondary">{t('Чтобы видеть, сколько ушло на аренду или свет, у расхода выбирают статью. Можно сразу добавить обычные для кафе, а потом изменить их в финансах.')}</p>
      <p className="mt-3 text-sm text-text-primary">{USUAL_CATEGORIES.map((name) => t(name)).join(' · ')}</p>
      {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
      <button type="button" className="btn-secondary btn-md mt-4" disabled={busy} onClick={() => void add()}>{t('Добавить эти статьи')}</button>
    </section>
  );
}

function ExpenseTable({ data }: { data: StatisticsExpenses }) {
  const t = useT();
  const { pathname } = useLocation();
  const [open, setOpen] = useState<string | null>(null);
  const compared = data.previousTotal != null;
  if (!data.groups.length) return (
    <section className="card p-4 sm:p-5">
      <Empty>{t('Расходов за период нет. Сюда попадают траты из финансов и кассы, выплаты зарплаты и оплаты поставок.')}</Empty>
    </section>
  );
  return (
    <section className="card min-w-0 p-4 sm:p-5">
      <h3 className="mb-3 text-base font-semibold text-text-primary">{t('Расходы по статьям')}</h3>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-xs text-text-muted">
              <th scope="col" className="pb-2 text-left font-medium">{t('Статья')}</th>
              <th scope="col" className="pb-2 pl-3 text-right font-medium">{t('Сумма')}</th>
              <th scope="col" className="pb-2 pl-3 text-right font-medium">{t('Доля')}</th>
              <th scope="col" className="hidden pb-2 pl-3 text-right font-medium sm:table-cell">{t('От выручки')}</th>
              {compared && <th scope="col" className="hidden pb-2 pl-3 text-right font-medium sm:table-cell">{t('Было')}</th>}
            </tr>
          </thead>
          <tbody>
            {data.groups.map((row) => {
              const expanded = open === row.name;
              return (
                <Fragment key={row.name}>
                  <tr className="border-b border-border last:border-0">
                    <td className="py-2.5">
                      {row.operations.length ? <button type="button" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : row.name)}
                        className="flex min-w-0 items-center gap-2 text-left font-medium text-text-primary">
                        <svg aria-hidden width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
                          className={`shrink-0 text-text-muted transition-transform ${expanded ? 'rotate-90' : ''}`}><path d="m9 5 7 7-7 7" /></svg>
                        {t(row.name)}
                      </button> : <span className="pl-5 text-text-secondary">{t(row.name)}</span>}
                    </td>
                    <td className="whitespace-nowrap py-2.5 pl-3 text-right font-semibold tabular-nums text-text-primary">{money(row.amount)}</td>
                    <td className="py-2.5 pl-3 text-right tabular-nums text-text-secondary">{share(row.amount, data.total)}</td>
                    <td className="hidden py-2.5 pl-3 text-right tabular-nums text-text-secondary sm:table-cell">{share(row.amount, data.revenue)}</td>
                    {compared && <td className="hidden whitespace-nowrap py-2.5 pl-3 text-right tabular-nums text-text-secondary sm:table-cell">{money(row.previous ?? 0)}</td>}
                  </tr>
                  {expanded && <tr className="border-b border-border last:border-0"><td colSpan={compared ? 5 : 4} className="bg-background px-3 py-3 sm:px-5">
                    <GroupDetails row={row} />
                    {row.count > row.operations.length && <Link to={pathname + '?section=finance&view=transactions'}
                      className="mt-3 inline-block font-medium text-primary hover:underline">{t('Все операции — в транзакциях')}</Link>}
                  </td></tr>}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-4 text-xs text-text-muted">{t('Здесь деньги, которые заплатили за период, по дню оплаты. Прибыль считается иначе: продукты входят в неё, когда их продали, а не когда купили.')}</p>
    </section>
  );
}

function GroupDetails({ row }: { row: StatisticsExpenses['groups'][number] }) {
  const t = useT();
  return (
    <>
      {row.parts.length > 0 && <ul className="mb-3 space-y-1.5 border-b border-border pb-3">
        {row.parts.map((part) => <li key={part.name ?? ''} className="flex items-baseline gap-3">
          <span className="min-w-0 truncate font-medium text-text-primary">{part.name ?? t('Без подкатегории')}</span>
          <span className="ml-auto shrink-0 tabular-nums text-text-secondary">{money(part.amount)}</span>
        </li>)}
      </ul>}
      <ul className="space-y-1.5">
        {row.operations.map((entry) => <li key={entry.id} className="flex items-baseline gap-3">
          <span className="w-24 shrink-0 text-text-muted">{operationDate(entry.occurredAt)}</span>
          <span className="min-w-0 text-text-secondary">{[entry.party, entry.purchaseNumber && `${t('поставка')} № ${entry.purchaseNumber}`, entry.note, entry.account].filter(Boolean).join(' · ')}</span>
          <span className="ml-auto shrink-0 tabular-nums text-text-primary">{money(entry.amount)}</span>
        </li>)}
      </ul>
    </>
  );
}
