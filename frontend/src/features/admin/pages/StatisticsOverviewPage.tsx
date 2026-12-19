import { useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Modal } from '@/components/Modal';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { money } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { WorkspacePending } from '../components/WorkspacePending';
import { useStatistics, useStatisticsOverview, type OverviewFigure, type StatisticsOverview, type StatsPeriod } from '../api';
import { ColumnChart, Legend, RankBars, ShareBar, TrendChart, VIZ } from './StatisticsCharts';
import { WorkspaceHeaderActions } from './WorkspaceHeader';
import { useBalances } from './warehouse/api';
import { useListPeriod } from './warehouse/ListPeriodFilter';
import { REPORT_PERIODS } from './warehouse/ReportPeriodFilter';

// Заголовок карточки приготовленных блюд зависит от выбранного периода.
const PREPARED_LABEL: Record<StatsPeriod, string> = {
  today: 'Приготовлено сегодня',
  yesterday: 'Приготовлено вчера',
  week: 'Приготовлено за неделю',
  month: 'Приготовлено за месяц',
  all: 'Приготовлено за всё время',
  custom: 'Приготовлено за период',
};

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const METHOD_LABEL = { cash: 'Наличные', card: 'Карта', qr: 'QR-код', other: 'Другие оплаты' } as const;
const METHOD_COLOR = { cash: VIZ[0], card: VIZ[1], qr: VIZ[2], other: VIZ[3] } as const;
const STOCK_STATE = { enough: '#0aac23', low: '#fbb315', empty: '#dc3c3d' } as const;
const day = new Intl.DateTimeFormat('ru-RU', { timeZone: 'UTC', day: 'numeric', month: 'short' });
const amount = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 });
const dayLabel = (value: string) => day.format(new Date(value + 'T00:00:00Z'));

/** Change against the previous period in percent; null when there is nothing to compare with. */
function change(current: number, previous: number | null | undefined) {
  if (previous == null) return null;
  if (!previous) return current ? 100 : 0;
  return Math.round((current - previous) / Math.abs(previous) * 100);
}

export function StatisticsOverviewPage() {
  const t = useT();
  const { pathname } = useLocation();
  const { canSection, canAction } = usePermissions();
  const { preset, range, filter } = useListPeriod('stats', 'week', t('Период'), REPORT_PERIODS);
  // The legacy dashboard chooses its chart intervals from these preset names.
  const period: StatsPeriod = preset === 'today' || preset === 'yesterday' || preset === 'week'
    || preset === 'month' || preset === 'all' ? preset : 'custom';
  const [viewAll, setViewAll] = useState<{ title: string; columns: Col[]; rows: string[][] } | null>(null);
  const overview = useStatisticsOverview(preset === 'all' ? {} : { from: range.dateFrom, to: range.dateTo });
  const kitchen = useStatistics({
    period,
    from: period === 'custom' ? range.dateFrom : undefined,
    to: period === 'custom' ? range.dateTo : undefined,
  });
  const seeStock = canSection('warehouse');
  const stock = useBalances(new URLSearchParams({ stockFilter: 'low', pageSize: '5' }), seeStock);
  const d = overview.data;
  const prepared = kitchen.data;

  return (
    <div className="space-y-4 overflow-x-hidden">
      <WorkspaceHeaderActions>{filter}</WorkspaceHeaderActions>
      {overview.isError ? <div className="card space-y-3 p-5">
        <p role="alert" className="text-danger">{apiError(overview.error)}</p>
        <button type="button" className="btn-secondary btn-md" onClick={() => void overview.refetch()}>{t('Повторить')}</button>
      </div> : overview.isPending ? <WorkspacePending layout="overview" /> : d && (
        <div className="workspace-stagger space-y-4">
          <Headline data={d} />

          <section className="card p-4 sm:p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <h3 className="text-base font-semibold text-text-primary">{t(d.access.costs ? 'Выручка и прибыль за период' : 'Выручка за период')}</h3>
              {d.access.costs && <Legend items={[{ name: t('Выручка'), color: VIZ[0] }, { name: t('Прибыль'), color: VIZ[2] }]} />}
            </div>
            <TrendChart
              labels={d.series.days.map((point) => point.week ? t('нед.') + ' ' + dayLabel(point.week) : dayLabel(point.date!))}
              series={[{ name: t('Выручка'), color: VIZ[0], values: d.series.days.map(({ revenue }) => revenue) },
                ...(d.access.costs ? [{ name: t('Прибыль'), color: VIZ[2], values: d.series.days.map(({ salesProfit }) => salesProfit ?? 0) }] : [])]}
              format={money} empty={t('Нет оплаченных заказов за период')} />
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            {d.totals.salesCost && d.totals.salesProfit && (
              <Panel title={t('Из чего состоит выручка с товаров')} note={money(d.totals.revenue.products)}>
                {d.totals.revenue.products > 0 ? <ShareBar format={money} parts={[
                  { name: t('Себестоимость продаж'), value: d.totals.salesCost.value, color: VIZ[1] },
                  { name: t('Прибыль'), value: d.totals.salesProfit.value, color: VIZ[2] },
                  ...(d.totals.salesTax > 0 ? [{ name: t('Налог с продаж'), value: d.totals.salesTax, color: VIZ[3] }] : []),
                ]} /> : <Empty>{t('Нет оплаченных заказов за период')}</Empty>}
                {d.totals.salesCost.partial && <p className="mt-3 text-xs text-text-muted">* {t('Без учёта позиций, у которых нет себестоимости')}</p>}
              </Panel>
            )}
            <Panel title={t('Способы оплаты')} note={money(d.totals.revenue.receipts)}>
              {d.payments.some((row) => row.amount > 0) ? <ShareBar format={money} parts={d.payments.map((row) => ({
                name: t(METHOD_LABEL[row.method]), value: row.amount, color: METHOD_COLOR[row.method], note: `${row.checks} ${t('чек.')}`,
              }))} /> : <Empty>{t('Нет оплаченных заказов за период')}</Empty>}
            </Panel>
            <Panel title={t('Выручка по часам')}>
              <ColumnChart format={money} empty={t('Нет оплаченных заказов за период')}
                data={d.series.hours.map(({ hour, revenue, checks }) => ({
                  label: String(hour).padStart(2, '0'), value: revenue, note: `${String(hour).padStart(2, '0')}:00 – ${String((hour + 1) % 24).padStart(2, '0')}:00 · ${checks} ${t('чек.')}`,
                }))} />
            </Panel>
            <Panel title={t('Выручка по дням недели')}>
              <ColumnChart format={money} empty={t('Нет оплаченных заказов за период')}
                data={d.series.weekdays.map(({ weekday, revenue, checks }) => ({ label: t(WEEKDAYS[weekday - 1]), value: revenue, note: `${checks} ${t('чек.')}` }))} />
            </Panel>
            <Panel title={t('Популярные товары')}>
              {d.topProducts.length ? <RankBars rows={d.topProducts.slice(0, 6).map((product) => ({
                key: product.key, name: product.name, note: `${amount.format(product.quantity)} ${t('шт')}`, value: product.revenue, text: money(product.revenue),
                extra: product.profit ? `${t('прибыль')} ${money(product.profit.value)}${product.profit.partial ? '*' : ''}` : undefined,
              }))} /> : <Empty>{t('Нет оплаченных заказов за период')}</Empty>}
            </Panel>
            {seeStock && (
              <Panel title={t('Состояние склада')} note={<Link to={pathname + '?section=warehouse&view=balances'} className="font-medium text-primary hover:underline">{t('Открыть склад')}</Link>}>
                {stock.isError ? <p role="alert" className="text-sm text-danger">{apiError(stock.error)}</p>
                  : !stock.data?.summary ? <Empty>{t('Загрузка…')}</Empty>
                  : !stock.data.summary.positions ? <Empty>{t('На складе пока нет позиций')}</Empty> : (
                    <>
                      {canAction('warehouseCosts') && stock.data.summary.stockValue != null && (
                        <p className="mb-3 text-sm text-text-secondary">
                          {t('Стоимость остатков')}: <b className="text-base font-semibold text-text-primary">{money(stock.data.summary.stockValue)}{stock.data.summary.incompleteStockValue ? '*' : ''}</b>
                        </p>
                      )}
                      <ShareBar format={(value) => `${value} ${t('поз.')}`} parts={[
                        { name: t('В наличии'), value: stock.data.summary.enough, color: STOCK_STATE.enough },
                        { name: t('Заканчивается'), value: stock.data.summary.low, color: STOCK_STATE.low },
                        { name: t('Нет в наличии'), value: stock.data.summary.empty, color: STOCK_STATE.empty },
                      ]} />
                      {stock.data.rows.length > 0 && (
                        <div className="mt-4 border-t border-border pt-3">
                          <p className="mb-2 text-xs font-medium text-text-muted">{t('Скоро закончатся')}</p>
                          <ul className="space-y-1.5 text-sm">
                            {stock.data.rows.map((item) => (
                              <li key={item.id} className="flex items-baseline gap-3">
                                <span className="min-w-0 truncate font-medium text-text-primary">{item.name}</span>
                                <span className="ml-auto shrink-0 text-text-secondary">{amount.format(item.stock)} {t(item.unit)}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {stock.data.summary.incompleteStockValue && canAction('warehouseCosts')
                        && <p className="mt-3 text-xs text-text-muted">* {t('Без учёта позиций, у которых нет себестоимости')}</p>}
                    </>
                  )}
              </Panel>
            )}
          </div>

          {prepared && (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              <Panel title={t('Приготовлено блюд')}>
                <table className="w-full text-sm">
                  <tbody>
                    {[
                      ['Всего приготовлено', `${prepared.prepared.total} ${t('шт')}`],
                      ['В среднем в день', `${prepared.prepared.avgPerDay} ${t('шт')}`],
                      ['Уникальных блюд', String(prepared.prepared.uniqueDishes)],
                      ['Максимум за день', `${prepared.prepared.maxPerDay} ${t('шт')}`],
                    ].map(([label, value]) => (
                      <tr key={label} className="border-b border-border last:border-0">
                        <td className="py-2 font-medium text-text-primary">{t(label)}</td>
                        <td className="py-2 text-right text-text-secondary">{value}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Panel>
              <ListCard
                title={t(PREPARED_LABEL[period])}
                columns={[{ label: t('Блюдо') }, { label: t('Кол-во'), align: 'right' }]}
                rows={prepared.prepared.dishes.map((x) => [x.name, `${x.count} ${t('шт')}`])}
                empty={t('Нет приготовленных блюд за период')}
                onViewAll={setViewAll}
              />
              <ListCard
                title={t('Продано напитков')}
                columns={[{ label: t('Напиток') }, { label: t('Кол-во'), align: 'right' }]}
                rows={prepared.drinks.dishes.map((x) => [x.name, `${x.count} ${t('шт')}`])}
                empty={t('Нет продаж напитков за период')}
                onViewAll={setViewAll}
              />
            </div>
          )}
        </div>
      )}

      <Modal open={!!viewAll} onClose={() => setViewAll(null)} title={viewAll?.title} panelClassName="max-w-md">
        {viewAll && <MiniTable columns={viewAll.columns} rows={viewAll.rows} empty="—" />}
      </Modal>
    </div>
  );
}

/* ---------- Главные показатели периода ---------- */

function Headline({ data }: { data: StatisticsOverview }) {
  const t = useT();
  const { totals, previous } = data;
  const figure = (value: OverviewFigure) => value ? money(value.value) + (value.partial ? '*' : '') : '—';
  const tiles: { label: string; value: string; delta: number | null; plain?: boolean; hint?: string }[] = [
    { label: 'Выручка за период', value: money(totals.revenue.receipts), delta: change(totals.revenue.receipts, previous?.revenue.receipts) },
    ...(totals.salesCost && totals.salesProfit ? [
      { label: 'Себестоимость продаж', value: figure(totals.salesCost), delta: change(totals.salesCost.value, previous?.salesCost?.value), plain: true,
        hint: totals.revenue.products > 0 ? `${Math.round(totals.salesCost.value / totals.revenue.products * 100)}% ${t('от выручки с товаров')}` : undefined },
      { label: 'Прибыль', value: figure(totals.salesProfit), delta: change(totals.salesProfit.value, previous?.salesProfit?.value),
        hint: totals.revenue.products > 0 ? `${t('маржа')} ${Math.round(totals.salesProfit.value / totals.revenue.products * 100)}%` : undefined },
    ] : []),
    { label: 'Чеков', value: String(totals.checks), delta: change(totals.checks, previous?.checks) },
    { label: 'Средний чек', value: money(totals.avgCheck), delta: change(totals.avgCheck, previous?.avgCheck) },
  ];
  return (
    <div>
      <div className={`grid grid-cols-2 gap-3 sm:grid-cols-3 ${tiles.length > 3 ? 'xl:grid-cols-5' : ''}`}>
        {tiles.map(({ label, value, delta, plain, hint }) => (
          <div key={label} className="card min-w-0 p-4">
            <p className="truncate text-[13px] text-text-muted">{t(label)}</p>
            <p className="mt-2 truncate text-[22px] font-semibold leading-none text-text-primary">{value}</p>
            <div className="mt-2.5 flex min-h-[24px] flex-wrap items-center gap-x-2 gap-y-1">
              {delta != null && <TrendPill value={delta} plain={plain} />}
              {hint && <span className="truncate text-xs text-text-muted">{hint}</span>}
            </div>
          </div>
        ))}
      </div>
      {data.previousRange && (
        <p className="mt-2 text-xs text-text-muted">
          {t('Изменение — к предыдущему периоду')}: {dayLabel(data.previousRange.from)} — {dayLabel(data.previousRange.to)}
          {data.previousRange.cutAt ? ` (${t('до')} ${data.previousRange.cutAt})` : ''}
        </p>
      )}
    </div>
  );
}

/* ---------- Карточка-список с «Смотреть все» ---------- */

const LIST_LIMIT = 6;

function ListCard({ title, columns, rows, empty, onViewAll }: {
  title: string; columns: Col[]; rows: string[][]; empty: string;
  onViewAll: (v: { title: string; columns: Col[]; rows: string[][] }) => void;
}) {
  const t = useT();
  return (
    <Panel title={title}>
      <MiniTable columns={columns} rows={rows.slice(0, LIST_LIMIT)} empty={empty} />
      {rows.length > LIST_LIMIT && (
        <button type="button" onClick={() => onViewAll({ title, columns, rows })} className="mt-3 text-sm font-medium text-primary hover:underline">
          {t('Смотреть все')}
        </button>
      )}
    </Panel>
  );
}

/* ---------- Панель и компактная таблица ---------- */

function Panel({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="card min-w-0 p-4 sm:p-5">
      <div className="mb-4 flex items-baseline justify-between gap-3">
        <h3 className="min-w-0 truncate text-base font-semibold text-text-primary">{title}</h3>
        {note != null && <span className="shrink-0 text-sm font-semibold text-text-primary">{note}</span>}
      </div>
      {children}
    </section>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="py-10 text-center text-sm text-text-muted">{children}</p>;
}

type Col = { label: string; align?: 'left' | 'right' };

function MiniTable({ columns, rows, empty }: { columns: Col[]; rows: string[][]; empty: string }) {
  if (rows.length === 0) return <p className="py-8 text-center text-sm text-text-muted">{empty}</p>;
  const cellAlign = (i: number) => (columns[i]?.align === 'right' ? 'text-right' : 'text-left');
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b border-border text-xs text-text-muted">
          {columns.map((c, i) => <th key={c.label} className={`pb-2 font-medium ${cellAlign(i)}`}>{c.label}</th>)}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, ri) => (
          <tr key={ri} className="border-b border-border last:border-0">
            {row.map((cell, ci) => (
              <td key={ci} className={`py-2 ${cellAlign(ci)} ${ci === 0 ? 'font-medium text-text-primary' : 'text-text-secondary'}`}>{cell}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Growth is green and a fall is red; for a cost neither is good or bad, so `plain` keeps it neutral. */
function TrendPill({ value, plain }: { value: number; plain?: boolean }) {
  const flat = value === 0;
  const positive = value > 0;
  const cls = flat || plain ? 'bg-background text-text-muted' : positive ? 'bg-success/10 text-success' : 'bg-danger/10 text-danger';
  return (
    <span className={`inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2 text-[12px] font-semibold leading-none ${cls}`}>
      {!flat && (
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.75" strokeLinecap="round" strokeLinejoin="round" className={positive ? '' : 'rotate-180'}>
          <path d="M12 19V5M5 12l7-7 7 7" />
        </svg>
      )}
      {positive ? '+' : ''}{value}%
    </span>
  );
}
