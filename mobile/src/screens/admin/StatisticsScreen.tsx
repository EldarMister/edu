import { AdminLoadingSkeleton } from './AdminLoadingSkeleton';
import { ScrollView, View } from '@/components/themed';
import React, { useMemo, useRef, useState } from 'react';
import { LayoutChangeEvent, PanResponder, StyleSheet, useWindowDimensions } from 'react-native';
import { Text } from '@/components/typography';
import Svg, { Circle, Defs, G, Line, LinearGradient, Path, Stop, Text as SvgText } from 'react-native-svg';
import { cardShadow, colors, fontSize, radius, spacing, useThemeColor, useThemeColors } from '@/theme';
import { money } from '@/utils/format';
import { PwaIcon } from '@/components/PwaIcon';
import { FastPressable } from '@/components/FastPressable';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { Button } from '@/components/ui';
import { AnchoredSelectScope } from '@/components/Select';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import type { StatisticsView } from '@/navigation/adminWorkspaceNavigation';
import { useStatistics, useStatisticsReports, type StatsDashboard, type StatsPeriod } from '@/services/api/admin';
import { warehouseLocalTime } from '@/utils/warehouseTiming';
import { StatisticsReport } from './StatisticsReport';
import { REPORT_PERIODS, ReportPeriodFilter, reportPeriodRange } from './ReportPeriodFilter';
import { WorkspaceHeaderActions } from './WorkspaceHeader';

const PERIODS = REPORT_PERIODS.filter(
  (option): option is Extract<typeof REPORT_PERIODS[number], { value: Exclude<StatsPeriod, 'custom'> }> =>
    option.value !== 'currentMonth' && option.value !== 'lastMonth',
);

// Подпись KPI заказов зависит от выбранного периода вверху.
const ORDERS_LABEL: Record<StatsPeriod, string> = {
  today: 'Заказов сегодня',
  yesterday: 'Заказов вчера',
  week: 'Заказов за неделю',
  month: 'Заказов за месяц',
  all: 'Заказов за всё время',
  custom: 'Заказов за период',
};

// Заголовок карточки приготовленных блюд зависит от выбранного периода.
const PREPARED_LABEL: Record<StatsPeriod, string> = {
  today: 'Приготовлено сегодня',
  yesterday: 'Приготовлено вчера',
  week: 'Приготовлено за неделю',
  month: 'Приготовлено за месяц',
  all: 'Приготовлено за всё время',
  custom: 'Приготовлено за период',
};

/** Статистика владельца — порт PWA StatisticsPage (период в шапке раздела, как в PWA). */
export function StatisticsScreen({ view = 'overview' }: { view?: Exclude<StatisticsView, 'taxes'> }) {
  const t = useT();
  const { width } = useWindowDimensions();
  const narrow = width < 640;
  const desktop = width >= 1024;
  const today = useMemo(() => warehouseLocalTime().date, []);
  const [period, setPeriod] = useState<StatsPeriod>('week');
  const [from, setFrom] = useState(() => reportPeriodRange('week', today).dateFrom ?? today);
  const [to, setTo] = useState(today);
  const params = {
    period,
    from: period === 'custom' ? from : undefined,
    to: period === 'custom' ? to : undefined,
  };
  const statsQ = useStatistics(params, view === 'overview');
  const reportsQ = useStatisticsReports(params, view !== 'overview');
  const query = view === 'overview' ? statsQ : reportsQ;
  const d = statsQ.data;
  const [viewAll, setViewAll] = useState<{ title: string; columns: Col[]; rows: string[][] } | null>(null);
  const salesSeries = useMemo(() => [...(reportsQ.data?.sales ?? [])].sort((a, b) => a.date.localeCompare(b.date))
    .map(({ date, revenue }) => ({ label: date, amount: revenue })), [reportsQ.data?.sales]);
  const periodFilter = <ReportPeriodFilter label="Период" today={today} preset={period} presets={PERIODS}
    range={reportPeriodRange(period, today, from, to)}
    onPreset={(value) => setPeriod(value as StatsPeriod)}
    onRange={(start, end) => { setFrom(start); setTo(end); setPeriod('custom'); }} />;

  return (
    <AnchoredSelectScope>
    <SheetScrollView contentContainerStyle={[styles.content, width >= 1024 && styles.contentWide]} showsVerticalScrollIndicator={false}>
      {view === 'overview' || query.isError || !query.data
        ? <WorkspaceHeaderActions>{periodFilter}</WorkspaceHeaderActions> : null}

      {query.isError ? <View style={styles.errorCard}>
        <Text style={styles.errorText} accessibilityRole="alert">{apiError(query.error)}</Text>
        <Button title="Повторить" variant="secondary" size="md" onPress={() => void query.refetch()} />
      </View> : !query.data ? (
        <AdminLoadingSkeleton />
      ) : view !== 'overview' ? (
        reportsQ.data && <View key={view} style={{ gap: 16 }}>
          {view === 'sales' && salesSeries.length > 0 ? <View style={[styles.panel, !narrow && { padding: 20 }]}>
            <Text style={[styles.panelTitle, { marginBottom: 16 }]} translate>Выручка за период</Text>
            <RevenueChart data={salesSeries} />
          </View> : null}
          <StatisticsReport key={view} view={view} data={reportsQ.data} periodFilter={periodFilter} />
        </View>
      ) : d && (
        <View key={view} style={{ gap: 16 }}>
          {/* Метрики: десктоп — две карточки, мобильный — единый сплит-блок */}
          {desktop ? <DashboardGrid columns={2} gap={16}>
            <DesktopMetric icon="adminOrders" label={ORDERS_LABEL[period]} value={String(d.cards.ordersPeriod)} delta={d.trends.orders} />
            <DesktopMetric icon="adminCheckCircle" label="Средний чек" value={money(d.cards.avgCheck)} delta={d.trends.avgCheck} />
          </DashboardGrid> : <View style={styles.splitCard}>
            <SplitMetric icon="adminOrders" label={ORDERS_LABEL[period]} value={String(d.cards.ordersPeriod)} delta={d.trends.orders} />
            <View style={styles.splitDivider} />
            <SplitMetric icon="adminCheckCircle" label="Средний чек" value={money(d.cards.avgCheck)} delta={d.trends.avgCheck} />
          </View>}

          {/* График выручки */}
          <View style={[styles.panel, !narrow && { padding: 20 }]}>
            <View style={styles.panelHeadRow}>
              <Text style={[styles.panelTitle, { marginBottom: 0 }]} translate>Выручка за период</Text>
              <View style={styles.revenueMeta}><Text style={[styles.panelMeta, { marginBottom: 0 }]} translate>{d.cards.ordersPeriod} заказов</Text><Text style={styles.revenueTotal}>{money(d.cards.revenuePeriod)}</Text></View>
            </View>
            <RevenueChart data={d.revenueSeries} />
          </View>

          <DashboardGrid columns={width >= 1280 ? 4 : !narrow ? 2 : 1}>
            <Panel title="Часы пик">
              <MiniTable
                columns={[{ label: 'Время' }, { label: 'Выручка', align: 'right' }]}
                rows={d.peakHours.map((x) => [`${x.hour} – ${nextHourLabel(x.hour)}`, money(x.amount)])}
                empty="Нет оплаченных заказов за период"
              />
            </Panel>
            <Panel title="Приготовлено блюд">
              <MiniTable
                columns={[{ label: '' }, { label: '', align: 'right' }]}
                rows={[
                  ['Всего приготовлено', `${d.prepared.total} шт`],
                  ['В среднем в день', `${d.prepared.avgPerDay} шт`],
                  ['Уникальных блюд', String(d.prepared.uniqueDishes)],
                  ['Максимум за день', `${d.prepared.maxPerDay} шт`],
                ]}
                empty="Нет приготовленных блюд за период"
                hideHeader
                translateFirst
              />
            </Panel>
            <ListCard
              title={t(PREPARED_LABEL[period])}
              columns={[{ label: 'Блюдо' }, { label: 'Кол-во', align: 'right' }]}
              rows={d.prepared.dishes.map((item) => [item.name, `${item.count} шт`])}
              empty="Нет приготовленных блюд за период"
              onViewAll={setViewAll}
            />
            <ListCard
              title="Продано напитков"
              columns={[{ label: 'Напиток' }, { label: 'Кол-во', align: 'right' }]}
              rows={d.drinks.dishes.map((item) => [item.name, `${item.count} шт`])}
              empty="Нет продаж напитков за период"
              onViewAll={setViewAll}
            />
          </DashboardGrid>
        </View>
      )}
      <BottomSheet visible={!!viewAll} onClose={() => setViewAll(null)} title={viewAll?.title} maxHeight="92%"
        presentation={narrow ? 'bottom' : 'dialog'} centerInViewport={!narrow} hideHandle={!narrow}
        panelStyle={narrow ? undefined : { maxWidth: 448, borderBottomLeftRadius: 16, borderBottomRightRadius: 16 }}>
        {viewAll ? <MiniTable columns={viewAll.columns} rows={viewAll.rows} empty="—" /> : null}
      </BottomSheet>
    </SheetScrollView>
    </AnchoredSelectScope>
  );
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

function DesktopMetric({ icon, label, value, delta }: { icon: 'adminOrders' | 'adminCheckCircle'; label: string; value: string; delta: number }) {
  return <View style={styles.desktopMetric}>
    <View style={styles.desktopMetricIcon}><PwaIcon name={icon} size={20} color={colors.primary} /></View>
    <View style={{ flex: 1, minWidth: 0 }}><Text style={styles.desktopMetricLabel} translate>{label}</Text><Text style={styles.desktopMetricValue}>{value}</Text></View>
    <TrendPill value={delta} inline />
  </View>;
}

function SplitMetric({
  icon,
  label,
  value,
  delta,
}: {
  icon: 'adminOrders' | 'adminCheckCircle';
  label: string;
  value: string;
  delta: number;
}) {
  return (
    <View style={styles.splitHalf}>
      <View style={styles.splitTop}>
        <View style={styles.splitIcon}>
          <PwaIcon name={icon} size={20} color={colors.primary} />
        </View>
        <Text style={styles.splitLabel} translate>{label}</Text>
      </View>
      <Text style={styles.splitValue}>{value}</Text>
      <TrendPill value={delta} />
    </View>
  );
}

function TrendPill({ value, inline = false }: { value: number; inline?: boolean }) {
  const mapColor = useThemeColor();
  const flat = value === 0;
  const positive = value > 0;
  const bg = flat ? colors.background : positive ? colors.successSoft : colors.dangerSoft;
  const fg = flat ? colors.textMuted : positive ? colors.success : colors.danger;
  return (
    <View style={[styles.trendPill, { backgroundColor: bg }, inline && { marginTop: 0, alignSelf: 'center' }]}>
      {!flat ? <Svg width={12} height={12} viewBox="0 0 24 24" fill="none" style={positive ? undefined : styles.trendDown}>
        <Path d="M12 19V5M5 12l7-7 7 7" stroke={mapColor(fg)} strokeWidth={2.75} strokeLinecap="round" strokeLinejoin="round" />
      </Svg> : null}
      <Text style={[styles.trendText, { color: fg }]}>
        {positive ? '+' : ''}
        {value}%
      </Text>
    </View>
  );
}

/* ---------- Панель и таблица ---------- */

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.panel}>
      <Text style={styles.panelTitle} translate>{title}</Text>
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

function nextHourLabel(hour: string) {
  const value = Number(hour.slice(0, 2));
  return `${String((value + 1) % 24).padStart(2, '0')}:00`;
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
  desktopMetric: { flexGrow: 1, flexDirection: 'row', alignItems: 'center', gap: 16, padding: 20, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, borderRadius: 16, ...cardShadow },
  desktopMetricIcon: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: colors.primarySoft },
  desktopMetricLabel: { fontSize: 13, color: colors.textMuted },
  desktopMetricValue: { marginTop: 4, fontSize: 26, lineHeight: 26, fontWeight: '600', color: colors.textPrimary },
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

  splitCard: {
    flexDirection: 'row',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    ...cardShadow,
  },
  splitDivider: { width: 1, backgroundColor: colors.border },
  splitHalf: { flex: 1, padding: 16 },
  splitTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  splitIcon: {
    width: 28,
    height: 28,
    borderRadius: radius.sm,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  splitLabel: { flex: 1, fontSize: 12, lineHeight: 15, color: colors.textMuted },
  splitValue: { marginTop: spacing.sm, fontSize: 22, lineHeight: 22, fontWeight: '600', color: colors.textPrimary },
  trendPill: {
    alignSelf: 'flex-start',
    marginTop: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 28,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
  },
  trendDown: { transform: [{ rotate: '180deg' }] },
  trendText: { fontSize: 12, fontWeight: '600' },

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
