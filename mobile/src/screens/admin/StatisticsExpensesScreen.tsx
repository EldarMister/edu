import React, { useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useQueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { AnchoredSelectScope } from '@/components/Select';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { api, apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useStatisticsExpenses, type StatisticsExpenses } from '@/services/api/admin';
import { colors } from '@/theme';
import { money } from '@/utils/format';
import { AdminLoadingSkeleton } from './AdminLoadingSkeleton';
import { REPORT_PERIODS, ReportPeriodFilter } from './ReportPeriodFilter';
import { useRoom } from './reportSurface';
import {
  BlockSettings, blockStyles, Card, DashboardGrid, Empty, ErrorCard, Panel, SummaryCard, useShownBlocks, type Figure,
} from './StatisticsBlocks';
import { ChartTouchScope, DonutChart, LegendToggle, TrendChart, useViz } from './StatisticsCharts';
import { expenseParts, expenseShare as share, latestExpenses, operationDate, USUAL_CATEGORIES } from './statisticsExpenses';
import { overviewChange as change, overviewDay as dayLabel } from './statisticsOverview';
import { useStatsPeriod } from './StatisticsPeriodContext';
import { tableLayout } from './tableLayout';
import { WorkspaceHeaderActions } from './WorkspaceHeader';

const LATEST_SHOWN = 8;

/** What the owner can switch on and off, as on the overview. */
const TILES = [['tile:total', 'Расходы за период'], ['tile:revenue', 'Выручка за период'], ['tile:share', 'Доля от выручки'],
  ['tile:average', 'В среднем в день'], ['tile:count', 'Платежей'], ['tile:salary', 'Зарплата к выплате'], ['tile:debt', 'Долг за поставки'],
  ['tile:pending', 'В открытых сменах']] as const;
const BLOCKS = [['trend', 'График за период'], ['parts', 'На что ушли деньги'], ['latest', 'Последние расходы'], ['table', 'Расходы по статьям']] as const;

/** Port of PWA StatisticsExpensesPage: where the money went — rent, power, salaries, products — by the day it was paid. */
export function StatisticsExpensesScreen() {
  const t = useT();
  const { width } = useWindowDimensions();
  const narrow = width < 640;
  const { canEditSection } = usePermissions();
  const mayEdit = canEditSection('finance');
  const navigation = useNavigation<{ navigate: (screen: 'Admin', params: object) => void }>();
  const { viz } = useViz();
  const { preset, range, today, onPreset, onRange } = useStatsPeriod('currentMonth');
  const { shown, setShown, reset } = useShownBlocks('statistics-expenses');
  const report = useStatisticsExpenses(preset === 'all' ? {} : { from: range.dateFrom, to: range.dateTo });
  const d = report.data;
  const none = t('Расходов за период нет');
  const series = d ? [
    { key: 'series:expenses', name: t('Расходы'), color: viz[1], values: d.series.map(({ amount }) => amount) },
    { key: 'series:revenue', name: t('Выручка'), color: viz[0], values: d.series.map(({ revenue }) => revenue) },
  ] : [];
  // At least one line always stays on the chart.
  const visibleSeries = series.some(({ key }) => shown(key)) ? series.filter(({ key }) => shown(key)) : series.slice(0, 1);
  const transactions = { section: 'finance', view: 'transactions' };
  const openTransactions = () => navigation.navigate('Admin', transactions);

  return <AnchoredSelectScope>
    <SheetScrollView contentContainerStyle={[blockStyles.content, narrow && blockStyles.contentPhone]} showsVerticalScrollIndicator={false}>
      <WorkspaceHeaderActions>
        {mayEdit ? <Button title="Добавить расход" size="md" style={styles.headerButton}
          onPress={() => navigation.navigate('Admin', { ...transactions, editor: 'financeTransaction' })} /> : null}
        <BlockSettings shown={shown} setShown={setShown} onReset={reset} groups={[
          { title: 'Показатели', items: TILES.filter(([key]) => key !== 'tile:debt' || !d || !!d.supplies) },
          { title: 'Диаграммы и блоки', items: [...BLOCKS] },
        ]} />
        <ReportPeriodFilter label="Период" allCaption="За всё время" today={today} preset={preset} presets={REPORT_PERIODS}
          range={range} onPreset={onPreset} onRange={onRange} />
      </WorkspaceHeaderActions>
      {report.isError ? <ErrorCard error={report.error} onRetry={() => void report.refetch()} />
        : !d ? <AdminLoadingSkeleton /> : <ChartTouchScope>
          <View style={blockStyles.blocks}>
            <Headline data={d} shown={shown} />
            {mayEdit && !d.hasCategories ? <UsualCategories /> : null}
            {shown('trend') ? <Card>
              <View style={blockStyles.trendHead}>
                <Text style={blockStyles.title} translate>График за период</Text>
                <LegendToggle onToggle={(key) => setShown(key, !shown(key))}
                  items={series.map(({ key, name, color }) => ({ key, name, color, on: visibleSeries.some((item) => item.key === key) }))} />
              </View>
              <TrendChart labels={d.series.map((point) => point.week ? t('нед.') + ' ' + dayLabel(point.week) : dayLabel(point.date ?? ''))}
                series={visibleSeries} format={money} empty={none} />
            </Card> : null}
            {shown('parts') || shown('latest') ? <DashboardGrid columns={width >= 1024 ? 2 : 1} gap={16}>
              {shown('parts') ? <PartsPanel key="parts" data={d} wide={!narrow} /> : null}
              {shown('latest') ? <LatestExpenses key="latest" data={d} onTransactions={openTransactions} /> : null}
            </DashboardGrid> : null}
            {shown('table') ? <ExpenseTable data={d} onTransactions={openTransactions} /> : null}
          </View>
        </ChartTouchScope>}
    </SheetScrollView>
  </AnchoredSelectScope>;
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
  return <SummaryCard main={main} counters={counters} footnote={[previousRange && data.previousTotal != null && shown('tile:total')
    && `${t('Прошлый период')}: ${dayLabel(previousRange.from)} — ${dayLabel(previousRange.to)}`
      + `${previousRange.cutAt ? ` (${t('до')} ${previousRange.cutAt})` : ''} · ${money(data.previousTotal)}`]} />;
}

function PartsPanel({ data, wide }: { data: StatisticsExpenses; wide: boolean }) {
  const t = useT();
  const palette = useViz();
  return <Panel title="На что ушли деньги">
    {data.total > 0 ? <DonutChart parts={expenseParts(data.groups, t, palette)} format={money} total={t('Потрачено')} wide={wide} />
      : <Empty>{t('Расходов за период нет')}</Empty>}
  </Panel>;
}

function LatestExpenses({ data, onTransactions }: { data: StatisticsExpenses; onTransactions: () => void }) {
  const t = useT();
  const latest = latestExpenses(data.groups, LATEST_SHOWN);
  return <Panel title="Последние расходы" note={<FastPressable accessibilityRole="link" hitSlop={8} onPress={onTransactions}>
    <Text style={blockStyles.link} translate>Транзакции</Text>
  </FastPressable>}>
    {!latest.length ? <Empty>{t('Расходов за период нет')}</Empty> : latest.map((entry, index) => <View key={entry.id}
      style={[styles.latest, index === 0 ? styles.latestFirst : styles.latestNext, index === latest.length - 1 && styles.latestLast]}>
      <View style={styles.grow}>
        <Text style={styles.strong} numberOfLines={1} translate>{entry.group}</Text>
        <Text style={styles.note} numberOfLines={1}>{[operationDate(entry.occurredAt), entry.party, entry.note].filter(Boolean).join(' · ')}</Text>
      </View>
      <Text style={styles.amount}>{money(entry.amount)}</Text>
    </View>)}
  </Panel>;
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
  return <Card>
    <Text style={blockStyles.title} translate>Заведите статьи расходов</Text>
    <Text style={styles.usualText} translate>
      Чтобы видеть, сколько ушло на аренду или свет, у расхода выбирают статью. Можно сразу добавить обычные для кафе, а потом изменить их в финансах.
    </Text>
    <Text style={styles.usualList}>{USUAL_CATEGORIES.map((name) => t(name)).join(' · ')}</Text>
    {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
    <Button title="Добавить эти статьи" variant="secondary" size="md" disabled={busy} style={styles.usualButton} onPress={() => void add()} />
  </Card>;
}

/** What the arrow of a row takes beside its name; 12 of its 20 px are the padding other columns have. */
const ARROW_ROOM = 8;

function ExpenseTable({ data, onTransactions }: { data: StatisticsExpenses; onTransactions: () => void }) {
  const t = useT();
  const wide = useWindowDimensions().width >= 640;
  const { room, onLayout } = useRoom();
  const [open, setOpen] = useState<string | null>(null);
  if (!data.groups.length) return <Card>
    <Empty>{t('Расходов за период нет. Сюда попадают траты из финансов и кассы, выплаты зарплаты и оплаты поставок.')}</Empty>
  </Card>;
  type Group = StatisticsExpenses['groups'][number];
  const columns: { label: string; value: (row: Group) => string; strong?: boolean }[] = [
    { label: 'Сумма', value: (row) => money(row.amount), strong: true },
    { label: 'Доля', value: (row) => share(row.amount, data.total) },
    ...(wide ? [{ label: 'От выручки', value: (row: Group) => share(row.amount, data.revenue) }] : []),
    ...(wide && data.previousTotal != null ? [{ label: 'Было', value: (row: Group) => money(row.previous ?? 0) }] : []),
  ];
  // As in the PWA, figures take a line each and the name gets the rest of the row.
  const [, ...widths] = tableLayout([{ header: t('Статья'), cells: data.groups.map(({ name }) => t(name)), wrap: true },
    ...columns.map(({ label, value }) => ({ header: t(label), cells: data.groups.map(value) }))],
  { padding: 12, headerSize: 12, cellSize: 14 }).widths(room - ARROW_ROOM);
  return <Card>
    <Text style={[blockStyles.title, styles.tableTitle]} translate>Расходы по статьям</Text>
    <View onLayout={onLayout}>
      <View style={[styles.row, styles.head]}>
        <Text style={[styles.headText, styles.grow]} translate>Статья</Text>
        {columns.map(({ label }, index) => <Text key={label} style={[styles.headText, styles.figure, { width: widths[index] }]} translate>{label}</Text>)}
      </View>
      {data.groups.map((row, index) => {
        const expanded = open === row.name;
        const last = index === data.groups.length - 1;
        return <React.Fragment key={row.name}>
          <View style={[styles.row, styles.cell, (expanded || !last) && styles.border]}>
            {row.operations.length ? <FastPressable accessibilityRole="button" accessibilityState={{ expanded }} style={[styles.name, styles.grow]}
              onPress={() => setOpen(expanded ? null : row.name)}>
              <View style={expanded && styles.arrowOpen}><PwaIcon name="chevronRight" size={12} color={colors.textMuted} /></View>
              <Text style={[styles.strong, styles.grow]} translate>{row.name}</Text>
            </FastPressable> : <Text style={[styles.secondary, styles.grow, styles.nameOnly]} translate>{row.name}</Text>}
            {columns.map(({ label, value, strong }, column) => <Text key={label}
              style={[strong ? styles.amount : styles.secondary, styles.figure, { width: widths[column] }]}>{value(row)}</Text>)}
          </View>
          {expanded ? <View style={[styles.details, wide && styles.detailsWide, !last && styles.border]}>
            <GroupDetails row={row} />
            {row.count > row.operations.length ? <FastPressable accessibilityRole="link" style={styles.allOperations} onPress={onTransactions}>
              <Text style={blockStyles.link} translate>Все операции — в транзакциях</Text>
            </FastPressable> : null}
          </View> : null}
        </React.Fragment>;
      })}
    </View>
    <Text style={styles.tableNote} translate>
      Здесь деньги, которые заплатили за период, по дню оплаты. Прибыль считается иначе: продукты входят в неё, когда их продали, а не когда купили.
    </Text>
  </Card>;
}

function GroupDetails({ row }: { row: StatisticsExpenses['groups'][number] }) {
  const t = useT();
  return <>
    {row.parts.length ? <View style={styles.parts}>
      {row.parts.map((part) => <View key={part.name ?? ''} style={styles.line}>
        <Text style={[styles.strong, styles.grow]} numberOfLines={1}>{part.name ?? t('Без подкатегории')}</Text>
        <Text style={styles.lineAmount}>{money(part.amount)}</Text>
      </View>)}
    </View> : null}
    <View style={styles.lines}>
      {row.operations.map((entry) => <View key={entry.id} style={styles.line}>
        <Text style={styles.lineDate}>{operationDate(entry.occurredAt)}</Text>
        <Text style={[styles.secondary, styles.grow]}>
          {[entry.party, entry.purchaseNumber && `${t('поставка')} № ${entry.purchaseNumber}`, entry.note, entry.account].filter(Boolean).join(' · ')}
        </Text>
        <Text style={[styles.lineAmount, styles.lineTotal]}>{money(entry.amount)}</Text>
      </View>)}
    </View>
  </>;
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  headerButton: { height: 36 },
  strong: { fontSize: 14, fontWeight: '500', color: colors.textPrimary },
  secondary: { fontSize: 14, color: colors.textSecondary },
  note: { fontSize: 12, color: colors.textMuted },
  amount: { flexShrink: 0, fontSize: 14, fontWeight: '600', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  error: { marginTop: 12, fontSize: 14, color: colors.danger },

  latest: { flexDirection: 'row', alignItems: 'baseline', gap: 12, paddingVertical: 10 },
  latestFirst: { paddingTop: 0 },
  latestNext: { borderTopWidth: 1, borderTopColor: colors.border },
  latestLast: { paddingBottom: 0 },

  usualText: { marginTop: 4, fontSize: 14, color: colors.textSecondary },
  usualList: { marginTop: 12, fontSize: 14, color: colors.textPrimary },
  usualButton: { marginTop: 16, alignSelf: 'flex-start' },

  tableTitle: { marginBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center' },
  head: { paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: colors.border },
  headText: { fontSize: 12, fontWeight: '500', color: colors.textMuted },
  cell: { paddingVertical: 10 },
  border: { borderBottomWidth: 1, borderBottomColor: colors.border },
  figure: { paddingLeft: 12, textAlign: 'right', fontVariant: ['tabular-nums'] },
  name: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  nameOnly: { paddingLeft: 20 },
  arrowOpen: { transform: [{ rotate: '90deg' }] },
  details: { padding: 12, backgroundColor: colors.background },
  detailsWide: { paddingHorizontal: 20 },
  allOperations: { alignSelf: 'flex-start', marginTop: 12 },
  tableNote: { marginTop: 16, fontSize: 12, color: colors.textMuted },
  parts: { gap: 6, marginBottom: 12, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: colors.border },
  lines: { gap: 6 },
  line: { flexDirection: 'row', alignItems: 'baseline', gap: 12 },
  lineDate: { width: 96, flexShrink: 0, fontSize: 14, color: colors.textMuted },
  lineAmount: { flexShrink: 0, fontSize: 14, color: colors.textSecondary, fontVariant: ['tabular-nums'] },
  lineTotal: { color: colors.textPrimary },
});
