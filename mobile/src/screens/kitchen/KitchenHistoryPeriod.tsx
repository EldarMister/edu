import { View } from '@/components/themed';
import React from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { Text } from '@/components/typography';
import { BottomSheet } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { useT } from '@/lib/i18n';
import { dateToIso } from '@/utils/calendarDate';
import { colors, fontSize, radius, spacing } from '@/theme';
import type { KitchenHistoryRange } from '@/services/api/kitchen';

/** Пресеты PWA ReportPeriodFilter (REPORT_PERIODS). */
export type PeriodPreset = 'today' | 'yesterday' | 'week' | 'month' | 'currentMonth' | 'lastMonth' | 'all' | 'custom';
export type PeriodOption = { value: Exclude<PeriodPreset, 'custom'>; label: string };
export const REPORT_PERIODS: PeriodOption[] = [
  { value: 'today', label: 'Сегодня' },
  { value: 'yesterday', label: 'Вчера' },
  { value: 'week', label: 'Последние 7 дней' },
  { value: 'month', label: 'Последние 30 дней' },
  { value: 'currentMonth', label: 'Этот месяц' },
  { value: 'lastMonth', label: 'Прошлый месяц' },
  { value: 'all', label: 'Всё время' },
];
const DEFAULT_PRESETS = REPORT_PERIODS.filter(({ value }) => value !== 'month');
const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const MONTHS_GENITIVE = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const WEEKDAYS = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];

function shiftDay(day: Date, offset: number) {
  return dateToIso(new Date(day.getFullYear(), day.getMonth(), day.getDate() + offset, 12));
}

/** PWA warehousePeriodRange на локальном календаре устройства. */
export function presetRange(preset: PeriodPreset, today: Date, custom: { from: string; to: string }): { from?: string; to?: string } {
  if (preset === 'custom') return custom;
  if (preset === 'all') return {};
  if (preset === 'yesterday') return { from: shiftDay(today, -1), to: shiftDay(today, -1) };
  if (preset === 'week') return { from: shiftDay(today, -6), to: shiftDay(today, 0) };
  if (preset === 'month') return { from: shiftDay(today, -29), to: shiftDay(today, 0) };
  if (preset === 'currentMonth') return { from: dateToIso(new Date(today.getFullYear(), today.getMonth(), 1, 12)), to: shiftDay(today, 0) };
  if (preset === 'lastMonth') {
    return {
      from: dateToIso(new Date(today.getFullYear(), today.getMonth() - 1, 1, 12)),
      to: dateToIso(new Date(today.getFullYear(), today.getMonth(), 0, 12)),
    };
  }
  return { from: shiftDay(today, 0), to: shiftDay(today, 0) };
}

function caption(from?: string, to?: string) {
  if (!from || !to) return 'Выбрать период';
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  const withYear = fy !== ty;
  const format = (y: number, m: number, d: number) => `${d} ${MONTHS_GENITIVE[m - 1]}${withYear ? ` ${y} г.` : ''}`;
  return from === to ? format(fy, fm, fd) : `${format(fy, fm, fd)} — ${format(ty, tm, td)}`;
}

/**
 * Период истории кухни («Завершённые»/«Отказанные») — PWA useListPeriod('kitchenHistory', 'today').
 */
export function useKitchenHistoryPeriod() {
  const [preset, setPreset] = React.useState<PeriodPreset>('today');
  const [custom, setCustom] = React.useState({ from: '', to: '' });
  const today = new Date();
  const range = presetRange(preset, today, custom);
  const historyRange: KitchenHistoryRange = { from: range.from ?? '2000-01-01', to: range.to ?? dateToIso(today) };
  const filter = <PeriodFilter preset={preset} range={range} label="Период" allCaption="За всё время"
    onPreset={(value) => { setPreset(value); setCustom({ from: '', to: '' }); }}
    onRange={(from, to) => { setPreset('custom'); setCustom({ from, to }); }} />;
  return { range: historyRange, filter };
}

/** Порт PWA ReportPeriodFilter: кнопка с подписью периода, календарь диапазона и пресеты. */
export function PeriodFilter({ preset, range, presets = DEFAULT_PRESETS, label: dialogLabel = 'Период отчёта', allCaption = 'Всё время', onPreset, onRange }: {
  preset: PeriodPreset;
  range: { from?: string; to?: string };
  presets?: readonly PeriodOption[];
  label?: string;
  allCaption?: string;
  onPreset: (preset: Exclude<PeriodPreset, 'custom'>) => void;
  onRange: (from: string, to: string) => void;
}) {
  const t = useT();
  const [open, setOpen] = React.useState(false);
  const today = new Date();
  const todayKey = dateToIso(today);
  const [month, setMonth] = React.useState(() => new Date(today.getFullYear(), today.getMonth(), 1, 12));
  const [start, setStart] = React.useState('');
  const { width } = useWindowDimensions();
  const label = preset === 'all' ? allCaption
    : range.from && range.to ? caption(range.from, range.to) : presets.find((item) => item.value === preset)?.label ?? 'Выбрать период';

  const toggle = () => {
    if (open) { setOpen(false); return; }
    const anchor = range.to && range.to <= todayKey ? new Date(`${range.to}T12:00:00`) : today;
    const valid = Number.isFinite(anchor.getTime()) ? anchor : today;
    setMonth(new Date(valid.getFullYear(), valid.getMonth(), 1, 12));
    setStart('');
    setOpen(true);
  };
  const chooseDay = (day: string) => {
    if (!start) { setStart(day); return; }
    const [from, to] = day < start ? [day, start] : [start, day];
    onRange(from, to);
    setOpen(false);
  };

  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const atCurrentMonth = year === today.getFullYear() && monthIndex === today.getMonth();
  const leading = (new Date(year, monthIndex, 1, 12).getDay() + 6) % 7;
  const days = new Date(year, monthIndex + 1, 0, 12).getDate();
  const rangeStart = start || range.from;
  const rangeEnd = start || range.to;
  const cellSize = Math.min(44, Math.floor((Math.min(width, 520) - 40) / 7));

  return (
    <>
      <FastPressable accessibilityRole="button" accessibilityLabel={`${t(dialogLabel)}: ${t(label)}`}
        accessibilityState={{ expanded: open }} onPress={toggle}
        style={({ pressed }) => [styles.trigger, (pressed || open) && styles.triggerActive]}>
        <Text style={styles.triggerText} numberOfLines={1} translate>{label}</Text>
        <View style={styles.caret} />
      </FastPressable>
      <BottomSheet visible={open} onClose={() => setOpen(false)} title={dialogLabel} sheet maxHeight="88%">
        <View style={styles.monthRow}>
          <FastPressable accessibilityLabel="Предыдущий месяц" style={styles.monthButton}
            onPress={() => setMonth(new Date(year, monthIndex - 1, 1, 12))}>
            <Text style={styles.monthArrow}>‹</Text>
          </FastPressable>
          <Text style={styles.monthTitle} translate>{MONTHS[monthIndex]}</Text>
          <Text style={styles.monthTitle}>{year}</Text>
          <FastPressable accessibilityLabel="Следующий месяц" disabled={atCurrentMonth}
            style={[styles.monthButton, atCurrentMonth && styles.disabled]}
            onPress={() => setMonth(new Date(year, monthIndex + 1, 1, 12))}>
            <Text style={styles.monthArrow}>›</Text>
          </FastPressable>
        </View>
        <View style={[styles.grid, { width: cellSize * 7 }]}>
          {WEEKDAYS.map((day) => <Text key={day} style={[styles.weekday, { width: cellSize }]} translate>{day}</Text>)}
          {Array.from({ length: leading }, (_, index) => <View key={`empty-${index}`} style={{ width: cellSize, height: cellSize }} />)}
          {Array.from({ length: days }, (_, index) => {
            const key = dateToIso(new Date(year, monthIndex, index + 1, 12));
            const disabled = key > todayKey;
            const low = rangeStart && rangeEnd ? (rangeStart < rangeEnd ? rangeStart : rangeEnd) : '';
            const high = rangeStart && rangeEnd ? (rangeStart < rangeEnd ? rangeEnd : rangeStart) : '';
            const inRange = !!low && key >= low && key <= high;
            const edge = key === rangeStart || key === rangeEnd;
            return (
              <FastPressable key={key} disabled={disabled} onPress={() => chooseDay(key)}
                accessibilityState={{ selected: inRange, disabled }}
                style={[styles.day, { width: cellSize, height: cellSize }, inRange && styles.dayInRange, edge && styles.dayEdge, disabled && styles.disabled]}>
                <Text style={[styles.dayText, key === todayKey && styles.dayToday, edge && styles.dayEdgeText]}>{index + 1}</Text>
              </FastPressable>
            );
          })}
        </View>
        <Text style={styles.hint} translate>{start ? 'Выберите конец периода' : 'Выберите начало и конец периода'}</Text>
        <View style={styles.presets}>
          {presets.map(({ value, label: presetLabel }) => {
            const active = !start && preset === value;
            const text = value === 'all' ? allCaption
              : value === 'currentMonth' ? MONTHS[today.getMonth()]
                : value === 'lastMonth' ? MONTHS[(today.getMonth() + 11) % 12] : presetLabel;
            return (
              <FastPressable key={value} accessibilityState={{ selected: active }}
                onPress={() => { onPreset(value); setOpen(false); }}
                style={[styles.preset, active && styles.presetActive]}>
                <Text style={[styles.presetText, active && styles.presetTextActive]} translate>{text}</Text>
              </FastPressable>
            );
          })}
        </View>
      </BottomSheet>
    </>
  );
}

const styles = StyleSheet.create({
  trigger: { minHeight: 36, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, paddingHorizontal: 10, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, backgroundColor: colors.card },
  triggerActive: { backgroundColor: colors.background },
  triggerText: { flexShrink: 1, fontSize: fontSize.sm, color: colors.textPrimary },
  caret: { marginTop: 4, width: 0, height: 0, borderLeftWidth: 4, borderRightWidth: 4, borderTopWidth: 4, borderLeftColor: 'transparent', borderRightColor: 'transparent', borderTopColor: colors.textPrimary },
  monthRow: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 36, marginBottom: 5 },
  monthButton: { width: 32, height: 32, borderRadius: 4, alignItems: 'center', justifyContent: 'center' },
  monthArrow: { fontSize: 22, lineHeight: 28, color: colors.textPrimary },
  monthTitle: { flex: 1, textAlign: 'center', fontSize: fontSize.sm, fontWeight: '600', color: colors.textPrimary },
  grid: { flexDirection: 'row', flexWrap: 'wrap', alignSelf: 'center' },
  weekday: { textAlign: 'center', paddingVertical: 4, fontSize: 12, color: colors.textMuted },
  day: { alignItems: 'center', justifyContent: 'center', borderRadius: 4 },
  dayInRange: { backgroundColor: colors.primarySoft },
  dayEdge: { backgroundColor: colors.primary },
  dayText: { fontSize: fontSize.sm, color: colors.textPrimary },
  dayToday: { fontWeight: '700' },
  dayEdgeText: { color: colors.white },
  disabled: { opacity: 0.36 },
  hint: { marginTop: spacing.sm, fontSize: 12, color: colors.textMuted, textAlign: 'center' },
  presets: { marginTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.sm, gap: 4 },
  preset: { minHeight: 40, justifyContent: 'center', paddingHorizontal: spacing.sm, borderRadius: 4 },
  presetActive: { backgroundColor: colors.primarySoft },
  presetText: { fontSize: fontSize.sm, color: colors.textPrimary },
  presetTextActive: { color: colors.primary },
});
