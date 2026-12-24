import { useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Modal } from '@/components/Modal';
import { useColumnPreference } from '@/hooks/useColumnPreference';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { money } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { ColumnButton } from '../components/ColumnControl';
import { ColumnCheckbox, ColumnPopover } from '../components/ColumnPopover';
import { WorkspacePending } from '../components/WorkspacePending';
import { useStatistics, useStatisticsOverview, type OverviewFigure, type StatisticsOverview, type StatsPeriod } from '../api';
import { ColumnChart, DonutChart, LegendToggle, RankBars, TrendChart, VIZ, VIZ_OTHER } from './StatisticsCharts';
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
const CATEGORY_SLOTS = 6;
const day = new Intl.DateTimeFormat('ru-RU', { timeZone: 'UTC', day: 'numeric', month: 'short' });
const amount = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 });
const dayLabel = (value: string) => day.format(new Date(value + 'T00:00:00Z'));

/** What the owner can switch on and off: headline figures, series of the main chart and whole blocks. */
const TILES = [['tile:revenue', 'Выручка за период'], ['tile:cost', 'Себестоимость продаж'], ['tile:profit', 'Прибыль'], ['tile:checks', 'Чеков'],
  ['tile:avgCheck', 'Средний чек'], ['tile:items', 'Продано товаров'], ['tile:discounts', 'Скидки'], ['tile:refunds', 'Возвраты']] as const;
const BLOCKS = [['trend', 'График за период'], ['categories', 'Продажи по категориям'], ['payments', 'Способы оплаты'],
  ['checks', 'Чеки по дням'], ['hours', 'Выручка по часам'], ['weekdays', 'Выручка по дням недели'], ['top', 'Популярные товары'], ['stock', 'Состояние склада'],
  ['kitchen', 'Приготовлено и напитки']] as const;
const COST_KEYS = new Set(['tile:cost', 'tile:profit']);

/** Change against the previous period in percent; null when there is nothing to compare with. */
function change(current: number, previous: number | null | undefined) {
  if (previous == null) return null;
  // Against zero a percentage says nothing (it would be «+100%» everywhere).
  if (!previous) return null;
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
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [hiddenList, setHiddenList] = useColumnPreference('statistics-overview');
  const hidden = new Set(hiddenList.split(',').filter(Boolean));
  const shown = (key: string) => !hidden.has(key);
  const setShown = (key: string, on: boolean) => {
    const next = new Set(hidden);
    if (on) next.delete(key); else next.add(key);
    setHiddenList([...next].join(','));
  };
  const overview = useStatisticsOverview(preset === 'all' ? {} : { from: range.dateFrom, to: range.dateTo });
  const seeKitchen = shown('kitchen');
  const kitchen = useStatistics({
    period,
    from: period === 'custom' ? range.dateFrom : undefined,
    to: period === 'custom' ? range.dateTo : undefined,
  }, seeKitchen);
  const seeStock = canSection('warehouse');
  const stock = useBalances(new URLSearchParams({ stockFilter: 'low', pageSize: '5' }), seeStock && shown('stock'));
  const d = overview.data;
  const prepared = kitchen.data;
  const costs = d?.access.costs ?? true;
  const available = (key: string) => (costs || !COST_KEYS.has(key)) && (key !== 'stock' || seeStock);
  const none = t('Нет оплаченных заказов за период');

  const series = d ? [
    { key: 'series:revenue', name: t('Выручка'), color: VIZ[0], values: d.series.days.map(({ revenue }) => revenue) },
    ...(d.access.costs ? [
      { key: 'series:cost', name: t('Себестоимость'), color: VIZ[1], values: d.series.days.map(({ salesCost }) => salesCost ?? 0) },
      { key: 'series:profit', name: t('Прибыль'), color: VIZ[2], values: d.series.days.map(({ salesProfit }) => salesProfit ?? 0) },
    ] : []),
  ] : [];
  // At least one line always stays on the chart.
  const visibleSeries = series.some(({ key }) => shown(key)) ? series.filter(({ key }) => shown(key)) : series.slice(0, 1);
  const categories = d ? [
    ...d.categories.slice(0, CATEGORY_SLOTS).map((row, index) => ({ name: row.name, value: row.revenue, color: VIZ[index], note: `${amount.format(row.quantity)} ${t('шт')}` })),
    ...(d.categories.length > CATEGORY_SLOTS ? [{ name: t('Другие'), value: d.categories.slice(CATEGORY_SLOTS).reduce((sum, row) => sum + row.revenue, 0), color: VIZ_OTHER }] : []),
  ] : [];

  return (
    <div className="space-y-4 overflow-x-hidden">
      <WorkspaceHeaderActions>
        <ColumnButton label={t('Показывать на экране')} expanded={!!anchor} onClick={(event) => setAnchor(anchor ? null : event.currentTarget)} />
        {anchor && <ColumnPopover anchor={anchor} title={t('Показывать на экране')} onClose={() => setAnchor(null)} onReset={() => setHiddenList('')}>
          <p className="px-1 pb-1 pt-0.5 text-xs font-medium text-text-muted">{t('Показатели')}</p>
          {TILES.filter(([key]) => available(key)).map(([key, label]) => (
            <ColumnCheckbox key={key} checked={shown(key)} onChange={(checked) => setShown(key, checked)}>{t(label)}</ColumnCheckbox>
          ))}
          <p className="mt-1 border-t border-border px-1 pb-1 pt-2 text-xs font-medium text-text-muted">{t('Диаграммы и блоки')}</p>
          {BLOCKS.filter(([key]) => available(key)).map(([key, label]) => (
            <ColumnCheckbox key={key} checked={shown(key)} onChange={(checked) => setShown(key, checked)}>{t(label)}</ColumnCheckbox>
          ))}
        </ColumnPopover>}
        {filter}
      </WorkspaceHeaderActions>
      {overview.isError ? <div className="card space-y-3 p-5">
        <p role="alert" className="text-danger">{apiError(overview.error)}</p>
        <button type="button" className="btn-secondary btn-md" onClick={() => void overview.refetch()}>{t('Повторить')}</button>
      </div> : overview.isPending ? <WorkspacePending layout="overview" /> : d && (
        <div className="workspace-stagger space-y-4">
          <Headline data={d} shown={shown} />

          {shown('trend') && (
            <section className="card p-4 sm:p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <h3 className="text-base font-semibold text-text-primary">{t('График за период')}</h3>
                {series.length > 1 && <LegendToggle onToggle={(key) => setShown(key, !shown(key))}
                  items={series.map(({ key, name, color }) => ({ key, name, color, on: visibleSeries.some((item) => item.key === key) }))} />}
              </div>
              <TrendChart labels={d.series.days.map((point) => point.week ? t('нед.') + ' ' + dayLabel(point.week) : dayLabel(point.date!))}
                series={visibleSeries} format={money} empty={none} />
            </section>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            {shown('categories') && (
              <Panel title={t('Продажи по категориям')}>
                {categories.some(({ value }) => value > 0) ? <DonutChart parts={categories} format={money} total={t('Всего')} /> : <Empty>{none}</Empty>}
              </Panel>
            )}
            {shown('payments') && (
              <Panel title={t('Способы оплаты')}>
                {d.payments.some((row) => row.amount > 0) ? <DonutChart format={money} total={t('Всего')} parts={d.payments.map((row) => ({
                  name: t(METHOD_LABEL[row.method]), value: row.amount, color: METHOD_COLOR[row.method], note: `${row.checks} ${t('чек.')}`,
                }))} /> : <Empty>{none}</Empty>}
              </Panel>
            )}
            {shown('checks') && (
              <Panel title={t('Чеки по дням')} note={`${d.totals.checks} ${t('чек.')}`}>
                <ColumnChart values format={(value) => `${value} ${t('чек.')}`} empty={none} color={VIZ[2]}
                  data={d.series.days.map((point) => ({ label: dayLabel(point.week ?? point.date!), value: point.checks, note: `${t('средний чек')} ${money(point.avgCheck)}` }))} />
              </Panel>
            )}
            {shown('hours') && (
              <Panel title={t('Выручка по часам')}>
                <ColumnChart format={money} empty={none}
                  data={d.series.hours.map(({ hour, revenue, checks }) => ({
                    label: String(hour).padStart(2, '0'), value: revenue, note: `${String(hour).padStart(2, '0')}:00 – ${String((hour + 1) % 24).padStart(2, '0')}:00 · ${checks} ${t('чек.')}`,
                  }))} />
              </Panel>
            )}
            {shown('weekdays') && (
              <Panel title={t('Выручка по дням недели')}>
                <ColumnChart values format={money} empty={none}
                  data={d.series.weekdays.map(({ weekday, revenue, checks }) => ({ label: t(WEEKDAYS[weekday - 1]), value: revenue, note: `${checks} ${t('чек.')}` }))} />
              </Panel>
            )}
            {shown('top') && (
              <Panel title={t('Популярные товары')}>
                {d.topProducts.length ? <RankBars rows={d.topProducts.slice(0, 6).map((product) => ({
                  key: product.key, name: product.name, note: `${amount.format(product.quantity)} ${t('шт')}`, value: product.revenue, text: money(product.revenue),
                  extra: product.profit ? `${t('прибыль')} ${money(product.profit.value)}${product.profit.partial ? '*' : ''}` : undefined,
                }))} /> : <Empty>{none}</Empty>}
              </Panel>
            )}
            {seeStock && shown('stock') && (
              <Panel title={t('Состояние склада')} note={<Link to={pathname + '?section=warehouse&view=balances'} className="font-medium text-primary hover:underline">{t('Открыть склад')}</Link>}>
                {stock.isError ? <p role="alert" className="text-sm text-danger">{apiError(stock.error)}</p>
                  : !stock.data?.summary ? <Empty>{t('Загрузка…')}</Empty>
                  : !stock.data.summary.positions ? <Empty>{t('На складе пока нет позиций')}</Empty> : (
                    <>
                      <DonutChart format={(value) => `${value} ${t('поз.')}`} total={t('Позиций')} parts={[
                        { name: t('В наличии'), value: stock.data.summary.enough, color: STOCK_STATE.enough },
                        { name: t('Заканчивается'), value: stock.data.summary.low, color: STOCK_STATE.low },
                        { name: t('Нет в наличии'), value: stock.data.summary.empty, color: STOCK_STATE.empty },
                      ]} />
                      {canAction('warehouseCosts') && stock.data.summary.stockValue != null && (
                        <p className="mt-4 border-t border-border pt-3 text-sm text-text-secondary">
                          {t('Стоимость остатков')}: <b className="text-base font-semibold text-text-primary">{money(stock.data.summary.stockValue)}{stock.data.summary.incompleteStockValue ? '*' : ''}</b>
                        </p>
                      )}
                      {stock.data.rows.length > 0 && (
                        <div className="mt-3 border-t border-border pt-3">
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
                        && <p className="mt-3 text-xs text-text-muted">* {t('У части товара нет подтверждённой цены: он посчитан по последней известной')}</p>}
                    </>
                  )}
              </Panel>
            )}
          </div>

          {seeKitchen && prepared && (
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

type Figure = { key: string; label: string; value: string; delta: number | null; plain?: boolean; hint?: string; color?: string };

/**
 * Итоги периода одной карточкой, как остальные блоки обзора: сверху деньги (выручка, себестоимость, прибыль)
 * с полосой долей выручки с товаров, ниже — счётчики. Чистая прибыль — подпись под прибылью, и только когда
 * она отличается: иначе это та же цифра второй раз.
 */
function Headline({ data, shown }: { data: StatisticsOverview; shown: (key: string) => boolean }) {
  const t = useT();
  const { totals, previous } = data;
  const figure = (value: OverviewFigure) => value ? money(value.value) + (value.partial ? '*' : '') : '—';
  const products = totals.revenue.products;
  const share = (value: number) => products > 0 ? Math.round(value / products * 100) : null;
  const cost = totals.salesCost, profit = totals.salesProfit, net = totals.netProfit;
  const netHint = net && profit && Math.abs(net.value - profit.value) >= 0.01
    ? `${t('чистая')} ${figure(net)} · ${t('после расходов и потерь')}` : undefined;
  const main: Figure[] = ([
    { key: 'tile:revenue', label: 'Выручка за период', value: money(totals.revenue.receipts), delta: change(totals.revenue.receipts, previous?.revenue.receipts), color: VIZ[0] },
    ...(cost && profit ? [
      { key: 'tile:cost', label: 'Себестоимость', value: figure(cost), delta: change(cost.value, previous?.salesCost?.value), plain: true, color: VIZ[1],
        hint: share(cost.value) == null ? undefined : `${share(cost.value)}% ${t('от выручки с товаров')}` },
      { key: 'tile:profit', label: 'Прибыль', value: figure(profit), delta: change(profit.value, previous?.salesProfit?.value), color: VIZ[2],
        hint: [share(profit.value) == null ? null : `${t('маржа')} ${share(profit.value)}%`, netHint].filter(Boolean).join(' · ') || undefined },
    ] : []),
  ] as Figure[]).filter(({ key }) => shown(key));
  const counters: Figure[] = ([
    { key: 'tile:checks', label: 'Чеков', value: String(totals.checks), delta: change(totals.checks, previous?.checks) },
    { key: 'tile:avgCheck', label: 'Средний чек', value: money(totals.avgCheck), delta: change(totals.avgCheck, previous?.avgCheck) },
    { key: 'tile:items', label: 'Продано товаров', value: `${amount.format(totals.itemsSold)} ${t('шт')}`, delta: change(totals.itemsSold, previous?.itemsSold) },
    { key: 'tile:discounts', label: 'Скидки', value: money(totals.discounts), delta: change(totals.discounts, previous?.discounts), plain: true },
    { key: 'tile:refunds', label: 'Возвраты', value: money(totals.refunds.amount), delta: change(totals.refunds.amount, previous?.refunds.amount), plain: true,
      hint: totals.refunds.checks ? `${totals.refunds.checks} ${t('чек.')}` : undefined },
  ] as Figure[]).filter(({ key }) => shown(key));
  const bar = cost && profit && products > 0 && shown('tile:cost') && shown('tile:profit') ? [
    { name: t('Себестоимость'), value: Math.max(0, cost.value), color: VIZ[1] },
    { name: t('Прибыль'), value: Math.max(0, profit.value), color: VIZ[2] },
    ...(totals.salesTax > 0 ? [{ name: t('Налог с продаж'), value: totals.salesTax, color: VIZ[3] }] : []),
  ] : null;
  if (!main.length && !counters.length) return null;
  const columns = ({ 1: 'sm:grid-cols-1', 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-3' } as Record<number, string>)[main.length] ?? 'sm:grid-cols-3';
  const partial = (cost?.partial || profit?.partial) && main.some(({ key }) => key !== 'tile:revenue');
  return (
    <section className="card min-w-0 p-4 sm:p-5" aria-label={t('Итоги периода')}>
      {main.length > 0 && (
        <div className={`grid grid-cols-2 gap-x-4 gap-y-4 ${columns}`}>
          {main.map((item, index) => (
            <div key={item.key} className={`min-w-0 ${main.length === 3 && index === 0 ? 'col-span-2 sm:col-span-1' : ''}
              ${index > 0 ? 'sm:border-l sm:border-border sm:pl-5' : ''} ${(main.length === 3 ? index === 2 : index === 1) ? 'border-l border-border pl-4' : ''}`}>
              <p className="flex items-center gap-1.5 truncate text-[13px] text-text-muted">
                {bar && item.key !== 'tile:revenue' && <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: item.color }} />}
                {t(item.label)}
              </p>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <span className="truncate text-[24px] font-semibold leading-tight text-text-primary sm:text-[26px]">{item.value}</span>
                {item.delta != null && <TrendPill value={item.delta} plain={item.plain} />}
              </div>
              {item.hint && <p className="mt-1 truncate text-xs text-text-muted">{item.hint}</p>}
            </div>
          ))}
        </div>
      )}
      {bar && (
        <div className="mt-4">
          <div className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-background" role="img"
            aria-label={bar.map(({ name, value }) => `${name}: ${money(value)}`).join(', ')}>
            {bar.filter(({ value }) => value > 0).map(({ name, value, color }) => (
              <span key={name} className="h-full min-w-[3px]" style={{ width: `${value / bar.reduce((sum, part) => sum + part.value, 0) * 100}%`, background: color }} />
            ))}
          </div>
          <p className="mt-1.5 flex flex-wrap gap-x-3 text-xs text-text-muted">
            <span>{t('Выручка с товаров')} {money(products)}</span>
            {totals.salesTax > 0 && <span className="flex items-center gap-1.5"><span aria-hidden className="h-2 w-2 rounded-[2px]" style={{ background: VIZ[3] }} />{t('налог с продаж')} {money(totals.salesTax)}</span>}
          </p>
        </div>
      )}
      {counters.length > 0 && (
        <div className={`grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-3 lg:grid-cols-5 ${main.length ? 'mt-5 border-t border-border pt-4' : ''}`}>
          {counters.map((item) => (
            <div key={item.key} className="min-w-0">
              <p className="truncate text-[12px] text-text-muted">{t(item.label)}</p>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="truncate text-[17px] font-semibold leading-tight text-text-primary">{item.value}</span>
                {item.delta != null && <TrendPill value={item.delta} plain={item.plain} />}
              </div>
              {item.hint && <p className="mt-0.5 truncate text-xs text-text-muted">{item.hint}</p>}
            </div>
          ))}
        </div>
      )}
      {(data.previousRange && previous || partial) && (
        <p className="mt-4 text-xs text-text-muted">
          {data.previousRange && previous && <>
            {t('Изменение — к предыдущему периоду')}: {dayLabel(data.previousRange.from)} — {dayLabel(data.previousRange.to)}
            {data.previousRange.cutAt ? ` (${t('до')} ${data.previousRange.cutAt})` : ''}
          </>}
          {partial && <span className="block">* {t('У части товара нет подтверждённой цены: он посчитан по последней известной')}</span>}
        </p>
      )}
    </section>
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
