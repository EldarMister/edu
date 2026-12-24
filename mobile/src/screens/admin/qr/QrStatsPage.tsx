// Port of PWA features/admin/pages/qr/QrStatsPage.tsx.
import React, { useState } from 'react';
import { StyleSheet, type GestureResponderEvent } from 'react-native';
import Svg, { Circle, Line, Path, Text as SvgText } from 'react-native-svg';
import { ScrollView, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button } from '@/components/ui';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { colors, useThemeColor, useThemeMode } from '@/theme';
import { useMenuChannel, useQrStats, type MenuChannel, type QrStats, type QrStatsPoint } from '@/services/api/qrMenu';
import { AdminLoadingSkeleton } from '../AdminLoadingSkeleton';
import { AtlasTable } from '../apps/atlasUi';
import { QrEmpty } from './qrUi';

const PERIODS = [7, 30, 90] as const;
const SERIES = [
  { key: 'guests', label: 'Гости', light: '#2664d8', dark: '#5b8def' },
  { key: 'views', label: 'Просмотры', light: '#d9730d', dark: '#d97f3c' },
] as const;

const count = (value: number) => value.toLocaleString('ru-RU');

function dayLabel(date: string, long = false) {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('ru-RU', long ? { day: 'numeric', month: 'long', weekday: 'short' } : { day: 'numeric', month: 'short' });
}

/** Что сделать, чтобы в статистике появились первые гости. */
const FIRST_GUESTS: Record<MenuChannel, string> = {
  qr: 'Распечатайте QR-коды столов на вкладке «QR-код» — данные появятся после первого сканирования.',
  online: 'Разместите ссылку из вкладки «Ссылка» в соцсетях — данные появятся после первого открытия.',
  ordo: 'Меню открывается на странице заведения в приложении ordo + — данные появятся, когда на неё зайдёт первый гость.',
};

/**
 * «Статистика»: сколько гостей открыли меню и сколько раз — за 7, 30 или 90 дней.
 * children — what an app adds under it (PWA ordo-totals); they scroll with the page.
 */
export function QrStatsPage({ children }: { children?: React.ReactNode }) {
  const t = useT();
  const mode = useThemeMode();
  const channel = useMenuChannel();
  const [days, setDays] = useState<(typeof PERIODS)[number]>(30);
  const [table, setTable] = useState(false);
  const query = useQrStats(days);
  const data = query.data;
  const tint = (index: 0 | 1) => SERIES[index][mode];
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <View style={styles.segment} accessibilityLabel={t('Период')}>
        {PERIODS.map((value) => (
          <FastPressable key={value} accessibilityRole="button" accessibilityState={{ selected: days === value }}
            style={[styles.segmentItem, days === value && styles.segmentItemActive]} onPress={() => setDays(value)}>
            <Text style={[styles.segmentText, days === value && styles.segmentTextActive]}>{value} {t('дней')}</Text>
          </FastPressable>
        ))}
      </View>
      {query.isError ? (
        <View style={styles.error}>
          <Text accessibilityRole="alert" style={styles.errorText}>{apiError(query.error)}</Text>
          <Button title="Повторить" variant="secondary" size="md" onPress={() => void query.refetch()} style={styles.retry} />
        </View>
      ) : !data ? (
        <AdminLoadingSkeleton />
      ) : (
        <>
          <View style={styles.tiles}>
            <Tile label={t('Гости')} hint={t(channel === 'ordo' ? 'Сколько разных гостей открыли меню' : 'Сколько разных телефонов открыли меню')} color={tint(0)} value={data.guests} previous={data.previousGuests} days={data.days} />
            <Tile label={t('Просмотры')} hint={t('Сколько раз меню открывали всего')} color={tint(1)} value={data.views} previous={data.previousViews} days={data.days} />
          </View>
          {data.views === 0 ? (
            <QrEmpty title="За этот период меню не открывали"
              text={FIRST_GUESTS[channel]} />
          ) : (
            <>
              <VisitsChart data={data} />
              <FastPressable accessibilityRole="button" accessibilityState={{ expanded: table }} style={styles.summary}
                onPress={() => setTable((value) => !value)}>
                <View style={table ? styles.chevronOpen : undefined}><PwaIcon name="chevronRight" size={14} color={colors.textSecondary} strokeWidth={2} /></View>
                <Text style={styles.summaryText} translate>По дням таблицей</Text>
              </FastPressable>
              {table ? <View style={styles.days}>
                <AtlasTable
                  columns={[{ label: 'День' }, { label: 'Гости' }, { label: 'Просмотры' }]}
                  rows={[...data.series].reverse().map((point) => ({
                    key: point.date, cells: [dayLabel(point.date, true), count(point.guests), count(point.views)],
                  }))}
                />
              </View> : null}
            </>
          )}
        </>
      )}
      {children}
    </ScrollView>
  );
}

function Tile({ label, hint, color, value, previous, days }: { label: string; hint: string; color: string; value: number; previous: number; days: number }) {
  const t = useT();
  const change = previous > 0 ? Math.round(((value - previous) / previous) * 100) : null;
  return (
    <View style={styles.tile} accessibilityHint={hint}>
      <View style={styles.tileLabel}><View style={[styles.key, { backgroundColor: color }]} /><Text style={styles.tileLabelText}>{label}</Text></View>
      <Text style={styles.tileValue}>{count(value)}</Text>
      <Text style={styles.tileDelta}>
        {change === null
          ? t('Нет данных за прошлый период')
          : `${change > 0 ? '+' : change < 0 ? '−' : ''}${Math.abs(change)}% ${t('к прошлым')} ${days} ${t('дням')}`}
      </Text>
    </View>
  );
}

function niceMax(value: number) {
  if (value <= 4) return 4;
  const power = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 4, 5, 10].find((candidate) => candidate * power >= value) ?? 10;
  return step * power;
}

/** Две линии на одной шкале: обе величины — количество за день. Касание показывает значения дня. */
function VisitsChart({ data }: { data: QrStats }) {
  const t = useT();
  const mode = useThemeMode();
  const map = useThemeColor();
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);

  const points = data.series;
  const W = Math.max(280, Math.round(width));
  const H = W < 480 ? 220 : 280;
  const pad = { left: 40, right: 14, top: 12, bottom: 30 };
  const top = niceMax(Math.max(1, ...points.map((point) => Math.max(point.guests, point.views))));
  const x = (index: number) => pad.left + (index * (W - pad.left - pad.right)) / Math.max(1, points.length - 1);
  const y = (value: number) => pad.top + (1 - value / top) * (H - pad.top - pad.bottom);
  const path = (key: 'guests' | 'views') => points.map((point, index) => `${index === 0 ? 'M' : 'L'}${x(index).toFixed(1)} ${y(point[key]).toFixed(1)}`).join(' ');
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((share) => top * share);
  const every = Math.max(1, Math.ceil(points.length / (W < 480 ? 4 : 8)));
  const hovered: QrStatsPoint | null = hover === null ? null : points[hover] ?? null;
  const grid = map(colors.border, 'borderColor');
  const muted = map(colors.textMuted);
  const card = map(colors.card, 'backgroundColor');

  function onMove(event: GestureResponderEvent) {
    const position = event.nativeEvent.locationX;
    const index = Math.round(((position - pad.left) / Math.max(1, W - pad.left - pad.right)) * (points.length - 1));
    setHover(Math.min(points.length - 1, Math.max(0, index)));
  }

  return (
    <View style={styles.chart}>
      <View style={styles.legend}>
        {SERIES.map((series) => (
          <View key={series.key} style={styles.legendItem}>
            <View style={[styles.key, { backgroundColor: series[mode] }]} />
            <Text style={styles.legendText} translate>{series.label}</Text>
          </View>
        ))}
      </View>
      <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)} accessible accessibilityRole="image"
        accessibilityLabel={t('Гости и просмотры меню по дням')}
        onStartShouldSetResponder={() => true} onResponderGrant={onMove} onResponderMove={onMove}
        onResponderRelease={() => setHover(null)} onResponderTerminate={() => setHover(null)}>
        {width > 0 ? <Svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} pointerEvents="none">
          {ticks.map((tick) => (
            <React.Fragment key={tick}>
              <Line x1={pad.left} x2={W - pad.right} y1={y(tick)} y2={y(tick)} stroke={grid} strokeWidth={1} />
              <SvgText x={pad.left - 8} y={y(tick) + 4} textAnchor="end" fontSize={11} fill={muted}>{count(Math.round(tick))}</SvgText>
            </React.Fragment>
          ))}
          {points.map((point, index) =>
            index % every === 0 ? (
              <SvgText key={point.date} x={x(index)} y={H - 8} textAnchor={index === 0 ? 'start' : 'middle'} fontSize={11} fill={muted}>
                {dayLabel(point.date)}
              </SvgText>
            ) : null,
          )}
          {hovered && hover !== null ? (
            <Line x1={x(hover)} x2={x(hover)} y1={pad.top} y2={H - pad.bottom} stroke={muted} strokeWidth={1} strokeDasharray="3 3" />
          ) : null}
          {SERIES.map((series) => (
            <Path key={series.key} d={path(series.key)} fill="none" stroke={series[mode]} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          ))}
          {hovered && hover !== null ? SERIES.map((series) => (
            <Circle key={series.key} cx={x(hover)} cy={y(hovered[series.key])} r={4.5} fill={series[mode]} stroke={card} strokeWidth={2} />
          )) : null}
        </Svg> : <View style={{ height: H }} />}
        {hovered && hover !== null ? (
          <View pointerEvents="none" style={[styles.tip, x(hover) > W / 2 ? { right: W - x(hover) + 24 } : { left: x(hover) + 24 }]}>
            <Text style={styles.tipTitle}>{dayLabel(hovered.date, true)}</Text>
            {SERIES.map((series) => (
              <View key={series.key} style={styles.tipRow}>
                <View style={[styles.key, { backgroundColor: series[mode] }]} />
                <Text style={styles.tipText} translate>{series.label}</Text>
                <Text style={styles.tipValue}>{count(hovered[series.key])}</Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.card },
  content: { padding: 16, paddingBottom: 32, gap: 16 },
  segment: { flexDirection: 'row', alignSelf: 'flex-start', padding: 3, borderRadius: 10, backgroundColor: colors.background },
  segmentItem: { height: 30, paddingHorizontal: 14, borderRadius: 8, justifyContent: 'center' },
  segmentItemActive: { backgroundColor: colors.card, shadowColor: '#0F172A', shadowOpacity: 0.12, shadowRadius: 2, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  segmentText: { color: colors.textSecondary, fontSize: 14 },
  segmentTextActive: { color: colors.textPrimary, fontWeight: '500' },
  error: { gap: 12, alignItems: 'flex-start' },
  errorText: { color: colors.danger, fontSize: 14 },
  retry: { height: 36, borderRadius: 8 },
  tiles: { flexDirection: 'row', gap: 12, maxWidth: 640 },
  tile: { flex: 1, minWidth: 0, paddingVertical: 16, paddingHorizontal: 14, borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.card },
  tileLabel: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tileLabelText: { color: colors.textMuted, fontSize: 13, lineHeight: 18 },
  tileValue: { marginTop: 6, color: colors.textPrimary, fontSize: 30, fontWeight: '600', lineHeight: 36 },
  tileDelta: { marginTop: 2, color: colors.textMuted, fontSize: 13, lineHeight: 18 },
  key: { width: 10, height: 10, borderRadius: 3 },
  chart: { borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.card, paddingTop: 16, paddingHorizontal: 12, paddingBottom: 8 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 18, rowGap: 6, paddingHorizontal: 6, paddingBottom: 8 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  legendText: { color: colors.textSecondary, fontSize: 13, lineHeight: 18 },
  tip: { position: 'absolute', top: 8, minWidth: 150, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 10, backgroundColor: colors.card,
    borderWidth: 1, borderColor: colors.border, shadowColor: '#0F172A', shadowOpacity: 0.14, shadowRadius: 18, shadowOffset: { width: 0, height: 6 }, elevation: 6 },
  tipTitle: { color: colors.textPrimary, fontSize: 13, lineHeight: 19, fontWeight: '600' },
  tipRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  tipText: { flex: 1, color: colors.textPrimary, fontSize: 13, lineHeight: 19 },
  tipValue: { paddingLeft: 12, color: colors.textPrimary, fontSize: 13, lineHeight: 19, fontWeight: '600', fontVariant: ['tabular-nums'] },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', minHeight: 32 },
  summaryText: { color: colors.textSecondary, fontSize: 14 },
  chevronOpen: { transform: [{ rotate: '90deg' }] },
  days: { maxWidth: 640 },
});
