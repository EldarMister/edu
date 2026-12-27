import React from 'react';
import { Modal, PanResponder, Platform, StyleSheet, useWindowDimensions, type GestureResponderEvent } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { Easing, FadeIn, Keyframe } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScrollView, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { SlidingTabs } from '@/components/SlidingTabs';
import { HandTargetModal } from '@/features/hand-control/targets';
import { HandPointer } from '@/features/hand-control/HandPointer';
import { PwaIcon } from '@/components/PwaIcon';
import { sheetTiming } from '@/components/motion';
import { useRadioOverlayBlocker } from '@/features/ptt/radioVisibility';
import { useT } from '@/lib/i18n';
import { colors, useThemeColor, useThemedStyle } from '@/theme';
import { posLayout, usePos } from '@/theme/pos';
import { calendarCells, calendarMonth, shiftCalendarMonth } from '@/utils/calendarDate';
import {
  cellUnderFinger, chooseDay, dayParts, draftRange, EMPTY_DRAFT, enterDay, fullReportDay, pressDay, releaseAway, releaseDay,
  REPORT_PERIODS, reportRangeCaption, type DayPress, type PeriodPick, type PresetOption, type RangeDraft, type ReportPeriodPreset,
} from './reportPeriod';

export { REPORT_PERIODS, reportPeriodRange, reportRangeCaption } from './reportPeriod';
export type { PresetOption, ReportPeriodPreset } from './reportPeriod';

/**
 * Port of PWA warehouse/ReportPeriodFilter: a trigger with the range caption and a range calendar with presets.
 * Press a day and drag to the last one: letting go picks the period, also away from the days; two taps still work.
 * The presets are a column on the kitchen's sliding pill: it springs to the chosen one, can be dragged, and the
 * panel closes once it arrives.
 */
const WEEKDAYS = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];
const MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
const PANEL_WIDTH = 480;
const DEFAULT_PRESETS = REPORT_PERIODS.filter(({ value }) => value !== 'month');
/** Long enough to see the preset's pill arrive before the panel closes. */
const PRESET_CLOSE_DELAY = 260;
/** A finger that moved this far from where it came down is dragging across the days. */
const DRAG_SLOP = 4;
// New range cells fill in and the edges pop (PWA report-period-fill / report-period-edge).
const RANGE_FILL = new Keyframe({
  0: { opacity: 0.3, transform: [{ scale: 0.9 }] },
  100: { opacity: 1, transform: [{ scale: 1 }], easing: Easing.bezier(0.2, 0.8, 0.3, 1) },
}).duration(220);
const EDGE_POP = new Keyframe({
  0: { transform: [{ scale: 0.72 }] },
  60: { transform: [{ scale: 1.1 }], easing: Easing.bezier(0.3, 1.5, 0.5, 1) },
  100: { transform: [{ scale: 1 }] },
}).duration(320);

const capital = (value: string) => value[0].toLocaleUpperCase('ru') + value.slice(1);

export function ReportPeriodFilter({ preset, today, range, label: dialogLabel = 'Период отчёта', allCaption = 'Всё время',
  todayCaption, tile = false, presets = DEFAULT_PRESETS, includeAll = true, onPreset, onRange }: {
  preset: ReportPeriodPreset;
  today: string;
  range: { dateFrom?: string; dateTo?: string };
  label?: string;
  allCaption?: string;
  /** What to write instead of the date while the period is today. */
  todayCaption?: string;
  /** A tile in the top row of the till, like its neighbours. */
  tile?: boolean;
  presets?: readonly PresetOption[];
  includeAll?: boolean;
  onPreset: (preset: Exclude<ReportPeriodPreset, 'custom'>) => void;
  onRange: (from: string, to: string) => void;
}) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const screen = useWindowDimensions();
  const surface = useThemedStyle(styles.panel);
  const mapColor = useThemeColor();
  const till = usePos();
  const trigger = React.useRef<View>(null);
  const [open, setOpen] = React.useState(false);
  useRadioOverlayBlocker(open);
  const [anchor, setAnchor] = React.useState<{ x: number; y: number; height: number } | null>(null);
  const [viewport, setViewport] = React.useState({ width: screen.width, height: screen.height });
  const [contentHeight, setContentHeight] = React.useState(405);
  const panelRef = React.useRef<View>(null);
  const [month, setMonth] = React.useState(() => calendarMonth(today));
  // The period being picked: its first day and the day under the finger. A ref keeps it current within a gesture.
  const [draft, setDraftState] = React.useState<RangeDraft>(EMPTY_DRAFT);
  const draftRef = React.useRef(draft);
  const setDraft = (next: RangeDraft) => { draftRef.current = next; setDraftState(next); };
  // A press on a day; the cell it came down in and where in it; the grid's sizes for following the finger.
  const press = React.useRef<DayPress | null>(null);
  const origin = React.useRef<{ index: number; x: number; y: number } | null>(null);
  const grid = React.useRef({ stride: 0, row: 0, rows: 6 });
  const [dragging, setDragging] = React.useState(false);
  const closing = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const { dateFrom, dateTo } = range;
  const caption = preset === 'all' ? allCaption : preset === 'today' && todayCaption ? todayCaption
    : dateFrom && dateTo ? reportRangeCaption(dateFrom, dateTo, today) : presets.find(({ value }) => value === preset)?.label ?? 'Выбрать период';
  const currentDay = dayParts(today);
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
  const { rangeStart, rangeEnd } = draftRange(draft, dateFrom, dateTo);
  const width = Math.max(1, Math.min(PANEL_WIDTH, viewport.width - insets.left - insets.right - 16));
  const narrow = viewport.width < 480;
  const cells = React.useMemo(() => calendarCells(month), [month]);
  const cellsRef = React.useRef(cells);
  cellsRef.current = cells;
  const shown = presets.filter(({ value }) => includeAll || value !== 'all');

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
  React.useEffect(() => () => { if (closing.current) clearTimeout(closing.current); }, []);

  function close() {
    if (closing.current) clearTimeout(closing.current);
    closing.current = null;
    press.current = null;
    origin.current = null;
    setDragging(false);
    setOpen(false);
  }
  function show() {
    setAnchor(null);
    setMonth(calendarMonth(dateTo && dateTo <= today ? dateTo : today));
    setDraft(EMPTY_DRAFT);
    press.current = null;
    setOpen(true);
  }
  function commit(pick: PeriodPick | null) {
    if (!pick) return;
    onRange(pick.from, pick.to);
    close();
  }

  // The responder lives as long as the panel: it reads the current state from here.
  const latest = React.useRef({ commit, today });
  latest.current = { commit, today };
  const selectable = (index: number) => {
    const cell = cellsRef.current[index];
    return cell && !cell.outside && cell.iso <= latest.current.today ? cell.iso : '';
  };
  const follow = (dx: number, dy: number) => {
    const from = origin.current;
    return from ? selectable(cellUnderFinger(from.index, from.x, from.y, dx, dy, grid.current)) : '';
  };
  const days = React.useMemo(() => PanResponder.create({
    // A finger that came down on a day and moves is dragging across the days: the days take it from the cell.
    onMoveShouldSetPanResponderCapture: (_, gesture) => !!press.current && !!origin.current
      && Math.max(Math.abs(gesture.dx), Math.abs(gesture.dy)) > DRAG_SLOP,
    onPanResponderGrant: () => setDragging(true),
    onPanResponderMove: (_, gesture) => {
      const day = follow(gesture.dx, gesture.dy);
      if (!day) return;
      const next = enterDay(draftRef.current, press.current, day, latest.current.today);
      press.current = next.press;
      if (next.draft !== draftRef.current) setDraft(next.draft);
    },
    onPanResponderRelease: (_, gesture) => {
      const day = follow(gesture.dx, gesture.dy);
      const gestureDraft = draftRef.current;
      const gesturePress = press.current;
      press.current = null;
      origin.current = null;
      setDragging(false);
      latest.current.commit(day ? releaseDay(gestureDraft, gesturePress, day) : releaseAway(gestureDraft, gesturePress));
    },
    onPanResponderTerminationRequest: () => false,
    onPanResponderTerminate: () => {
      press.current = null;
      origin.current = null;
      setDragging(false);
    },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), []);

  function pressIn(iso: string, index: number, event: GestureResponderEvent) {
    origin.current = { index, x: event.nativeEvent.locationX, y: event.nativeEvent.locationY };
    const next = pressDay(draftRef.current, iso);
    press.current = next.press;
    setDraft(next.draft);
  }
  function tap(iso: string) {
    const gesture = press.current;
    press.current = null;
    origin.current = null;
    if (gesture) { commit(releaseDay(draftRef.current, gesture, iso)); return; }
    // No press before it (a screen reader or a hand target): the PWA keyboard path.
    const next = chooseDay(draftRef.current, iso);
    if (next.pick) commit(next.pick);
    else setDraft(next.draft);
  }

  const topEdge = 8 + (Platform.OS === 'ios' ? insets.top : 0);
  const bottomEdge = viewport.height - 8 - (Platform.OS === 'ios' ? insets.bottom : 0);
  const maxHeight = Math.max(1, bottomEdge - topEdge);
  const height = Math.min(contentHeight, maxHeight);
  const below = anchor ? anchor.y + anchor.height + 6 : topEdge;
  const top = anchor && below + height > bottomEdge ? Math.max(topEdge, anchor.y - height - 6) : below;
  const left = Math.max(insets.left + 8, Math.min(anchor?.x ?? 8, viewport.width - insets.right - width - 8));
  const monthName = (offset: number) => capital(MONTHS[(currentDay.month + offset + 12) % 12]);

  return <>
    <View ref={trigger} collapsable={false} style={tile && styles.tileRoom}>
      <FastPressable onPress={() => open ? close() : show()} accessibilityRole="button"
        accessibilityLabel={`${t(dialogLabel)}: ${t(caption)}`} accessibilityState={{ expanded: open }}
        style={tile ? ({ pressed }) => [styles.tile, { backgroundColor: open || pressed ? till.press : till.tile }] : [styles.trigger, open && styles.triggerOpen]}>
        <Text style={[styles.triggerText, tile && [styles.tileText, { color: till.ink }]]} numberOfLines={1} translate>{caption}</Text>
        <View style={[styles.caret, tile && { borderTopColor: till.ink }]} />
      </FastPressable>
    </View>
    <Modal visible={open} transparent hardwareAccelerated animationType="none" onShow={measureTrigger} onRequestClose={close}>
      {/* The preset pill is dragged by a gesture handler: inside a modal it needs its own root. */}
      <GestureHandlerRootView style={styles.viewport}>
      <HandTargetModal>
      <View style={styles.viewport} onLayout={({ nativeEvent: { layout } }) => {
        setViewport((last) => last.width === layout.width && last.height === layout.height ? last : layout);
        measureTrigger();
      }}>
      <FastPressable style={StyleSheet.absoluteFill} onPress={close} accessibilityLabel="Закрыть" handExclude={panelRef} />
      {anchor ? <Animated.View ref={panelRef} collapsable={false} entering={FadeIn.duration(sheetTiming.enterMs)}
        accessibilityViewIsModal accessibilityLabel={t(dialogLabel)} style={[surface, { top, left, width, maxHeight }]}>
        <ScrollView contentContainerStyle={[styles.panelContent, !narrow && styles.panelWide]} bounces={false} scrollEnabled={!dragging}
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
            <View {...days.panHandlers} onLayout={({ nativeEvent: { layout } }) => {
              // Seven columns with a 1-point gap; six weeks without one.
              grid.current = { stride: (layout.width + 1) / 7, row: layout.height / 6, rows: 6 };
            }}>
              {Array.from({ length: 6 }, (_, week) => <View key={week} style={styles.week}>
                {Array.from({ length: 7 }, (_, column) => {
                  const index = week * 7 + column;
                  const cell = cells[index];
                  if (!cell || cell.outside) return <View key={index} style={styles.day} />;
                  const future = cell.iso > today;
                  const edge = cell.iso === rangeStart || cell.iso === rangeEnd;
                  const inRange = !!(rangeStart && rangeEnd && cell.iso >= rangeStart && cell.iso <= rangeEnd);
                  return <FastPressable key={cell.iso} disabled={future} onPressIn={(event) => pressIn(cell.iso, index, event)}
                    onPress={() => tap(cell.iso)}
                    accessibilityRole="button" accessibilityLabel={fullReportDay(cell.iso)} accessibilityState={{ selected: inRange, disabled: future }}
                    style={[styles.day, edge && styles.dayEdge, future && styles.disabled]}>
                    {inRange || edge ? <Animated.View key={edge ? 'edge' : 'range'} pointerEvents="none" entering={edge ? EDGE_POP : RANGE_FILL}
                      style={[StyleSheet.absoluteFill, edge ? styles.edgeFill : styles.rangeFill,
                        { backgroundColor: mapColor(edge ? colors.primary : RANGE_COLOR, 'backgroundColor') }]} /> : null}
                    <View pointerEvents="none">
                      <Text style={[styles.dayText, cell.iso === today && styles.dayToday, (inRange || edge) && styles.dayTextSelected]}>{cell.date.getDate()}</Text>
                    </View>
                  </FastPressable>;
                })}
              </View>)}
            </View>
            <Text style={styles.hint} accessibilityLiveRegion="polite" translate>
              {draft.start ? 'Выберите конец периода' : 'Выберите начало и конец или протяните по датам'}
            </Text>
          </View>
          {/* The border sits on a wrapper: the pill is placed inside the tabs' own box. */}
          <View style={narrow ? styles.presetsNarrow : styles.presetsWide}>
          <SlidingTabs label="Готовые периоды" vertical draggable pressed gap={4} style={narrow ? styles.presetGrid : undefined}
            pillStyle={styles.presetPill}
            itemStyle={() => [styles.preset, narrow && styles.presetHalf]}
            textStyle={(active) => [styles.presetText, active && styles.presetTextPressed]}
            items={shown.map(({ value, label }) => ({
              key: value,
              label: value === 'all' ? allCaption : value === 'currentMonth' ? monthName(0) : value === 'lastMonth' ? monthName(-1) : label,
            }))}
            value={!draft.start && shown.some(({ value }) => value === preset) ? preset as PresetOption['value'] : null}
            onChange={(value) => {
              setDraft(EMPTY_DRAFT);
              press.current = null;
              onPreset(value);
              if (closing.current) clearTimeout(closing.current);
              closing.current = setTimeout(close, PRESET_CLOSE_DELAY);
            }} />
          </View>
        </ScrollView>
      </Animated.View> : null}
      </View>
      <HandPointer />
      </HandTargetModal>
      </GestureHandlerRootView>
    </Modal>
  </>;
}

const RANGE_COLOR = 'rgba(0, 91, 255, 0.86)';

const styles = StyleSheet.create({
  trigger: { minHeight: 36, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 10,
    borderWidth: 1, borderColor: colors.border, borderRadius: 8, backgroundColor: colors.card },
  triggerOpen: { backgroundColor: colors.background },
  triggerText: { fontSize: 14, color: colors.textPrimary, flexShrink: 1 },
  caret: { width: 0, height: 0, borderLeftWidth: 4, borderRightWidth: 4, borderTopWidth: 4, borderLeftColor: 'transparent',
    borderRightColor: 'transparent', borderTopColor: colors.textPrimary, marginTop: 2 },
  tileRoom: { flex: 1, minWidth: 0 },
  tile: { minHeight: posLayout.bar, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 12, borderRadius: posLayout.radius },
  tileText: { fontSize: 15, fontWeight: '500' },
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
  // The edge sits above its neighbours with a soft shadow of the primary colour.
  dayEdge: { zIndex: 1 },
  rangeFill: { borderRadius: 0 },
  edgeFill: { borderRadius: 7, shadowColor: colors.primary, shadowOpacity: 0.35, shadowRadius: 4, shadowOffset: { width: 0, height: 2 }, elevation: 3 },
  dayText: { fontSize: 14, fontWeight: '500', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  dayToday: { fontWeight: '700' },
  dayTextSelected: { color: colors.white },
  hint: { paddingTop: 8, fontSize: 12, color: colors.textMuted },
  presetsWide: { width: 144, paddingLeft: 10, borderLeftWidth: 1, borderLeftColor: colors.border },
  presetsNarrow: { paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.border },
  presetGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  presetPill: { borderRadius: 6, backgroundColor: '#EDF4FF' },
  preset: { minHeight: 34, justifyContent: 'center', paddingHorizontal: 8, paddingVertical: 6, borderRadius: 6 },
  presetHalf: { width: '49%' },
  presetText: { fontSize: 14, color: colors.textPrimary },
  presetTextPressed: { color: colors.primary },
});
