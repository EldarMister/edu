import { AdminLoadingSkeleton } from './AdminLoadingSkeleton';
import { ScrollView, View } from '@/components/themed';
import React, { useMemo, useRef, useState } from 'react';
import { LayoutChangeEvent, PanResponder, StyleSheet, useWindowDimensions } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Text } from '@/components/typography';
import Svg, { Circle, Defs, G, Line, LinearGradient, Path, Stop, Text as SvgText } from 'react-native-svg';
import { colors, fontSize, radius, spacing, useThemeColor, useThemeColors } from '@/theme';
import { money } from '@/utils/format';
import { FastPressable } from '@/components/FastPressable';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { Button } from '@/components/ui';
import { AnchoredSelectScope } from '@/components/Select';
import { useColumnPreference } from '@/hooks/useColumnPreference';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import type { StatisticsView } from '@/navigation/adminWorkspaceNavigation';
import {
  useStatistics, useStatisticsOverview, useStatisticsReports,
  type OverviewFigure, type StatisticsOverview, type StatsDashboard, type StatsPeriod,
} from '@/services/api/admin';
import { useBalances } from '@/services/api/warehousePurchasing';
import { warehouseLocalTime } from '@/utils/warehouseTiming';
import { StatisticsReport } from './StatisticsReport';
import { ChartTouchScope, ColumnChart, DonutChart, LegendToggle, RankBars, TrendChart, useViz } from './StatisticsCharts';
import { overviewChange as change, overviewDay as dayLabel } from './statisticsOverview';
import { ColumnCheckbox, ColumnMenu } from './ColumnPopover';
import { REPORT_PERIODS, ReportPeriodFilter, reportPeriodRange, type ReportPeriodPreset } from './ReportPeriodFilter';
import { WorkspaceHeaderActions } from './WorkspaceHeader';
import { useStatsProduct } from './StatisticsPeriodContext';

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
const METHOD_SLOT = { cash: 0, card: 1, qr: 2, other: 3 } as const;
const STOCK_STATE = { enough: '#0aac23', low: '#fbb315', empty: '#dc3c3d' } as const;
const CATEGORY_SLOTS = 6;
const amount = (value: number) => value.toLocaleString('ru-RU', { maximumFractionDigits: 3 });

/** What the owner can switch on and off: headline figures, series of the main chart and whole blocks. */
const TILES = [['tile:revenue', 'Выручка за период'], ['tile:cost', 'Себестоимость продаж'], ['tile:profit', 'Прибыль'], ['tile:checks', 'Чеков'],
  ['tile:avgCheck', 'Средний чек'], ['tile:items', 'Продано товаров'], ['tile:discounts', 'Скидки'], ['tile:refunds', 'Возвраты']] as const;
const BLOCKS = [['trend', 'График за период'], ['categories', 'Продажи по категориям'], ['payments', 'Способы оплаты'],
  ['checks', 'Чеки по дням'], ['hours', 'Выручка по часам'], ['weekdays', 'Выручка по дням недели'], ['top', 'Популярные товары'], ['stock', 'Состояние склада'],
  ['kitchen', 'Приготовлено и напитки']] as const;
const COST_KEYS = new Set(['tile:cost', 'tile:profit']);

/** Статистика владельца — порт PWA StatisticsOverviewPage и StatisticsPage (период в шапке раздела, как в PWA). */
export function StatisticsScreen({ view = 'overview' }: { view?: Exclude<StatisticsView, 'taxes' | 'abc' | 'receipts'> }) {
  const t = useT();
  const { width } = useWindowDimensions();
  const today = useMemo(() => warehouseLocalTime().date, []);
  const [preset, setPreset] = useState<ReportPeriodPreset>('week');
  // PWA useListPeriod: a custom period starts from the last 30 days until one is picked.
  const [from, setFrom] = useState(() => reportPeriodRange('month', today).dateFrom ?? today);
  const [to, setTo] = useState(today);
  const range = reportPeriodRange(preset, today, from, to);
  const overview = view === 'overview';
  const statsProduct = useStatsProduct();
  const reportsQ = useStatisticsReports({
    period: preset === 'all' ? 'all' : 'custom', from: range.dateFrom, to: range.dateTo,
  }, !overview);
  const periodFilter = <ReportPeriodFilter label="Период" allCaption="За всё время" today={today} preset={preset} presets={REPORT_PERIODS}
    range={range}
    onPreset={(value) => setPreset(value)}
    onRange={(start, end) => { setFrom(start); setTo(end); setPreset('custom'); }} />;

  return (
    <AnchoredSelectScope>
    <SheetScrollView contentContainerStyle={[styles.content, width >= 1024 && styles.contentWide]} showsVerticalScrollIndicator={false}>
      {overview ? <StatisticsOverviewView preset={preset} range={range} periodFilter={periodFilter} />
        : reportsQ.isError ? <>
          <WorkspaceHeaderActions>{periodFilter}</WorkspaceHeaderActions>
          <ErrorCard error={reportsQ.error} onRetry={() => void reportsQ.refetch()} />
        </> : !reportsQ.data ? <>
          <WorkspaceHeaderActions>{periodFilter}</WorkspaceHeaderActions>
          <AdminLoadingSkeleton />
        </> : <View key={view}>
          <StatisticsReport key={view} view={view} data={reportsQ.data} periodFilter={periodFilter}
            product={statsProduct?.product} onClearProduct={statsProduct?.clearProduct}
            before={view === 'sales' && reportsQ.data.sales.length > 0 ? <>
              <Text style={[styles.panelTitle, styles.chartTitle]} translate>Выручка за период</Text>
              <RevenueChart data={[...reportsQ.data.sales].sort((a, b) => a.date.localeCompare(b.date))
                .map(({ date, revenue }) => ({ label: date, amount: revenue }))} />
            </> : undefined} />
        </View>}
    </SheetScrollView>
    </AnchoredSelectScope>
  );
}

function ErrorCard({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return <View style={styles.errorCard}>
    <Text style={styles.errorText} accessibilityRole="alert">{apiError(error)}</Text>
    <Button title="Повторить" variant="secondary" size="md" onPress={onRetry} />
  </View>;
}

/** Обзор владельца — порт PWA StatisticsOverviewPage: итоги периода одной карточкой, диаграммы, склад и кухня. */
function StatisticsOverviewView({ preset, range, periodFilter }: {
  preset: ReportPeriodPreset; range: { dateFrom?: string; dateTo?: string }; periodFilter: React.ReactNode;
}) {
  const t = useT();
  const { width } = useWindowDimensions();
  const narrow = width < 640;
  const { canSection, canAction } = usePermissions();
  const navigation = useNavigation<{ navigate: (screen: 'Admin', params: object) => void }>();
  const { viz, other } = useViz();
  // The legacy dashboard chooses its chart intervals from these preset names.
  const period: StatsPeriod = preset === 'today' || preset === 'yesterday' || preset === 'week'
    || preset === 'month' || preset === 'all' ? preset : 'custom';
  const [viewAll, setViewAll] = useState<{ title: string; columns: Col[]; rows: string[][] } | null>(null);
  const [hiddenList, setHiddenList] = useColumnPreference<string>('statistics-overview', []);
  const hidden = new Set(hiddenList);
  const shown = (key: string) => !hidden.has(key);
  const setShown = (key: string, on: boolean) => {
    const next = new Set(hidden);
    if (on) next.delete(key); else next.add(key);
    setHiddenList([...next]);
  };
  const overviewQ = useStatisticsOverview(preset === 'all' ? {} : { from: range.dateFrom, to: range.dateTo });
  const seeKitchen = shown('kitchen');
  const kitchen = useStatistics({
    period,
    from: period === 'custom' ? range.dateFrom : undefined,
    to: period === 'custom' ? range.dateTo : undefined,
  }, seeKitchen);
  const seeStock = canSection('warehouse');
  const stockParams = useMemo(() => new URLSearchParams({ stockFilter: 'low', pageSize: '5' }), []);
  const stock = useBalances(stockParams, seeStock && shown('stock'));
  const d = overviewQ.data;
  const prepared = kitchen.data;
  const costs = d?.access.costs ?? true;
  const available = (key: string) => (costs || !COST_KEYS.has(key)) && (key !== 'stock' || seeStock);
  const none = t('Нет оплаченных заказов за период');
  const panelColumns = width >= 1024 ? 2 : 1;

  const series = d ? [
    { key: 'series:revenue', name: t('Выручка'), color: viz[0], values: d.series.days.map(({ revenue }) => revenue) },
    ...(d.access.costs ? [
      { key: 'series:cost', name: t('Себестоимость'), color: viz[1], values: d.series.days.map(({ salesCost }) => salesCost ?? 0) },
      { key: 'series:profit', name: t('Прибыль'), color: viz[2], values: d.series.days.map(({ salesProfit }) => salesProfit ?? 0) },
    ] : []),
  ] : [];
  // At least one line always stays on the chart.
  const visibleSeries = series.some(({ key }) => shown(key)) ? series.filter(({ key }) => shown(key)) : series.slice(0, 1);
  const categories = d ? [
    ...d.categories.slice(0, CATEGORY_SLOTS).map((row, index) => ({ name: row.name, value: row.revenue, color: viz[index], note: `${amount(row.quantity)} ${t('шт')}` })),
    ...(d.categories.length > CATEGORY_SLOTS ? [{ name: t('Другие'), value: d.categories.slice(CATEGORY_SLOTS).reduce((sum, row) => sum + row.revenue, 0), color: other }] : []),
  ] : [];
  const summary = stock.data?.summary;

  const panels = d ? [
    shown('categories') ? <Panel key="categories" title={t('Продажи по категориям')}>
      {categories.some(({ value }) => value > 0) ? <DonutChart parts={categories} format={money} total={t('Всего')} wide={!narrow} /> : <Empty>{none}</Empty>}
    </Panel> : null,
    shown('payments') ? <Panel key="payments" title={t('Способы оплаты')}>
      {d.payments.some((row) => row.amount > 0) ? <DonutChart format={money} total={t('Всего')} wide={!narrow} parts={d.payments.map((row) => ({
        name: t(METHOD_LABEL[row.method]), value: row.amount, color: viz[METHOD_SLOT[row.method]], note: `${row.checks} ${t('чек.')}`,
      }))} /> : <Empty>{none}</Empty>}
    </Panel> : null,
    shown('checks') ? <Panel key="checks" title={t('Чеки по дням')} note={`${d.totals.checks} ${t('чек.')}`}>
      <ColumnChart values format={(value) => `${value} ${t('чек.')}`} empty={none} color={viz[2]}
        data={d.series.days.map((point) => ({ label: dayLabel(point.week ?? point.date ?? ''), value: point.checks, note: `${t('средний чек')} ${money(point.avgCheck)}` }))} />
    </Panel> : null,
    shown('hours') ? <Panel key="hours" title={t('Выручка по часам')}>
      <ColumnChart format={money} empty={none}
        data={d.series.hours.map(({ hour, revenue, checks }) => ({
          label: String(hour).padStart(2, '0'), value: revenue,
          note: `${String(hour).padStart(2, '0')}:00 – ${String((hour + 1) % 24).padStart(2, '0')}:00 · ${checks} ${t('чек.')}`,
        }))} />
    </Panel> : null,
    shown('weekdays') ? <Panel key="weekdays" title={t('Выручка по дням недели')}>
      <ColumnChart values format={money} empty={none}
        data={d.series.weekdays.map(({ weekday, revenue, checks }) => ({ label: t(WEEKDAYS[weekday - 1]), value: revenue, note: `${checks} ${t('чек.')}` }))} />
    </Panel> : null,
    shown('top') ? <Panel key="top" title={t('Популярные товары')}>
      {d.topProducts.length ? <RankBars rows={d.topProducts.slice(0, 6).map((product) => ({
        key: product.key, name: product.name, note: `${amount(product.quantity)} ${t('шт')}`, value: product.revenue, text: money(product.revenue),
        extra: product.profit ? `${t('прибыль')} ${money(product.profit.value)}${product.profit.partial ? '*' : ''}` : undefined,
      }))} /> : <Empty>{none}</Empty>}
    </Panel> : null,
    seeStock && shown('stock') ? <Panel key="stock" title={t('Состояние склада')} note={<FastPressable accessibilityRole="link"
      onPress={() => navigation.navigate('Admin', { section: 'warehouse', view: 'balances' })}>
      <Text style={styles.panelLink} translate>Открыть склад</Text>
    </FastPressable>}>
      {stock.isError ? <Text style={styles.stockError} accessibilityRole="alert">{apiError(stock.error)}</Text>
        : !summary ? <Empty>{t('Загрузка…')}</Empty>
        : !summary.positions ? <Empty>{t('На складе пока нет позиций')}</Empty> : <>
          <DonutChart format={(value) => `${value} ${t('поз.')}`} total={t('Позиций')} wide={!narrow} parts={[
            { name: t('В наличии'), value: summary.enough, color: STOCK_STATE.enough },
            { name: t('Заканчивается'), value: summary.low, color: STOCK_STATE.low },
            { name: t('Нет в наличии'), value: summary.empty, color: STOCK_STATE.empty },
          ]} />
          {canAction('warehouseCosts') && summary.stockValue != null ? <Text style={styles.stockValue}>
            {t('Стоимость остатков')}: <Text style={styles.stockValueFigure}>{money(summary.stockValue)}{summary.incompleteStockValue ? '*' : ''}</Text>
          </Text> : null}
          {stock.data && stock.data.rows.length > 0 ? <View style={styles.stockSoon}>
            <Text style={styles.stockSoonTitle} translate>Скоро закончатся</Text>
            {stock.data.rows.map((item) => <View key={item.id} style={styles.stockRow}>
              <Text style={styles.stockName} numberOfLines={1}>{item.name}</Text>
              <Text style={styles.stockAmount}>{amount(item.stock)} {t(item.unit)}</Text>
            </View>)}
          </View> : null}
          {summary.incompleteStockValue && canAction('warehouseCosts')
            ? <Text style={styles.stockNote}>* {t('Без учёта позиций, у которых нет себестоимости')}</Text> : null}
        </>}
    </Panel> : null,
  ].filter(Boolean) : [];

  return <>
    <WorkspaceHeaderActions>
      <ColumnMenu label="Показывать на экране" title="Показывать на экране" onReset={() => setHiddenList([])}>
        <Text style={styles.menuSection} translate>Показатели</Text>
        {TILES.filter(([key]) => available(key)).map(([key, label]) => (
          <ColumnCheckbox key={key} checked={shown(key)} onChange={(checked) => setShown(key, checked)}>{label}</ColumnCheckbox>
        ))}
        <Text style={[styles.menuSection, styles.menuSectionNext]} translate>Диаграммы и блоки</Text>
        {BLOCKS.filter(([key]) => available(key)).map(([key, label]) => (
          <ColumnCheckbox key={key} checked={shown(key)} onChange={(checked) => setShown(key, checked)}>{label}</ColumnCheckbox>
        ))}
      </ColumnMenu>
      {periodFilter}
    </WorkspaceHeaderActions>
    {overviewQ.isError ? <ErrorCard error={overviewQ.error} onRetry={() => void overviewQ.refetch()} />
      : !d ? <AdminLoadingSkeleton /> : <ChartTouchScope>
        <View style={styles.overview}>
          <Headline data={d} shown={shown} />

          {shown('trend') ? <View style={[styles.panel, !narrow && styles.panelWide]}>
            <View style={styles.trendHead}>
              <Text style={styles.trendTitle} translate>График за период</Text>
              {series.length > 1 ? <LegendToggle onToggle={(key) => setShown(key, !shown(key))}
                items={series.map(({ key, name, color }) => ({ key, name, color, on: visibleSeries.some((item) => item.key === key) }))} /> : null}
            </View>
            <TrendChart labels={d.series.days.map((point) => point.week ? t('нед.') + ' ' + dayLabel(point.week) : dayLabel(point.date ?? ''))}
              series={visibleSeries} format={money} empty={none} />
          </View> : null}

          {panels.length ? <DashboardGrid columns={panelColumns} gap={16}>{panels}</DashboardGrid> : null}

          {seeKitchen && prepared ? <DashboardGrid columns={width >= 1280 ? 3 : !narrow ? 2 : 1} gap={16}>
            <Panel title={t('Приготовлено блюд')}>
              <MiniTable
                columns={[{ label: '' }, { label: '', align: 'right' }]}
                rows={[
                  ['Всего приготовлено', `${prepared.prepared.total} ${t('шт')}`],
                  ['В среднем в день', `${prepared.prepared.avgPerDay} ${t('шт')}`],
                  ['Уникальных блюд', String(prepared.prepared.uniqueDishes)],
                  ['Максимум за день', `${prepared.prepared.maxPerDay} ${t('шт')}`],
                ]}
                empty="Нет приготовленных блюд за период"
                hideHeader
                translateFirst
              />
            </Panel>
            <ListCard
              title={t(PREPARED_LABEL[period])}
              columns={[{ label: 'Блюдо' }, { label: 'Кол-во', align: 'right' }]}
              rows={prepared.prepared.dishes.map((item) => [item.name, `${item.count} ${t('шт')}`])}
              empty="Нет приготовленных блюд за период"
              onViewAll={setViewAll}
            />
            <ListCard
              title={t('Продано напитков')}
              columns={[{ label: 'Напиток' }, { label: 'Кол-во', align: 'right' }]}
              rows={prepared.drinks.dishes.map((item) => [item.name, `${item.count} ${t('шт')}`])}
              empty="Нет продаж напитков за период"
              onViewAll={setViewAll}
            />
          </DashboardGrid> : null}
        </View>
      </ChartTouchScope>}
    <BottomSheet visible={!!viewAll} onClose={() => setViewAll(null)} title={viewAll?.title} maxHeight="92%"
      presentation={narrow ? 'bottom' : 'dialog'} centerInViewport={!narrow} hideHandle={!narrow}
      panelStyle={narrow ? undefined : { maxWidth: 448, borderBottomLeftRadius: 16, borderBottomRightRadius: 16 }}>
      {viewAll ? <MiniTable columns={viewAll.columns} rows={viewAll.rows} empty="—" /> : null}
    </BottomSheet>
  </>;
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
  const { width } = useWindowDimensions();
  const sm = width >= 640;
  const lg = width >= 1024;
  const { viz } = useViz();
  const { totals, previous } = data;
  const figure = (value: OverviewFigure) => value ? money(value.value) + (value.partial ? '*' : '') : '—';
  const products = totals.revenue.products;
  const share = (value: number) => products > 0 ? Math.round(value / products * 100) : null;
  const cost = totals.salesCost, profit = totals.salesProfit, net = totals.netProfit;
  const netHint = net && profit && Math.abs(net.value - profit.value) >= 0.01
    ? `${t('чистая')} ${figure(net)} · ${t('после расходов и потерь')}` : undefined;
  const main: Figure[] = ([
    { key: 'tile:revenue', label: 'Выручка за период', value: money(totals.revenue.receipts), delta: change(totals.revenue.receipts, previous?.revenue.receipts), color: viz[0] },
    ...(cost && profit ? [
      { key: 'tile:cost', label: 'Себестоимость', value: figure(cost), delta: change(cost.value, previous?.salesCost?.value), plain: true, color: viz[1],
        hint: share(cost.value) == null ? undefined : `${share(cost.value)}% ${t('от выручки с товаров')}` },
      { key: 'tile:profit', label: 'Прибыль', value: figure(profit), delta: change(profit.value, previous?.salesProfit?.value), color: viz[2],
        hint: [share(profit.value) == null ? null : `${t('маржа')} ${share(profit.value)}%`, netHint].filter(Boolean).join(' · ') || undefined },
    ] : []),
  ] as Figure[]).filter(({ key }) => shown(key));
  const counters: Figure[] = ([
    { key: 'tile:checks', label: 'Чеков', value: String(totals.checks), delta: change(totals.checks, previous?.checks) },
    { key: 'tile:avgCheck', label: 'Средний чек', value: money(totals.avgCheck), delta: change(totals.avgCheck, previous?.avgCheck) },
    { key: 'tile:items', label: 'Продано товаров', value: `${amount(totals.itemsSold)} ${t('шт')}`, delta: change(totals.itemsSold, previous?.itemsSold) },
    { key: 'tile:discounts', label: 'Скидки', value: money(totals.discounts), delta: change(totals.discounts, previous?.discounts), plain: true },
    { key: 'tile:refunds', label: 'Возвраты', value: money(totals.refunds.amount), delta: change(totals.refunds.amount, previous?.refunds.amount), plain: true,
      hint: totals.refunds.checks ? `${totals.refunds.checks} ${t('чек.')}` : undefined },
  ] as Figure[]).filter(({ key }) => shown(key));
  const bar = cost && profit && products > 0 && shown('tile:cost') && shown('tile:profit') ? [
    { name: t('Себестоимость'), value: Math.max(0, cost.value), color: viz[1] },
    { name: t('Прибыль'), value: Math.max(0, profit.value), color: viz[2] },
    ...(totals.salesTax > 0 ? [{ name: t('Налог с продаж'), value: totals.salesTax, color: viz[3] }] : []),
  ] : null;
  if (!main.length && !counters.length) return null;
  const partial = (cost?.partial || profit?.partial) && main.some(({ key }) => key !== 'tile:revenue');
  const barTotal = bar ? bar.reduce((sum, part) => sum + part.value, 0) : 0;
  // A phone has two columns: with three figures the revenue takes a whole row, the other two share the next one.
  const mainRows = sm ? [main] : main.length === 3 ? [main.slice(0, 1), main.slice(1)] : [main.slice(0, 2)];
  const counterColumns = lg ? 5 : sm ? 3 : 2;

  const mainFigure = (item: Figure, divided: boolean) => <View key={item.key} style={[styles.figure, divided && (sm ? styles.figureDividedWide : styles.figureDivided)]}>
    <View style={styles.figureLabelRow}>
      {bar && item.key !== 'tile:revenue' ? <View style={[styles.figureSwatch, { backgroundColor: item.color }]} /> : null}
      <Text style={styles.figureLabel} numberOfLines={1} translate>{item.label}</Text>
    </View>
    <View style={styles.figureValueRow}>
      <Text style={[styles.figureValue, sm && styles.figureValueWide]} numberOfLines={1}>{item.value}</Text>
      {item.delta != null ? <TrendPill value={item.delta} plain={item.plain} /> : null}
    </View>
    {item.hint ? <Text style={styles.figureHint} numberOfLines={1}>{item.hint}</Text> : null}
  </View>;

  return <View style={[styles.panel, sm && styles.panelWide]} accessibilityLabel={t('Итоги периода')}>
    {main.length ? <View style={styles.figureRows}>
      {mainRows.map((row, rowIndex) => <View key={rowIndex} style={styles.figureRow}>
        {row.map((item, index) => mainFigure(item, rowIndex + index > 0 && (sm || index > 0)))}
        {/* One figure on a phone keeps half the width, as in a two-column grid. */}
        {!sm && row.length === 1 && main.length < 3 ? <View style={styles.figure} /> : null}
      </View>)}
    </View> : null}
    {bar ? <View style={styles.shareBlock}>
      <View style={styles.shareBar} accessibilityRole="image" accessibilityLabel={bar.map(({ name, value }) => `${name}: ${money(value)}`).join(', ')}>
        {bar.filter(({ value }) => value > 0).map(({ name, value, color }) => <View key={name}
          style={[styles.sharePart, { flexGrow: value / barTotal, backgroundColor: color }]} />)}
      </View>
      <View style={styles.shareLegend}>
        <Text style={styles.shareText}>{t('Выручка с товаров')} {money(products)}</Text>
        {totals.salesTax > 0 ? <View style={styles.shareTax}>
          <View style={[styles.shareSwatch, { backgroundColor: viz[3] }]} />
          <Text style={styles.shareText}>{t('налог с продаж')} {money(totals.salesTax)}</Text>
        </View> : null}
      </View>
    </View> : null}
    {counters.length ? <View style={[styles.counters, main.length ? styles.countersBelow : null]}>
      {Array.from({ length: Math.ceil(counters.length / counterColumns) }, (_, row) => <View key={row} style={styles.figureRow}>
        {Array.from({ length: counterColumns }, (_, column) => {
          const item = counters[row * counterColumns + column];
          return item ? <View key={item.key} style={styles.figure}>
            <Text style={styles.counterLabel} numberOfLines={1} translate>{item.label}</Text>
            <View style={styles.counterValueRow}>
              <Text style={styles.counterValue} numberOfLines={1}>{item.value}</Text>
              {item.delta != null ? <TrendPill value={item.delta} plain={item.plain} /> : null}
            </View>
            {item.hint ? <Text style={styles.counterHint} numberOfLines={1}>{item.hint}</Text> : null}
          </View> : <View key={column} style={styles.figure} />;
        })}
      </View>)}
    </View> : null}
    {data.previousRange && previous || partial ? <View style={styles.headlineNote}>
      {data.previousRange && previous ? <Text style={styles.headlineNoteText}>
        {t('Изменение — к предыдущему периоду')}: {dayLabel(data.previousRange.from)} — {dayLabel(data.previousRange.to)}
        {data.previousRange.cutAt ? ` (${t('до')} ${data.previousRange.cutAt})` : ''}
      </Text> : null}
      {partial ? <Text style={styles.headlineNoteText}>* {t('Без учёта позиций, у которых нет себестоимости')}</Text> : null}
    </View> : null}
  </View>;
}

/* ---------- KPI ---------- */

export function DashboardGrid({ columns, gap = 12, children }: { columns: number; gap?: number; children: React.ReactNode }) {
  const items = React.Children.toArray(children);
  const rowCount = Math.ceil(items.length / columns);
  return (
    <View style={{ gap }}>
      {Array.from({ length: rowCount }, (_, row) => (
        <View key={row} style={{ flexDirection: 'row', gap }}>
          {Array.from({ length: columns }, (_, column) => (
            <View key={column} style={{ flex: 1, minWidth: 0 }}>
              {items[row * columns + column]}
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

/** Growth is green and a fall is red; for a cost neither is good or bad, so `plain` keeps it neutral. */
function TrendPill({ value, plain = false }: { value: number; plain?: boolean }) {
  const mapColor = useThemeColor();
  const flat = value === 0;
  const positive = value > 0;
  const neutral = flat || plain;
  const bg = neutral ? colors.background : positive ? colors.successSoft : colors.dangerSoft;
  const fg = neutral ? colors.textMuted : positive ? colors.success : colors.danger;
  return (
    <View style={[styles.trendPill, { backgroundColor: bg }]}>
      {!flat ? <Svg width={11} height={11} viewBox="0 0 24 24" fill="none" style={positive ? undefined : styles.trendDown}>
        <Path d="M12 19V5M5 12l7-7 7 7" stroke={mapColor(fg)} strokeWidth={2.75} strokeLinecap="round" strokeLinejoin="round" />
      </Svg> : null}
      <Text style={[styles.trendText, { color: fg }]}>
        {positive ? '+' : ''}
        {value}%
      </Text>
    </View>
  );
}

function Empty({ children }: { children: string }) {
  return <Text style={styles.panelEmpty}>{children}</Text>;
}

/* ---------- Панель и таблица ---------- */

function Panel({ title, note, children }: { title: string; note?: React.ReactNode; children: React.ReactNode }) {
  const { width } = useWindowDimensions();
  return (
    <View style={[styles.panel, width >= 640 && styles.panelWide]}>
      <View style={styles.panelHead}>
        <Text style={styles.panelHeadTitle} numberOfLines={1} translate>{title}</Text>
        {note == null ? null : typeof note === 'string' ? <Text style={styles.panelNote}>{note}</Text> : note}
      </View>
      {children}
    </View>
  );
}

const LIST_LIMIT = 6;

function ListCard({
  title,
  columns,
  rows,
  empty,
  onViewAll,
}: {
  title: string;
  columns: Col[];
  rows: string[][];
  empty: string;
  onViewAll: (value: { title: string; columns: Col[]; rows: string[][] }) => void;
}) {
  return (
    <Panel title={title}>
      <MiniTable columns={columns} rows={rows.slice(0, LIST_LIMIT)} empty={empty} />
      {rows.length > LIST_LIMIT ? (
        <FastPressable onPress={() => onViewAll({ title, columns, rows })} style={styles.viewAllButton}>
          <Text style={styles.viewAllText} translate>Смотреть все</Text>
        </FastPressable>
      ) : null}
    </Panel>
  );
}

type Col = { label: string; align?: 'left' | 'right' };

function MiniTable({
  columns,
  rows,
  footer,
  empty,
  hideHeader = false,
  translateFirst = false,
}: {
  columns: Col[];
  rows: string[][];
  footer?: string[];
  empty: string;
  hideHeader?: boolean;
  translateFirst?: boolean;
}) {
  if (rows.length === 0) return <Text style={styles.tableEmpty} translate>{empty}</Text>;
  const cellStyle = (i: number, kind: 'head' | 'first' | 'rest') => [
    styles.cell,
    columns[i]?.align === 'right' ? styles.cellRight : styles.cellLeft,
    kind === 'head' ? styles.cellHead : kind === 'first' ? styles.cellPrimary : styles.cellSecondary,
  ];
  const colFlex = (i: number) => (i === 0 ? styles.colGrow : styles.colAuto);
  return (
    <View style={{ marginTop: spacing.sm }}>
      {!hideHeader ? (
        <View style={[styles.row, styles.rowHead]}>
          {columns.map((c, i) => (
            <View key={`${c.label}-${i}`} style={colFlex(i)}>
              <Text style={cellStyle(i, 'head')} translate>{c.label}</Text>
            </View>
          ))}
        </View>
      ) : null}
      {rows.map((r, ri) => (
        <View key={ri} style={[styles.row, ri < rows.length - 1 && styles.rowBorder]}>
          {r.map((cell, ci) => (
            <View key={ci} style={colFlex(ci)}>
              <Text style={cellStyle(ci, ci === 0 ? 'first' : 'rest')} translate={translateFirst && ci === 0}>{cell}</Text>
            </View>
          ))}
        </View>
      ))}
      {footer ? (
        <View style={[styles.row, styles.rowFooter]}>
          {footer.map((cell, ci) => (
            <View key={ci} style={colFlex(ci)}>
              <Text style={[cellStyle(ci, ci === 0 ? 'first' : 'rest'), styles.cellFooter]}>{cell}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/* ---------- График выручки (SVG) ---------- */

export function RevenueChart({ data, stock = false }: { data: StatsDashboard['revenueSeries']; stock?: boolean }) {
  const palette = useThemeColors();
  const [width, setWidth] = useState(320);
  const [hover, setHover] = useState<number | null>(null);
  const widthRef = useRef(320);
  const dataRef = useRef(data);
  dataRef.current = data;

  const onLayout = (e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    if (w > 0) {
      widthRef.current = w;
      setWidth(w);
    }
  };

  const n = data.length;
  const W = Math.max(280, Math.round(width));
  const H = stock ? (W < 480 ? 230 : 270) : (W < 480 ? 246 : 292);
  const padL = 50;
  const padR = 18;
  const padT = 20;
  const padB = 36;

  const max = Math.max(1, ...data.map((p) => p.amount));
  const niceMax = niceCeil(max);
  const xAt = (i: number) => padL + (i * (W - padL - padR)) / Math.max(1, n - 1);
  const yAt = (v: number) => padT + (1 - v / niceMax) * (H - padT - padB);

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (e) => updateHover(e.nativeEvent.locationX),
      onPanResponderMove: (e) => updateHover(e.nativeEvent.locationX),
      onPanResponderRelease: () => setHover(null),
      onPanResponderTerminate: () => setHover(null),
    }),
  ).current;

  function updateHover(locationX: number) {
    const w = widthRef.current;
    const count = dataRef.current.length;
    if (count === 0 || w <= 0) return;
    const vbX = (locationX / w) * Math.max(280, Math.round(w));
    let nearest = 0;
    let best = Infinity;
    for (let i = 0; i < count; i++) {
      const dist = Math.abs(padL + (i * (Math.max(280, Math.round(w)) - padL - padR)) / Math.max(1, count - 1) - vbX);
      if (dist < best) {
        best = dist;
        nearest = i;
      }
    }
    setHover(nearest);
  }

  if (n === 0) return <Text style={[styles.tableEmpty, { paddingVertical: 80 }]} translate>{stock ? 'Нет данных для графика' : 'Нет данных за период'}</Text>;

  const pts = data.map((p, i) => [xAt(i), yAt(p.amount)] as const);
  const line = smoothPath(pts);
  const area = `${line} L ${xAt(n - 1)} ${H - padB} L ${xAt(0)} ${H - padB} Z`;
  // Для нулевой/малой выручки округлённые деления могут совпасть (0, 0, 1, 1, 1).
  // Убираем повторы, чтобы SVG не получал одинаковые ключи и не дёргался при ререндере.
  const ticks = [...new Set([0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(niceMax * t)))];

  const maxLabels = W < 480 ? 5 : 7;
  const step = Math.max(1, Math.ceil(n / maxLabels));
  const xLabelIdx = data.map((_, i) => i).filter((i) => i % step === 0);
  const lastIdx = n - 1;
  if (lastIdx - (xLabelIdx[xLabelIdx.length - 1] ?? 0) >= step) xLabelIdx.push(lastIdx);

  const hi = hover != null ? data[hover] : null;
  const tipW = 120;
  const tipLeft = hover != null ? Math.min(Math.max(xAt(hover) - tipW / 2, 4), W - tipW - 4) : 0;
  const tipTop = hi != null ? Math.max(yAt(hi.amount) - 62, 0) : 0;

  return (
    <View style={{ width: '100%' }} onLayout={onLayout} {...pan.panHandlers}>
      <Svg width="100%" height={H} viewBox={`0 0 ${W} ${H}`}>
        <Defs>
          <LinearGradient id="rev-fill" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor="#005BFF" stopOpacity="0.18" />
            <Stop offset="58%" stopColor="#005BFF" stopOpacity="0.055" />
            <Stop offset="100%" stopColor="#005BFF" stopOpacity="0" />
          </LinearGradient>
        </Defs>

        {ticks.map((tk) => {
          const yy = yAt(tk);
          return (
            <G key={`tick-${tk}`}>
              <Line x1={padL} x2={W - padR} y1={yy} y2={yy} stroke={palette.raised} strokeWidth={0.8} />
              <SvgText x={padL - 12} y={yy + 4} textAnchor="end" fontSize={11} fontFamily="Inter_500Medium" fill={palette.textLight}>
                {shortMoney(tk)}
              </SvgText>
            </G>
          );
        })}

        <Path d={area} fill="url(#rev-fill)" />
        <Path d={line} fill="none" stroke={palette.link} strokeWidth={2.8} strokeLinejoin="round" strokeLinecap="round" />

        {xLabelIdx.map((i) => (
          <SvgText key={i} x={xAt(i)} y={H - 10} textAnchor="middle" fontSize={11} fontFamily="Inter_500Medium" fill={palette.textLight}>
            {formatAxisLabel(data[i].label)}
          </SvgText>
        ))}

        {hi && hover != null ? (
          <G>
            <Line
              x1={xAt(hover)}
              x2={xAt(hover)}
              y1={padT}
              y2={H - padB}
              stroke={palette.border}
              strokeWidth={0.9}
              strokeDasharray="3 6"
            />
            <Circle cx={xAt(hover)} cy={yAt(hi.amount)} r={9} fill={palette.link} opacity={0.1} />
            <Circle cx={xAt(hover)} cy={yAt(hi.amount)} r={5.4} fill={palette.card} stroke={palette.link} strokeWidth={2.6} />
          </G>
        ) : null}
      </Svg>

      {hi && hover != null ? (
        <View style={[styles.tooltip, { left: tipLeft, top: tipTop, width: tipW }]} pointerEvents="none">
          <Text style={styles.tooltipLabel} numberOfLines={1} translate>
            {formatTooltipLabel(hi.label)}
          </Text>
          <Text style={styles.tooltipValue} numberOfLines={1}>
            {money(hi.amount)}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/* ---------- Утилиты ---------- */

function smoothPath(pts: readonly (readonly [number, number])[]): string {
  if (pts.length < 2) return pts.length ? `M ${pts[0][0]} ${pts[0][1]}` : '';
  let d = `M ${pts[0][0]} ${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[i + 1];
    const cx = (x0 + x1) / 2;
    d += ` C ${cx} ${y0}, ${cx} ${y1}, ${x1} ${y1}`;
  }
  return d;
}

function niceCeil(v: number): number {
  if (v <= 0) return 1;
  const mag = Math.pow(10, Math.floor(Math.log10(v)));
  const norm = v / mag;
  const step = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
  return step * mag;
}

function shortMoney(value: number): string {
  if (value >= 1_000_000) return `${trim(value / 1_000_000)}M`;
  if (value >= 1000) return `${trim(value / 1000)}k`;
  return String(value);
}
function trim(nm: number) {
  return Number(nm.toFixed(1)).toString();
}

function formatAxisLabel(raw: string): string {
  if (/^\d{2}:\d{2}$/.test(raw)) return raw;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const dt = new Date(`${raw}T00:00:00`);
    return Number.isNaN(dt.getTime()) ? raw : dt.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
  }
  if (/^\d{4}-\d{2}$/.test(raw)) {
    const dt = new Date(`${raw}-01T00:00:00`);
    return Number.isNaN(dt.getTime()) ? raw : dt.toLocaleDateString('ru-RU', { month: 'short', year: '2-digit' });
  }
  return raw;
}

function formatTooltipLabel(raw: string): string {
  if (/^\d{2}:\d{2}$/.test(raw)) return raw;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const dt = new Date(`${raw}T00:00:00`);
    return Number.isNaN(dt.getTime()) ? raw : dt.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
  }
  if (/^\d{4}-\d{2}$/.test(raw)) {
    const dt = new Date(`${raw}-01T00:00:00`);
    return Number.isNaN(dt.getTime()) ? raw : dt.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' });
  }
  return raw;
}

function localYmd(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

const styles = StyleSheet.create({
  // PWA AdminApp main: p-4 lg:p-6.
  content: { padding: spacing.lg, gap: 16 },
  contentWide: { padding: 24 },
  periodToolbar: { gap: 12 },
  periodToolbarWide: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' },
  reportPeriod: { minWidth: 150, height: 40, borderRadius: radius.sm },
  loading: { paddingVertical: 60, alignItems: 'center' },
  errorCard: { gap: 12, padding: 20, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.card },
  errorText: { color: colors.danger, fontSize: fontSize.sm },

  periodTabs: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    backgroundColor: colors.background,
    borderRadius: radius.md,
    padding: 4,
  },
  periodTab: { borderRadius: radius.sm, paddingVertical: spacing.sm, paddingHorizontal: 16, alignItems: 'center' },
  periodTabActive: {
    backgroundColor: colors.white,
    shadowColor: '#0F172A',
    shadowOpacity: 0.06,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  periodTabText: { fontSize: 14, fontWeight: '500', color: colors.textMuted },
  periodTabTextActive: { color: colors.primary },
  dateRange: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  dateInput: {
    flex: 1,
    height: 42,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.white,
    paddingHorizontal: spacing.md,
    fontSize: fontSize.sm,
    color: colors.textPrimary,
  },
  dateDash: { fontSize: fontSize.sm, color: colors.textMuted },

  // PWA TrendPill: h-6 rounded-full px-2 text-[12px].
  trendPill: { flexShrink: 0, flexDirection: 'row', alignItems: 'center', gap: 4, height: 24, borderRadius: radius.pill, paddingHorizontal: 8 },
  trendDown: { transform: [{ rotate: '180deg' }] },
  trendText: { fontSize: 12, lineHeight: 14, fontWeight: '600' },

  overview: { gap: 16 },
  chartTitle: { marginBottom: 16 },
  panelWide: { padding: 20 },
  panelHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, marginBottom: 16 },
  panelHeadTitle: { flex: 1, minWidth: 0, fontSize: 16, fontWeight: '600', color: colors.textPrimary },
  panelNote: { flexShrink: 0, fontSize: 14, fontWeight: '600', color: colors.textPrimary },
  panelLink: { fontSize: 14, fontWeight: '500', color: colors.primary },
  panelEmpty: { paddingVertical: 40, textAlign: 'center', fontSize: 14, color: colors.textMuted },
  trendHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 16, rowGap: 8, marginBottom: 12 },
  trendTitle: { fontSize: 16, fontWeight: '600', color: colors.textPrimary },
  menuSection: { paddingHorizontal: 4, paddingTop: 2, paddingBottom: 4, fontSize: 12, fontWeight: '500', color: colors.textMuted },
  menuSectionNext: { marginTop: 4, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.border },

  figureRows: { gap: 16 },
  figureRow: { flexDirection: 'row', gap: 16 },
  figure: { flex: 1, minWidth: 0 },
  figureDivided: { borderLeftWidth: 1, borderLeftColor: colors.border, paddingLeft: 16 },
  figureDividedWide: { borderLeftWidth: 1, borderLeftColor: colors.border, paddingLeft: 20 },
  figureLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  figureSwatch: { width: 10, height: 10, borderRadius: 3 },
  figureLabel: { flexShrink: 1, fontSize: 13, color: colors.textMuted },
  figureValueRow: { marginTop: 6, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 10, rowGap: 4 },
  figureValue: { flexShrink: 1, fontSize: 24, lineHeight: 30, fontWeight: '600', color: colors.textPrimary },
  figureValueWide: { fontSize: 26, lineHeight: 32 },
  figureHint: { marginTop: 4, fontSize: 12, color: colors.textMuted },
  shareBlock: { marginTop: 16 },
  shareBar: { flexDirection: 'row', gap: 2, height: 8, width: '100%', overflow: 'hidden', borderRadius: radius.pill, backgroundColor: colors.background },
  sharePart: { height: '100%', minWidth: 3, flexBasis: 0 },
  shareLegend: { marginTop: 6, flexDirection: 'row', flexWrap: 'wrap', columnGap: 12 },
  shareTax: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  shareSwatch: { width: 8, height: 8, borderRadius: 2 },
  shareText: { fontSize: 12, color: colors.textMuted },
  counters: { gap: 16 },
  countersBelow: { marginTop: 20, paddingTop: 16, borderTopWidth: 1, borderTopColor: colors.border },
  counterLabel: { fontSize: 12, color: colors.textMuted },
  counterValueRow: { marginTop: 4, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 4 },
  counterValue: { flexShrink: 1, fontSize: 17, lineHeight: 21, fontWeight: '600', color: colors.textPrimary },
  counterHint: { marginTop: 2, fontSize: 12, color: colors.textMuted },
  headlineNote: { marginTop: 16 },
  headlineNoteText: { fontSize: 12, lineHeight: 16, color: colors.textMuted },

  stockError: { fontSize: 14, color: colors.danger },
  stockValue: { marginTop: 16, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.border, fontSize: 14, color: colors.textSecondary },
  stockValueFigure: { fontSize: 16, fontWeight: '600', color: colors.textPrimary },
  stockSoon: { marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.border, gap: 6 },
  stockSoonTitle: { marginBottom: 2, fontSize: 12, fontWeight: '500', color: colors.textMuted },
  stockRow: { flexDirection: 'row', alignItems: 'baseline', gap: 12 },
  stockName: { flex: 1, minWidth: 0, fontSize: 14, fontWeight: '500', color: colors.textPrimary },
  stockAmount: { flexShrink: 0, fontSize: 14, color: colors.textSecondary },
  stockNote: { marginTop: 12, fontSize: 12, color: colors.textMuted },

  panel: {
    flexGrow: 1,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    borderRadius: radius.md,
    padding: spacing.lg,
  },
  panelHeadRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 16, marginBottom: 16 },
  revenueMeta: { flexDirection: 'row', alignItems: 'baseline', gap: 12 },
  revenueTotal: { fontSize: 16, fontWeight: '600', color: colors.textPrimary },
  panelTitle: { fontSize: fontSize.md, fontWeight: '600', color: colors.textPrimary, marginBottom: spacing.md },
  panelMeta: { fontSize: fontSize.sm, fontWeight: '500', color: colors.textMuted, marginBottom: spacing.md },

  tableEmpty: { paddingVertical: 32, textAlign: 'center', fontSize: fontSize.sm, color: colors.textMuted },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.sm, gap: spacing.sm },
  rowHead: { borderBottomWidth: 1, borderBottomColor: colors.border, paddingTop: 0, paddingBottom: 8 },
  rowBorder: { borderBottomWidth: 1, borderBottomColor: colors.border },
  rowFooter: { borderTopWidth: 1, borderTopColor: colors.border },
  colGrow: { flex: 1, minWidth: 0 },
  colAuto: { flexShrink: 0 },
  cell: { fontSize: fontSize.sm },
  cellLeft: { textAlign: 'left' },
  cellRight: { textAlign: 'right' },
  cellHead: { fontSize: fontSize.xs, fontWeight: '500', color: colors.textMuted },
  cellPrimary: { fontWeight: '500', color: colors.textPrimary },
  cellSecondary: { color: colors.textSecondary },
  cellFooter: { fontWeight: '700', color: colors.textPrimary },
  viewAllButton: { alignSelf: 'flex-start', marginTop: spacing.md, paddingVertical: 2 },
  viewAllText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.primary },

  tooltip: {
    position: 'absolute',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 10,
    shadowColor: '#0F172A',
    shadowOpacity: 0.12,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
  },
  tooltipLabel: { fontSize: 11, lineHeight: 11, fontWeight: '500', color: colors.textMuted },
  tooltipValue: { marginTop: 6, fontSize: 15, lineHeight: 15, fontWeight: '600', color: colors.textPrimary },
});
