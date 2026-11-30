import React from 'react';
import { Modal, Platform, StyleSheet, useWindowDimensions } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScrollView, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { HandTargetModal } from '@/features/hand-control/targets';
import { HandPointer } from '@/features/hand-control/HandPointer';
import { PwaIcon } from '@/components/PwaIcon';
import { sheetTiming } from '@/components/motion';
import { useRadioOverlayBlocker } from '@/features/ptt/radioVisibility';
import { useT } from '@/lib/i18n';
import { colors, useThemedStyle } from '@/theme';
import { calendarCells, calendarMonth, dateToIso, shiftCalendarMonth } from '@/utils/calendarDate';

/** Port of PWA warehouse/ReportPeriodFilter: a trigger with the range caption and a range calendar with presets. */
export const REPORT_PERIODS = [
  { value: 'today', label: 'Сегодня' },
  { value: 'yesterday', label: 'Вчера' },
  { value: 'week', label: 'Последние 7 дней' },
  { value: 'month', label: 'Последние 30 дней' },
  { value: 'currentMonth', label: 'Этот месяц' },
  { value: 'lastMonth', label: 'Прошлый месяц' },
  { value: 'all', label: 'Всё время' },
] as const;
export type ReportPeriodPreset = typeof REPORT_PERIODS[number]['value'] | 'custom';
export type PresetOption = { value: Exclude<ReportPeriodPreset, 'custom'>; label: string };

const WEEKDAYS = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];
const MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
const MONTHS_OF = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const PANEL_WIDTH = 480;
const DEFAULT_PRESETS = REPORT_PERIODS.filter(({ value }) => value !== 'month');

function parts(day: string) {
  const [year, month, date] = day.split('-').map(Number);
  return { year, month: month - 1, date };
}
const shortDay = (day: string) => { const { month, date } = parts(day); return `${date} ${MONTHS_OF[month]}`; };
const fullDay = (day: string) => { const { year, month, date } = parts(day); return `${date} ${MONTHS_OF[month]} ${year} г.`; };
const capital = (value: string) => value[0].toLocaleUpperCase('ru') + value.slice(1);

export function reportRangeCaption(from?: string, to?: string) {
  if (!from || !to || !/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return 'Выбрать период';
  const format = from.slice(0, 4) === to.slice(0, 4) ? shortDay : fullDay;
  return from === to ? format(from) : `${format(from)} — ${format(to)}`;
}

/** Range of a preset relative to today (local calendar day, ISO). */
export function reportPeriodRange(preset: ReportPeriodPreset, today: string, from = '', to = ''): { dateFrom?: string; dateTo?: string } {
  if (preset === 'custom') return { dateFrom: from, dateTo: to };
  if (preset === 'all') return {};
  const { year, month, date } = parts(today);
  const day = (offset: number, monthOffset = 0, dayOfMonth = date) => {
    const value = new Date(0);
    value.setHours(12, 0, 0, 0);
    value.setFullYear(year, month + monthOffset, dayOfMonth + offset);
    return dateToIso(value);
  };
  if (preset === 'currentMonth') return { dateFrom: day(0, 0, 1), dateTo: today };
  if (preset === 'lastMonth') return { dateFrom: day(0, -1, 1), dateTo: day(0, 0, 0) };
  const back = { today: 0, yesterday: 1, week: 6, month: 29 }[preset];
  const start = day(-back);
  return { dateFrom: start, dateTo: preset === 'yesterday' ? start : today };
}

export function ReportPeriodFilter({ preset, today, range, label: dialogLabel = 'Период отчёта', allCaption = 'Всё время',
  presets = DEFAULT_PRESETS, includeAll = true, onPreset, onRange }: {
  preset: ReportPeriodPreset;
  today: string;
  range: { dateFrom?: string; dateTo?: string };
  label?: string;
  allCaption?: string;
  presets?: readonly PresetOption[];
  includeAll?: boolean;
  onPreset: (preset: Exclude<ReportPeriodPreset, 'custom'>) => void;
  onRange: (from: string, to: string) => void;
}) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const screen = useWindowDimensions();
  const surface = useThemedStyle(styles.panel);
  const trigger = React.useRef<View>(null);
  const [open, setOpen] = React.useState(false);
  useRadioOverlayBlocker(open);
  const [anchor, setAnchor] = React.useState<{ x: number; y: number; height: number } | null>(null);
  const [viewport, setViewport] = React.useState({ width: screen.width, height: screen.height });
  const [contentHeight, setContentHeight] = React.useState(405);
  const panelRef = React.useRef<View>(null);
  const [month, setMonth] = React.useState(() => calendarMonth(today));
  const [start, setStart] = React.useState('');
  const { dateFrom, dateTo } = range;
  const caption = preset === 'all' ? allCaption
    : dateFrom && dateTo ? reportRangeCaption(dateFrom, dateTo) : presets.find(({ value }) => value === preset)?.label ?? 'Выбрать период';
  const currentDay = parts(today);
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const atCurrentMonth = year === currentDay.year && monthIndex === currentDay.month;
  const firstYear = Math.min(2012, year, Number(dateFrom?.slice(0, 4)) || 2012);
  const monthOptions = MONTHS.map((label, index) => ({ label, value: String(index) }))
    .filter(({ value }) => year !== currentDay.year || Number(value) <= currentDay.month);
  const yearOptions = Array.from({ length: currentDay.year - firstYear + 1 }, (_, index) => {
    const value = String(firstYear + index);
    return { label: value, value, translate: false };
  });
  const rangeStart = start || dateFrom;
  const rangeEnd = start || dateTo;
  const width = Math.max(1, Math.min(PANEL_WIDTH, viewport.width - insets.left - insets.right - 16));
  const narrow = viewport.width < 480;
  const cells = React.useMemo(() => calendarCells(month), [month]);

  const measureTrigger = React.useCallback(() => {
    trigger.current?.measureInWindow((x, y, measuredWidth, height) => {
      if (measuredWidth > 0 && height > 0) setAnchor({ x, y, height });
    });
  }, []);
  React.useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(measureTrigger);
    return () => cancelAnimationFrame(frame);
  }, [open, measureTrigger, screen.width, screen.height]);

  function show() {
    setAnchor(null);
    setMonth(calendarMonth(dateTo && dateTo <= today ? dateTo : today));
    setStart('');
    setOpen(true);
  }
  function choose(day: string) {
    if (!start) { setStart(day); return; }
    const [from, to] = day < start ? [day, start] : [start, day];
    onRange(from, to);
    setOpen(false);
  }

  const topEdge = 8 + (Platform.OS === 'ios' ? insets.top : 0);
  const bottomEdge = viewport.height - 8 - (Platform.OS === 'ios' ? insets.bottom : 0);
  const maxHeight = Math.max(1, bottomEdge - topEdge);
  const height = Math.min(contentHeight, maxHeight);
  const below = anchor ? anchor.y + anchor.height + 6 : topEdge;
  const top = anchor && below + height > bottomEdge ? Math.max(topEdge, anchor.y - height - 6) : below;
  const left = Math.max(insets.left + 8, Math.min(anchor?.x ?? 8, viewport.width - insets.right - width - 8));
  const monthName = (offset: number) => capital(MONTHS[(parts(today).month + offset + 12) % 12]);

  return <>
    <View ref={trigger} collapsable={false}>
      <FastPressable onPress={() => open ? setOpen(false) : show()} accessibilityRole="button"
        accessibilityLabel={`${t(dialogLabel)}: ${t(caption)}`} accessibilityState={{ expanded: open }}
        style={[styles.trigger, open && styles.triggerOpen]}>
        <Text style={styles.triggerText} numberOfLines={1} translate>{caption}</Text>
        <View style={styles.caret} />
      </FastPressable>
    </View>
    <Modal visible={open} transparent hardwareAccelerated animationType="none" onShow={measureTrigger} onRequestClose={() => setOpen(false)}>
      <HandTargetModal>
      <View style={styles.viewport} onLayout={({ nativeEvent: { layout } }) => {
        setViewport((last) => last.width === layout.width && last.height === layout.height ? last : layout);
        measureTrigger();
      }}>
      <FastPressable style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} accessibilityLabel="Закрыть" handExclude={panelRef} />
      {anchor ? <Animated.View ref={panelRef} collapsable={false} entering={FadeIn.duration(sheetTiming.enterMs)}
        accessibilityViewIsModal accessibilityLabel={t(dialogLabel)} style={[surface, { top, left, width, maxHeight }]}>
        <ScrollView contentContainerStyle={[styles.panelContent, !narrow && styles.panelWide]} bounces={false}
          onContentSizeChange={(_, height) => { if (height > 0) setContentHeight(height + 2); }}>
          <View style={styles.calendar}>
            <View style={styles.monthRow}>
              <FastPressable style={styles.arrow} accessibilityLabel="Предыдущий месяц" onPress={() => setMonth((current) => shiftCalendarMonth(current, -1))}>
                <PwaIcon name="chevronLeft" size={18} color={colors.textPrimary} />
              </FastPressable>
              <AnchoredSelectScope>
                <Select title="Месяц" value={String(monthIndex)} options={monthOptions} searchable={false}
                  style={styles.monthSelect} onChange={(value) => setMonth(shiftCalendarMonth(month, Number(value) - monthIndex))} />
                <Select title="Год" value={String(year)} options={yearOptions} searchable={false} style={styles.yearSelect}
                  onChange={(value) => {
                    const targetYear = Number(value);
                    const targetMonth = targetYear === currentDay.year ? Math.min(monthIndex, currentDay.month) : monthIndex;
                    setMonth(shiftCalendarMonth(month, (targetYear - year) * 12 + targetMonth - monthIndex));
                  }} />
              </AnchoredSelectScope>
              <FastPressable style={[styles.arrow, atCurrentMonth && styles.disabled]} disabled={atCurrentMonth}
                accessibilityLabel="Следующий месяц" onPress={() => setMonth((current) => shiftCalendarMonth(current, 1))}>
                <PwaIcon name="chevronRight" size={18} color={colors.textPrimary} />
              </FastPressable>
            </View>
            <View style={styles.week}>{WEEKDAYS.map((day) => <Text key={day} style={styles.weekday} translate>{day}</Text>)}</View>
            {Array.from({ length: 6 }, (_, week) => <View key={week} style={styles.week}>
              {Array.from({ length: 7 }, (_, index) => {
                const cell = cells[week * 7 + index];
                if (!cell || cell.outside) return <View key={index} style={styles.day} />;
                const future = cell.iso > today;
                const edge = cell.iso === rangeStart || cell.iso === rangeEnd;
                const inRange = !!(rangeStart && rangeEnd && cell.iso >= rangeStart && cell.iso <= rangeEnd);
                return <FastPressable key={cell.iso} disabled={future} onPress={() => choose(cell.iso)}
                  accessibilityRole="button" accessibilityLabel={fullDay(cell.iso)} accessibilityState={{ selected: inRange, disabled: future }}
                  style={[styles.day, inRange && styles.dayInRange, edge && styles.dayEdge, future && styles.disabled]}>
                  <Text style={[styles.dayText, cell.iso === today && styles.dayToday, (inRange || edge) && styles.dayTextSelected]}>{cell.date.getDate()}</Text>
                </FastPressable>;
              })}
            </View>)}
            <Text style={styles.hint} accessibilityLiveRegion="polite" translate>
              {start ? 'Выберите конец периода' : 'Выберите начало и конец периода'}
            </Text>
          </View>
          <View style={[styles.presets, narrow ? styles.presetsNarrow : styles.presetsWide]}>
            {presets.filter(({ value }) => includeAll || value !== 'all').map(({ value, label }) => {
              const pressed = !start && preset === value;
              return <FastPressable key={value} accessibilityRole="button" accessibilityState={{ selected: pressed }}
                style={[styles.preset, narrow && styles.presetHalf, pressed && styles.presetPressed]}
                onPress={() => { onPreset(value); setOpen(false); }}>
                <Text style={[styles.presetText, pressed && styles.presetTextPressed]} translate>
                  {value === 'all' ? allCaption : value === 'currentMonth' ? monthName(0) : value === 'lastMonth' ? monthName(-1) : label}
                </Text>
              </FastPressable>;
            })}
          </View>
        </ScrollView>
      </Animated.View> : null}
      </View>
      <HandPointer />
      </HandTargetModal>
    </Modal>
  </>;
}

const styles = StyleSheet.create({
  trigger: { minHeight: 36, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 10,
    borderWidth: 1, borderColor: colors.border, borderRadius: 8, backgroundColor: colors.card },
  triggerOpen: { backgroundColor: colors.background },
  triggerText: { fontSize: 14, color: colors.textPrimary, flexShrink: 1 },
  caret: { width: 0, height: 0, borderLeftWidth: 4, borderRightWidth: 4, borderTopWidth: 4, borderLeftColor: 'transparent',
    borderRightColor: 'transparent', borderTopColor: colors.textPrimary, marginTop: 2 },
  viewport: { flex: 1 },
  panel: { position: 'absolute', backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: 8,
    shadowColor: '#0F172A', shadowOpacity: 0.14, shadowRadius: 14, shadowOffset: { width: 0, height: 8 }, elevation: 10 },
  panelContent: { padding: 12, gap: 12 },
  panelWide: { flexDirection: 'row' },
  calendar: { flex: 1, minWidth: 0 },
  monthRow: { flexDirection: 'row', alignItems: 'center', minHeight: 36, marginBottom: 5, gap: 4 },
  monthSelect: { flex: 1, minWidth: 0, height: 32, paddingHorizontal: 6, gap: 4, borderRadius: 5 },
  yearSelect: { width: 72, height: 32, paddingHorizontal: 6, gap: 4, borderRadius: 5 },
  arrow: { width: 32, height: 32, borderRadius: 4, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.36 },
  week: { flexDirection: 'row', gap: 1 },
  weekday: { flex: 1, textAlign: 'center', paddingVertical: 4, fontSize: 12, color: colors.textMuted },
  day: { flex: 1, minHeight: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 4 },
  dayInRange: { borderRadius: 0, backgroundColor: 'rgba(0, 91, 255, 0.86)' },
  dayEdge: { borderRadius: 5, backgroundColor: colors.primary },
  dayText: { fontSize: 14, fontWeight: '500', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  dayToday: { fontWeight: '700' },
  dayTextSelected: { color: colors.white },
  hint: { paddingTop: 8, fontSize: 12, color: colors.textMuted },
  presets: { gap: 4 },
  presetsWide: { width: 144, paddingLeft: 10, borderLeftWidth: 1, borderLeftColor: colors.border },
  presetsNarrow: { flexDirection: 'row', flexWrap: 'wrap', paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.border },
  preset: { minHeight: 34, justifyContent: 'center', paddingHorizontal: 8, paddingVertical: 6, borderRadius: 4 },
  presetHalf: { width: '49%' },
  presetPressed: { backgroundColor: 'rgba(0, 91, 255, 0.10)' },
  presetText: { fontSize: 14, color: colors.textPrimary },
  presetTextPressed: { color: colors.primary },
});
