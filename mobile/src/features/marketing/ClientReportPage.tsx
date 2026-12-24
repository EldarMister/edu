// Port of PWA features/admin/pages/marketing/ClientReportPage.tsx.
import React, { useState, type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { ScrollView, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { Button } from '@/components/ui';
import { financeDateTime, financeDay } from '@/features/finance/format';
import { usePermissions } from '@/hooks/usePermissions';
import { useT } from '@/lib/i18n';
import { REPORT_PERIODS, ReportPeriodFilter, reportPeriodRange, type ReportPeriodPreset } from '@/screens/admin/ReportPeriodFilter';
import { ChartTouchScope, DonutChart, RankBars, TrendChart, useViz } from '@/screens/admin/StatisticsCharts';
import { DashboardGrid } from '@/screens/admin/StatisticsScreen';
import { MovementSourcePage } from '@/screens/admin/WarehouseMovementSource';
import { WarehouseWorkspace } from '@/screens/admin/WarehouseWorkspace';
import { useClientReport, type ClientReport, type EntryKind, type PayMethod, type ReportFigures } from '@/services/api/loyalty';
import { colors, radius, spacing } from '@/theme';
import { money } from '@/utils/format';
import { ClientBonuses } from './ClientBonuses';
import { DataTable } from './DataTable';
import { PageState } from './formParts';
import { cardText, defaultStep, grouped, percentText, type Step } from './loyaltyValues';

const METHODS: Record<PayMethod, string> = { cash: 'Наличные', card: 'Карта', qr: 'QR-код', bonuses: 'Бонусы', other: 'Другие оплаты' };
/** Places in the chart palette (PWA VIZ). */
const METHOD_COLORS: Record<PayMethod, number> = { cash: 0, card: 1, qr: 2, bonuses: 3, other: 4 };
const ENTRIES: Record<EntryKind, string> = { welcome: 'Приветственный бонус', earn: 'Начислено за чек', spend: 'Оплата чека', refund_earn: 'Возврат: начисленное снято',
  refund_spend: 'Возврат: списанное возвращено', manual: 'Изменено вручную' };
type Metric = 'revenue' | 'profit' | 'checks' | 'avgCheck' | 'earned' | 'spent';
const METRICS: Record<Metric, { label: string; color: number; format: (value: number) => string }> = {
  revenue: { label: 'Выручка', color: 0, format: money },
  profit: { label: 'Прибыль', color: 2, format: money },
  checks: { label: 'Чеков', color: 1, format: (value) => String(Math.round(value)) },
  avgCheck: { label: 'Средний чек', color: 0, format: money },
  earned: { label: 'Начислено бонусов', color: 3, format: money },
  spent: { label: 'Списано бонусов', color: 3, format: money },
};
const CHECK_PARTS = [{ key: 'discount', label: 'Скидка клиента' }, { key: 'spent', label: 'Списано бонусов' }, { key: 'earned', label: 'Начислено' }] as const;
const STEPS: Record<Step, string> = { day: 'День', week: 'Неделя', month: 'Месяц' };
const dayOf = new Intl.DateTimeFormat('ru-RU', { timeZone: 'UTC', day: 'numeric', month: 'short' });
const monthOf = new Intl.DateTimeFormat('ru-RU', { timeZone: 'UTC', month: 'short', year: 'numeric' });
const pieces = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 });

/** «Отчёт» клиента: his part of the sales statistics, what he orders and every movement of his bonuses. */
export function ClientReportPage({ id, onClose }: { id: string; onClose: () => void }) {
  const t = useT();
  const { canEditSection, canSection } = usePermissions();
  const [period, setPeriod] = useState<{ preset: ReportPeriodPreset; from: string; to: string }>({ preset: 'month', from: '', to: '' });
  const today = financeDay();
  const range = reportPeriodRange(period.preset, today, period.from, period.to);
  const query = useClientReport(id, period.preset === 'all' ? {} : { from: range.dateFrom, to: range.dateTo });
  const [changing, setChanging] = useState(false);
  const [order, setOrder] = useState('');
  const data = query.data;
  return <WarehouseWorkspace form title={data ? t('Отчёт') + ': ' + data.client.name : 'Отчёт по клиенту'} onClose={onClose} headerActions={<>
    {data && canEditSection('marketing') ? <Button title="Бонусы" variant="secondary" size="md" style={styles.headerButton} onPress={() => setChanging(true)} /> : null}
    <ReportPeriodFilter preset={period.preset} today={today} range={range} label="Период" allCaption="За всё время" presets={REPORT_PERIODS}
      onPreset={(preset) => setPeriod({ preset, from: '', to: '' })} onRange={(from, to) => setPeriod({ preset: 'custom', from, to })} />
  </>}>
    {data ? <Report data={data} onCheck={canSection('orders') ? setOrder : undefined} /> : <PageState query={query} />}
    {changing && data ? <ClientBonuses client={data.client} onClose={() => setChanging(false)} /> : null}
    {order ? <MovementSourcePage movement={{ sourceType: 'order', sourceId: order, documentLabel: null }} locations={[]} onClose={() => setOrder('')} /> : null}
  </WarehouseWorkspace>;
}

function Report({ data, onCheck }: { data: ClientReport; onCheck?: (orderId: string) => void }) {
  const t = useT();
  const { viz } = useViz();
  const { width } = useWindowDimensions();
  const wide = width >= 640;
  const { client, today, total } = data;
  const keys = (Object.keys(METRICS) as Metric[]).filter((key) => total[key] != null);
  const [metric, setMetric] = useState<Metric>('revenue');
  const [chosen, setChosen] = useState<Step | null>(null);
  const [by, setBy] = useState<'amount' | 'checks'>('amount');
  const step = chosen ?? defaultStep(data.range);
  const points = grouped(data.days, step);
  const label = (day: string) => {
    const date = new Date(day + 'T00:00:00Z');
    return step === 'month' ? monthOf.format(date) : (step === 'week' ? t('нед.') + ' ' : '') + dayOf.format(date);
  };
  const methods = (Object.keys(METHODS) as PayMethod[]).filter((method) => data.methods[method]?.amount > 0);
  // A cafe with bonuses only has no discounts to show, and the other way round.
  const parts = CHECK_PARTS.filter(({ key }) => data.recentChecks.some((check) => check[key] > 0));
  const figure = (row: ReportFigures, key: Metric) => METRICS[key].format(row[key] ?? 0);
  const share = { width: `${100 / (width >= 1024 ? 6 : wide ? 3 : 2)}%` as const };
  const fact = !wide && styles.factPhone;
  return <ScrollView contentContainerStyle={styles.page}><ChartTouchScope><View style={styles.panels}>
    <View style={[styles.panel, wide && styles.panelWide, styles.facts, wide && styles.factsWide]}>
      <Fact label="Номер карты" style={fact}>{cardText(client.cardNumber) || '—'}{client.fromApp ? <Text style={styles.source}>{'  '}ordo +</Text> : null}</Fact>
      <Fact label="Группа" style={fact}>{client.group.name} · {t(client.group.program === 'bonus' ? 'бонусы' : 'скидка')} {percentText(client.group.percent)}</Fact>
      <Fact label="Бонусов сейчас" style={fact}>{money(client.balance)}</Fact>
      <Fact label="Покупки за всё время" style={fact}>{money(client.totalPaid)}
        {client.checks > 0 ? <Text style={styles.muted}> · {t('чеков')}: {client.checks}</Text> : null}</Fact>
      <Fact label="Последний визит" style={fact}>{financeDateTime(client.lastVisitAt)}</Fact>
    </View>

    <View style={[styles.panel, wide && styles.panelWide]}>
      <View style={[styles.today, today.checks > 0 && styles.todayFigures]}>
        <Text style={styles.title} translate>Сегодня</Text>
        {!today.checks ? <Text style={styles.side} translate>покупок не было</Text> : null}
      </View>
      {today.checks > 0 ? <View style={styles.figures}>{keys.map((key) => <View key={key} style={[styles.figure, share]}>
        <Text style={styles.figureLabel} numberOfLines={1} translate>{METRICS[key].label}</Text>
        <Text style={[styles.figureValue, !today[key] && styles.muted]} numberOfLines={1}>{figure(today, key)}</Text>
      </View>)}</View> : null}
    </View>

    <View style={[styles.panel, wide && styles.panelWide]}>
      <View style={styles.head}>
        <Text style={styles.title} translate>За период</Text>
        <Segments label="Шаг графика" labels={STEPS} value={step} onChange={setChosen} />
      </View>
      <View style={styles.tabs} accessibilityRole="tablist" accessibilityLabel="Показатель на графике">
        {keys.map((key) => <View key={key} style={[styles.figure, share]}>
          <FastPressable accessibilityRole="tab" accessibilityState={{ selected: metric === key }} onPress={() => setMetric(key)}
            style={[styles.tab, metric === key && styles.tabActive]}>
            <Text style={[styles.figureLabel, metric === key && styles.figureLabelActive]} numberOfLines={1} translate>{METRICS[key].label}</Text>
            <Text style={styles.figureValue} numberOfLines={1}>{figure(total, key)}</Text>
          </FastPressable>
        </View>)}
      </View>
      <TrendChart labels={points.map(({ day }) => label(day))} format={METRICS[metric].format} empty={t('За этот период покупок нет')}
        series={[{ name: t(METRICS[metric].label), color: viz[METRICS[metric].color], values: points.map((row) => row[metric] ?? 0) }]} />
    </View>

    <DashboardGrid columns={width >= 1024 ? 2 : 1} gap={16}>
      <Panel title="Методы оплаты" side={<Segments label="Что считать" labels={{ amount: 'Оборот', checks: 'Чеки' }} value={by} onChange={setBy} />}>
        {methods.length ? <DonutChart wide={wide} total={t(by === 'amount' ? 'Всего' : 'Оплат')} format={by === 'amount' ? money : String}
          parts={methods.map((method) => ({ name: t(METHODS[method]), color: viz[METHOD_COLORS[method]], value: data.methods[method][by] }))} /> : <Empty />}
      </Panel>
      <Panel title="Любимые блюда">
        {data.dishes.length ? <RankBars rows={data.dishes.slice(0, 6).map((dish) => ({ key: dish.name, name: dish.name, value: dish.quantity,
          text: pieces.format(dish.quantity) + ' ' + t('шт'), extra: money(dish.revenue) }))} /> : <Empty />}
      </Panel>
    </DashboardGrid>

    <Panel title="Чеки">
      {data.recentChecks.length ? <DataTable flush columns={[{ key: 'check', label: 'Чек', flex: 1.2 }, { key: 'date', label: 'Дата', flex: 1.4 },
        { key: 'total', label: 'Сумма', numeric: true }, ...parts.map(({ key, label: head }) => ({ key, label: head, numeric: true }))]}
        rows={data.recentChecks.map((check) => ({ id: check.id, cells: {
          check: <View style={styles.check}>
            {onCheck ? <FastPressable accessibilityRole="button" hitSlop={8} onPress={() => onCheck(check.id)}>
              <Text style={[styles.strong, styles.link]}>№{check.orderNumber}</Text></FastPressable> : <Text style={styles.value}>№{check.orderNumber}</Text>}
            {check.refunded ? <Text style={styles.refunded} translate>возврат</Text> : null}
          </View>,
          date: <Text style={styles.secondary}>{financeDateTime(check.closedAt)}</Text>,
          total: <Text style={styles.strong}>{money(check.total)}</Text>,
          ...Object.fromEntries(parts.map(({ key }) => [key, <Text key={key} style={check[key] ? styles.secondary : styles.none}>{check[key] ? money(check[key]) : '—'}</Text>])),
        } }))} /> : <Empty />}
    </Panel>

    <Panel title="Движение бонусов" side={<Text style={styles.side} translate>за всё время</Text>}>
      {data.entries.length ? <DataTable flush columns={[{ key: 'date', label: 'Дата', flex: 1.2 }, { key: 'kind', label: 'Что произошло', flex: 2, main: true },
        { key: 'amount', label: 'Бонусы', numeric: true }, { key: 'balance', label: 'Стало', numeric: true }]}
        rows={data.entries.map((entry) => ({ id: entry.id, cells: {
          date: <Text style={styles.secondary}>{financeDateTime(entry.createdAt)}</Text>,
          kind: <View style={styles.kind}>
            <Text style={styles.value}>{t(ENTRIES[entry.kind] ?? entry.kind)}{entry.orderNumber != null ? ` №${entry.orderNumber}` : ''}</Text>
            {entry.comment || (entry.kind === 'manual' && entry.actorName)
              ? <Text style={styles.source}>{[entry.comment, entry.actorName].filter(Boolean).join(' · ')}</Text> : null}
          </View>,
          amount: <Text style={[styles.value, entry.amount > 0 && styles.added]}>{entry.amount > 0 ? '+' : '−'}{money(Math.abs(entry.amount))}</Text>,
          balance: <Text style={styles.secondary}>{money(entry.balance)}</Text>,
        } }))} /> : <Text style={[styles.empty, styles.emptyBonuses]} translate>Бонусов пока не было</Text>}
    </Panel>
  </View></ChartTouchScope></ScrollView>;
}

function Fact({ label, style, children }: { label: string; style?: object | false; children: ReactNode }) {
  return <View style={[styles.fact, style]}>
    <Text style={styles.figureLabel} translate>{label}</Text>
    <Text style={styles.factValue}>{children}</Text>
  </View>;
}

function Panel({ title, side, children }: { title: string; side?: ReactNode; children: ReactNode }) {
  const wide = useWindowDimensions().width >= 640;
  return <View style={[styles.panel, styles.panelFill, wide && styles.panelWide]}>
    <View style={styles.head}><Text style={styles.title} translate>{title}</Text>{side}</View>
    {children}
  </View>;
}

const Empty = () => <Text style={styles.empty} translate>За этот период покупок нет</Text>;

function Segments<T extends string>({ label, labels, value, onChange }: { label: string; labels: Record<T, string>; value: T; onChange: (value: T) => void }) {
  return <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.segments}>
    {(Object.keys(labels) as T[]).map((key) => <FastPressable key={key} accessibilityRole="radio" accessibilityState={{ checked: value === key }}
      hitSlop={{ top: 8, bottom: 8 }} onPress={() => onChange(key)} style={[styles.segment, value === key && styles.segmentActive]}>
      <Text style={[styles.segmentText, value === key && styles.segmentTextActive]} translate>{labels[key]}</Text>
    </FastPressable>)}
  </View>;
}

const styles = StyleSheet.create({
  headerButton: { height: 36 },
  page: { padding: spacing.lg, paddingBottom: 40, flexGrow: 1 },
  panels: { gap: 16 },
  panel: { backgroundColor: colors.card, padding: 16 },
  panelWide: { padding: 20 },
  panelFill: { flexGrow: 1 },
  title: { fontSize: 16, fontWeight: '600', color: colors.textPrimary },
  side: { fontSize: 14, color: colors.textMuted },
  head: { marginBottom: 16, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  facts: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 12 },
  factsWide: { columnGap: 40 },
  fact: { minWidth: 0 },
  factPhone: { width: '50%', paddingRight: 16 },
  factValue: { marginTop: 2, fontSize: 14, lineHeight: 20, fontWeight: '500', color: colors.textPrimary },
  source: { fontSize: 12, color: colors.textMuted },
  muted: { color: colors.textMuted },
  today: { flexDirection: 'row', alignItems: 'baseline', gap: 12 },
  todayFigures: { marginBottom: 12 },
  figures: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 16 },
  figure: { minWidth: 0, paddingRight: 16 },
  figureLabel: { fontSize: 13, color: colors.textMuted },
  figureLabelActive: { color: colors.textPrimary },
  figureValue: { marginTop: 2, fontSize: 18, lineHeight: 26, fontWeight: '600', color: colors.textPrimary },
  tabs: { marginBottom: 16, flexDirection: 'row', flexWrap: 'wrap', borderBottomWidth: 1, borderBottomColor: colors.border },
  tab: { marginBottom: -1, paddingTop: 4, paddingBottom: 10, borderBottomWidth: 2, borderBottomColor: 'transparent' },
  tabActive: { borderBottomColor: colors.textPrimary },
  check: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 8 },
  value: { fontSize: 14, lineHeight: 20, color: colors.textPrimary },
  strong: { fontSize: 14, lineHeight: 20, fontWeight: '500', color: colors.textPrimary },
  secondary: { fontSize: 14, lineHeight: 20, color: colors.textSecondary },
  none: { fontSize: 14, lineHeight: 20, color: colors.textLight },
  link: { color: colors.primary },
  refunded: { fontSize: 12, color: colors.danger },
  added: { color: colors.success },
  kind: { flexShrink: 1, minWidth: 0 },
  empty: { paddingVertical: 40, textAlign: 'center', fontSize: 14, color: colors.textMuted },
  emptyBonuses: { paddingVertical: 32 },
  segments: { flexDirection: 'row', padding: 4, borderRadius: radius.sm, backgroundColor: colors.background },
  segment: { paddingHorizontal: 12, paddingVertical: 4, borderRadius: 6 },
  segmentActive: { backgroundColor: colors.card, shadowColor: '#0F172A', shadowOpacity: 0.06, shadowRadius: 2, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  segmentText: { fontSize: 14, lineHeight: 20, fontWeight: '500', color: colors.textMuted },
  segmentTextActive: { color: colors.textPrimary },
});
