// Port of PWA features/admin/pages/apps/AtlasAnalytics.tsx (+ atlas.css): sales through Atlas.
import React, { useState } from 'react';
import { StyleSheet, useWindowDimensions, type GestureResponderEvent } from 'react-native';
import { ScrollView, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { useT } from '@/lib/i18n';
import { colors, useThemeMode } from '@/theme';
import { money } from '@/utils/format';
import {
  atlasMinutes, atlasNiceMax, atlasPercent, useAtlasAnalytics, type AtlasAnalytics as Analytics, type AtlasPeriod,
} from '@/services/api/atlas';
import { AdminLoadingSkeleton } from '../AdminLoadingSkeleton';
import { QrEmpty } from '../qr/qrUi';
import { AtlasLoadError, AtlasPeriods, AtlasTable, AutoGrid, atlasText } from './atlasUi';

/** PWA --atlas-bar: the bars and shares are one blue, lighter on the dark theme. */
const BAR = { light: '#2664d8', dark: '#5b8def' } as const;

const count = (value: number) => value.toLocaleString('ru-RU');

function dayLabel(date: string, long = false) {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('ru-RU', long ? { day: 'numeric', month: 'long', weekday: 'short' } : { day: 'numeric', month: 'short' });
}

/** «Аналитика»: продажи через Atlas — деньги, скорость, каналы, блюда, часы пик и причины отмен. */
export function AtlasAnalytics() {
  const [period, setPeriod] = useState<AtlasPeriod>('week');
  const query = useAtlasAnalytics(period);
  const data = query.data;
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <AtlasPeriods value={period} onChange={setPeriod} />
      {query.isError ? (
        <AtlasLoadError error={query.error} onRetry={() => void query.refetch()} />
      ) : !data ? (
        <AdminLoadingSkeleton />
      ) : data.totals.orders === 0 ? (
        <QrEmpty title="За этот период заказов из Atlas не было" text="Данные появятся после первого заказа доставки." />
      ) : (
        <Report data={data} />
      )}
    </ScrollView>
  );
}

function Report({ data }: { data: Analytics }) {
  const t = useT();
  const { width } = useWindowDimensions();
  const [table, setTable] = useState(false);
  const { totals, timing } = data;
  const min = t('мин');
  // PWA .atlas-split: two panels side by side from 1100 px.
  const split = width >= 1100;
  return (
    <>
      <AutoGrid min={190} gap={12}>
        <Tile key="revenue" label={t('Выручка')} value={money(totals.revenue)} hint={t('Блюда в выполненных заказах, без доставки')} />
        <Tile key="completed" label={t('Выполнено заказов')} value={count(totals.completed)} hint={`${t('из')} ${count(totals.orders)} · ${atlasPercent(totals.completed, totals.orders)}`} />
        <Tile key="average" label={t('Средний чек')} value={money(totals.averageCheck)} hint={t('Выручка на выполненный заказ')} />
        <Tile key="cancelled" label={t('Отменено')} value={count(totals.cancelled)} hint={`${atlasPercent(totals.cancelled, totals.orders)} ${t('заказов')}`} />
        <Tile key="accept" label={t('Приём заказа')} value={atlasMinutes(timing.acceptMinutes, min)} hint={t('От оформления до принятия')} />
        <Tile key="cook" label={t('Приготовление')} value={atlasMinutes(timing.cookMinutes, min)} hint={t('От принятия до готовности')} />
        <Tile key="total" label={t('До выдачи')} value={atlasMinutes(timing.totalMinutes, min)} hint={t('От оформления до клиента')} />
        <Tile key="progress" label={t('В работе сейчас')} value={count(totals.inProgress)} hint={t('Новые и ещё не завершённые')} />
      </AutoGrid>

      {data.byDay.length > 1 ? (
        <Panel title="Заказы по дням">
          <Bars
            points={data.byDay.map((day, index) => ({
              key: day.date, label: index % Math.ceil(data.byDay.length / 8) === 0 ? dayLabel(day.date) : '', title: dayLabel(day.date, true),
              value: day.orders, detail: `${t('выполнено')} ${count(day.completed)} · ${money(day.revenue)}`,
            }))}
            unit={t('заказов')}
          />
          <FastPressable accessibilityRole="button" accessibilityState={{ expanded: table }} style={styles.summary} onPress={() => setTable((value) => !value)}>
            <View style={table ? styles.chevronOpen : undefined}><PwaIcon name="chevronRight" size={14} color={colors.textSecondary} strokeWidth={2} /></View>
            <Text style={styles.summaryText} translate>По дням таблицей</Text>
          </FastPressable>
          {table ? (
            <AtlasTable
              columns={[{ label: 'День' }, { label: 'Заказы' }, { label: 'Выполнено' }, { label: 'Выручка' }]}
              rows={[...data.byDay].reverse().map((day) => ({
                key: day.date, cells: [dayLabel(day.date, true), count(day.orders), count(day.completed), money(day.revenue)],
              }))}
            />
          ) : null}
        </Panel>
      ) : null}

      <Panel title="Заказы по часам">
        <Bars
          points={data.byHour.map(({ hour, orders }) => ({ key: String(hour), label: hour % 3 === 0 ? `${hour}:00` : '', title: `${hour}:00–${hour + 1}:00`, value: orders }))}
          unit={t('заказов')}
        />
      </Panel>

      <View style={[styles.split, split && styles.splitRow]}>
        <Panel title="Доставка и самовывоз" split={split}>
          <Shares head="Способ получения" rows={[
            { label: t('Доставка'), ...data.fulfillment.delivery },
            { label: t('Самовывоз'), ...data.fulfillment.pickup },
          ]} />
          <Text style={atlasText.muted}>{t('Клиенты заплатили за доставку')}: {money(totals.deliveryFees)}</Text>
        </Panel>
        <Panel title="Оплата" split={split}>
          <Shares head="Способ оплаты" rows={[
            { label: t('При получении'), ...data.payment.cash },
            { label: t('Перевод по QR'), ...data.payment.qr },
          ]} />
        </Panel>
      </View>

      <View style={[styles.split, split && styles.splitRow]}>
        <Panel title="Популярные блюда" split={split}>
          {data.topDishes.length === 0 ? <Text style={atlasText.muted} translate>Появятся после первого выполненного заказа.</Text> : (
            <AtlasTable
              columns={[{ label: 'Блюдо' }, { label: 'Продано' }, { label: 'Выручка' }]}
              rows={data.topDishes.map((dish) => ({ key: dish.name, cells: [dish.name, count(dish.quantity), money(dish.revenue)] }))}
            />
          )}
        </Panel>
        <Panel title="Причины отмен" split={split}>
          {data.cancelReasons.length === 0 ? <Text style={atlasText.muted} translate>Отмен за этот период не было.</Text> : (
            <AtlasTable
              columns={[{ label: 'Причина' }, { label: 'Заказов' }]}
              rows={data.cancelReasons.map((row) => ({ key: row.reason, cells: [row.reason, count(row.count)] }))}
            />
          )}
        </Panel>
      </View>
    </>
  );
}

function Panel({ title, split = false, children }: { title: string; split?: boolean; children: React.ReactNode }) {
  return (
    <View style={[styles.panel, split && styles.panelHalf]}>
      <Text accessibilityRole="header" style={styles.panelTitle} translate>{title}</Text>
      {children}
    </View>
  );
}

function Tile({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <View style={styles.tile}>
      <Text style={styles.tileLabel}>{label}</Text>
      <Text style={styles.tileValue}>{value}</Text>
      <Text style={styles.tileHint}>{hint}</Text>
    </View>
  );
}

/** Доли двух каналов: одна полоса, числа рядом — цвет не единственный носитель смысла. */
function Shares({ head, rows }: { head: string; rows: { label: string; orders: number; revenue: number }[] }) {
  const mode = useThemeMode();
  const total = rows.reduce((sum, row) => sum + row.orders, 0);
  return (
    <AtlasTable
      columns={[{ label: head, flex: 1.6 }, { label: 'Заказов' }, { label: 'Доля', flex: 1.6 }, { label: 'Выручка', flex: 1.4 }]}
      rows={rows.map((row) => ({
        key: row.label,
        cells: [
          row.label,
          count(row.orders),
          <View key="share" style={styles.shareCell}>
            <View style={styles.share} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <View style={[styles.shareFill, { width: `${total > 0 ? (row.orders / total) * 100 : 0}%`, backgroundColor: BAR[mode] }]} />
            </View>
            <Text style={styles.shareText}>{atlasPercent(row.orders, total)}</Text>
          </View>,
          money(row.revenue),
        ],
      }))}
    />
  );
}

/** label — подпись под столбиком (пустая, когда подписи редеют), title — полное имя для подсказки. */
interface BarPoint { key: string; label: string; title: string; value: number; detail?: string }

const PLOT_HEIGHT = 160;

/** Столбики одной величины: одна шкала от нуля; касание показывает значение столбика. */
function Bars({ points, unit }: { points: BarPoint[]; unit: string }) {
  const mode = useThemeMode();
  const [active, setActive] = useState<number | null>(null);
  const [width, setWidth] = useState(0);
  const max = atlasNiceMax(Math.max(...points.map((point) => point.value), 1));
  const ticks = [max, max / 2, 0];
  const shown = active === null ? null : points[active] ?? null;

  function pick(event: GestureResponderEvent) {
    if (width <= 0 || points.length === 0) return;
    const index = Math.floor((event.nativeEvent.locationX / width) * points.length);
    setActive(Math.min(points.length - 1, Math.max(0, index)));
  }
  const centre = active === null ? 0 : ((active + 0.5) / points.length) * width;

  return (
    <View style={styles.bars}>
      <View style={styles.scale} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {ticks.map((tick) => <Text key={tick} style={styles.scaleText}>{count(tick)}</Text>)}
      </View>
      <View style={styles.plot}>
        <View style={styles.plotBars} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
          onStartShouldSetResponder={() => true} onResponderGrant={pick} onResponderMove={pick}
          onResponderRelease={() => setActive(null)} onResponderTerminate={() => setActive(null)}>
          <View style={[styles.gridLine, styles.gridTop]} />
          <View style={[styles.gridLine, styles.gridMiddle]} />
          {points.map((point, index) => (
            <View key={point.key} style={[styles.slot, active === index && styles.slotActive]} accessible
              accessibilityLabel={`${point.title}: ${count(point.value)} ${unit}${point.detail ? `, ${point.detail}` : ''}`}>
              <View style={[styles.bar, { height: `${(point.value / max) * 100}%`, backgroundColor: BAR[mode] }, active === index && styles.barActive]} />
            </View>
          ))}
        </View>
        <View style={styles.labels} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {points.map((point) => (
            <View key={point.key} style={styles.labelSlot}>
              {point.label ? <Text style={styles.labelText} numberOfLines={1}>{point.label}</Text> : null}
            </View>
          ))}
        </View>
        {shown ? (
          <View pointerEvents="none" style={[styles.tip, centre > width / 2 ? { right: width - centre + 8 } : { left: centre + 8 }]}>
            <Text style={styles.tipTitle}>{shown.title}</Text>
            <Text style={styles.tipText}>{count(shown.value)} {unit}</Text>
            {shown.detail ? <Text style={styles.tipText}>{shown.detail}</Text> : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.card },
  content: { padding: 16, paddingBottom: 24, gap: 16 },

  tile: { paddingVertical: 16, paddingHorizontal: 18, borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.card },
  tileLabel: { color: colors.textMuted, fontSize: 13, lineHeight: 18 },
  tileValue: { marginTop: 6, color: colors.textPrimary, fontSize: 26, lineHeight: 32, fontWeight: '600' },
  tileHint: { marginTop: 2, color: colors.textMuted, fontSize: 13, lineHeight: 18 },

  panel: { gap: 12, paddingVertical: 16, paddingHorizontal: 18, borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.card },
  panelHalf: { flex: 1, minWidth: 0 },
  panelTitle: { color: colors.textPrimary, fontSize: 16, lineHeight: 22, fontWeight: '600' },
  split: { gap: 16 },
  splitRow: { flexDirection: 'row', alignItems: 'flex-start' },

  summary: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', minHeight: 32 },
  summaryText: { color: colors.textSecondary, fontSize: 14 },
  chevronOpen: { transform: [{ rotate: '90deg' }] },

  shareCell: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end' },
  share: { width: 48, height: 8, marginRight: 8, overflow: 'hidden', borderRadius: 4, backgroundColor: colors.background },
  shareFill: { height: '100%', borderRadius: 4 },
  shareText: { color: colors.textPrimary, fontSize: 14, lineHeight: 20, fontVariant: ['tabular-nums'] },

  bars: { flexDirection: 'row', gap: 8 },
  scale: { height: PLOT_HEIGHT, justifyContent: 'space-between' },
  scaleText: { color: colors.textMuted, fontSize: 12, lineHeight: 12, textAlign: 'right', fontVariant: ['tabular-nums'] },
  plot: { flex: 1, minWidth: 0 },
  plotBars: { height: PLOT_HEIGHT, flexDirection: 'row', alignItems: 'stretch', gap: 2, borderBottomWidth: 1, borderBottomColor: colors.border },
  gridLine: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: 'rgba(226, 232, 240, 0.7)' },
  gridTop: { top: 0 },
  gridMiddle: { top: PLOT_HEIGHT / 2 },
  slot: { flex: 1, minWidth: 0, alignItems: 'center', justifyContent: 'flex-end' },
  slotActive: { backgroundColor: colors.background },
  bar: { width: '100%', maxWidth: 28, borderTopLeftRadius: 4, borderTopRightRadius: 4, opacity: 0.86 },
  barActive: { opacity: 1 },
  labels: { flexDirection: 'row', gap: 2, paddingTop: 6 },
  labelSlot: { flex: 1, minWidth: 0, alignItems: 'center', overflow: 'visible' },
  labelText: { width: 56, color: colors.textMuted, fontSize: 12, lineHeight: 14, textAlign: 'center' },
  tip: {
    position: 'absolute', top: 4, minWidth: 140, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 10, backgroundColor: colors.card,
    borderWidth: 1, borderColor: colors.border, shadowColor: '#0F172A', shadowOpacity: 0.14, shadowRadius: 18, shadowOffset: { width: 0, height: 6 }, elevation: 6,
  },
  tipTitle: { color: colors.textPrimary, fontSize: 13, lineHeight: 19, fontWeight: '600' },
  tipText: { color: colors.textPrimary, fontSize: 13, lineHeight: 19 },
});
