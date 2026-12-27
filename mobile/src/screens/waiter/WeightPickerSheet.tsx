import { ScrollView, View } from '@/components/themed';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Keyboard, StyleSheet, useWindowDimensions, type AccessibilityActionEvent, type NativeScrollEvent, type NativeSyntheticEvent,
} from 'react-native';
import { Text, TextInput } from '@/components/typography';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { colors, radius, softShadow, spacing } from '@/theme';
import { usePosPalette } from '@/theme/pos';
import { dishUnitPrice, money } from '@/utils/format';
import { useT } from '@/lib/i18n';
import { prepareWheelTick, wheelTick } from '@/lib/sound';
import type { Dish } from '@/types';
import {
  clampWeight, DEFAULT_WEIGHT, LARGE, MAX_LARGE, MAX_WEIGHT, typedAmount, WEIGHT_STEP, WEIGHT_STEPS, weightWithLarge, weightWithSmall,
  WHEEL_ROW, wheelRow, wheelRowOpacity,
} from './weightWheel';

/** Порт PWA features/waiter/WeightPickerSheet: two wheels, like the alarm clock of a phone, and one row of steps. */
export function WeightPickerSheet({
  dish,
  onClose,
  onAdd,
}: {
  dish: Dish | null;
  onClose: () => void;
  onAdd: (amount: number) => void;
}) {
  const t = useT();
  const till = usePosPalette();
  const { width, height } = useWindowDimensions();
  const [weight, setWeight] = useState(DEFAULT_WEIGHT);
  const lastDishRef = useRef(dish);
  if (dish) lastDishRef.current = dish;
  const renderedDish = dish ?? lastDishRef.current;

  // The weight a typed number is counted from: the one the wheels showed when the typing began.
  const typingFrom = useRef<number | null>(null);
  // Every opening starts from the default, before the wheels are drawn: they must not roll back from the last weight.
  const opened = useRef<Dish | null>(null);
  if (!dish) opened.current = null;
  else if (opened.current !== dish) {
    opened.current = dish;
    typingFrom.current = null;
    if (weight !== DEFAULT_WEIGHT) setWeight(DEFAULT_WEIGHT);
  }

  useEffect(() => {
    if (dish) prepareWheelTick();
  }, [dish]);

  const typeInto = (apply: (weight: number, typed: number) => number) => (text: string | null) => {
    if (text === null) {
      typingFrom.current = null;
      return;
    }
    const from = typingFrom.current ??= weight;
    const typed = typedAmount(text);
    setWeight(typed === null ? from : apply(from, typed));
  };

  if (!renderedDish) return null;

  const volume = renderedDish.weightedMeasure === 'volume';
  const large = Math.floor(weight / LARGE);
  const small = weight % LARGE;
  const price = dishUnitPrice(
    String((Number(renderedDish.price) * weight) / (renderedDish.weightedPriceBase ?? 100)),
    renderedDish.discountType,
    renderedDish.discountValue,
  );

  return (
    <BottomSheet
      visible={!!dish}
      onClose={onClose}
      sheet
      maxHeight={width >= 768 ? undefined : '94%'}
      animationPreset="weight"
      modal={448}
      dialogFrom={768}
      // The wheels are dragged up and down: the sheet itself is pulled down only by its handle and heading.
      bodyDraggable={false}
      panelStyle={width >= 768 ? undefined : { ...styles.panel, minHeight: height * 0.55 }}
      bodyStyle={styles.sheetBody}
      headerContent={<View style={styles.sheetHeader}>

        <View style={styles.header}>
          <View style={styles.headerCopy}>
            <Text style={styles.title} translate>Весовой</Text>
            <Text style={styles.subtitle} translate>{volume ? 'Выберите объём' : 'Выберите вес'}</Text>
          </View>
          <FastPressable onPress={onClose} hitSlop={8} style={styles.closeButton} accessibilityRole="button" accessibilityLabel={t('Закрыть')}>
            <PwaIcon name="close" size={23} color="#334155" strokeWidth={2} />
          </FastPressable>
        </View>
        </View>}
    >
      <SheetScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* PWA WeightPickerSheet: dialog «Выбор веса». */}
        <View style={styles.wheels} accessibilityLabel={t(volume ? 'Выбор объёма' : 'Выбор веса')}>
          <Wheel
            label={t(volume ? 'Литры' : 'Килограммы')}
            unit={t(volume ? 'л' : 'кг')}
            count={MAX_LARGE + 1}
            step={1}
            value={large}
            onChange={(next) => setWeight(clampWeight(next * LARGE + small))}
            onTyping={typeInto(weightWithLarge)}
          />
          <Wheel
            label={t(volume ? 'Миллилитры' : 'Граммы')}
            unit={t(volume ? 'мл' : 'г')}
            count={LARGE / WEIGHT_STEP}
            step={WEIGHT_STEP}
            value={small}
            onChange={(next) => setWeight(clampWeight(large * LARGE + next))}
            onTyping={typeInto(weightWithSmall)}
          />
        </View>

        <View style={styles.steps}>
          {WEIGHT_STEPS.map((delta) => (
            <Step
              key={delta}
              label={delta < 0 ? `−${-delta}` : `+${delta}`}
              disabled={delta < 0 ? weight === 0 : weight >= MAX_WEIGHT}
              onPress={() => {
                // A number being typed is already in the weight; the step goes on from it.
                Keyboard.dismiss();
                setWeight((current) => clampWeight(current + delta));
              }}
            />
          ))}
        </View>

        <View style={[styles.priceRow, till && [styles.tillBlock, { backgroundColor: till.bg }]]}>
          <Text style={styles.priceLabel} translate>Стоимость</Text>
          <Text style={styles.price}>{money(price)}</Text>
        </View>
        <FastPressable
          onPress={() => onAdd(weight)}
          disabled={weight <= 0}
          style={[styles.addButton, till && [styles.tillBlock, { backgroundColor: till.accent }], weight <= 0 && styles.addDisabled]}
        ><Text style={[styles.addText, till && styles.stepTileText]} translate>Добавить</Text></FastPressable>
      </SheetScrollView>
    </BottomSheet>
  );
}

/**
 * One column of the picker, like the wheels of a phone alarm clock: five rows are visible and the middle one is
 * the value. A finger scrolls it and it snaps to a row; a touch on another row rolls the wheel to it, and a touch
 * on the chosen row lets the number be typed. Every row that passes the middle clicks.
 */
function Wheel({ label, unit, count, step, value, onChange, onTyping }: {
  label: string;
  unit: string;
  count: number;
  step: number;
  value: number;
  onChange: (value: number) => void;
  /** The text of the field while a number is typed, on every change; null once the typing is over. */
  onTyping: (text: string | null) => void;
}) {
  const reduceMotion = useReducedMotion();
  const scroll = useRef<ScrollView>(null);
  const row = Math.round(value / step);
  // The row this wheel last reported or was sent to: a value that only echoes its own scrolling is not scrolled to again.
  const shown = useRef(row);
  // The row a scroll started from here is heading to; the rows it passes on the way are not reported.
  const heading = useRef<number | null>(null);
  // The row in the middle at the last click of the wheel.
  const ticked = useRef(row);
  const offset = useRef(row * WHEEL_ROW);
  // Where the wheel starts. A new offset at every row would pull the list out from under the finger on iOS.
  const start = useRef({ x: 0, y: row * WHEEL_ROW }).current;
  const settleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // A finger is on the wheel; and the wheel is still moving by that finger or its fling.
  const held = useRef(false);
  const byFinger = useRef(false);
  const latestRow = useRef(row);
  latestRow.current = row;
  // The row standing in the middle right now: the rows fade by their distance from it.
  const [middle, setMiddle] = useState(row);
  const [typing, setTyping] = useState<string | null>(null);
  const typingOpen = useRef(false);
  typingOpen.current = typing !== null;
  const change = useRef(onChange);
  change.current = onChange;

  const clampRow = (next: number) => Math.max(0, Math.min(count - 1, next));

  function report() {
    const next = wheelRow(offset.current, count);
    if (next === shown.current) return;
    shown.current = next;
    change.current(next * step);
  }

  // When the wheel stops, it stands on a row whatever happened on the way: a scroll cut short still counts.
  function settleAfter(ms: number) {
    clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(() => {
      heading.current = null;
      report();
      if (held.current) return;
      // The finger's scroll is over. If it ran past an outside change of the value, what the wheel stands on wins.
      if (byFinger.current && latestRow.current !== shown.current) change.current(shown.current * step);
      byFinger.current = false;
      // Android keeps the snap interval in whole pixels (44 points are 115.5 px on many phones, cut to 115),
      // so a wheel let go by the finger rests a little off its row. Bring it onto the row.
      const rest = shown.current * WHEEL_ROW;
      if (Math.abs(offset.current - rest) >= 0.5) scroll.current?.scrollTo({ y: rest, animated: !reduceMotion });
    }, ms);
  }

  function scrollToRow(next: number) {
    byFinger.current = false;
    shown.current = next;
    if (Math.abs(offset.current - next * WHEEL_ROW) < 1) {
      heading.current = null;
      return;
    }
    heading.current = next;
    scroll.current?.scrollTo({ y: next * WHEEL_ROW, animated: !reduceMotion });
    // A scroll that never reports its way (the list is not laid out yet) must not leave the wheel deaf.
    settleAfter(600);
  }

  function go(next: number) {
    const target = clampRow(next);
    const changed = target !== shown.current;
    scrollToRow(target);
    if (changed) change.current(target * step);
  }
  const move = useRef(go);
  move.current = go;

  function onScroll(event: NativeSyntheticEvent<NativeScrollEvent>) {
    const top = event.nativeEvent.contentOffset.y;
    offset.current = top;
    const now = wheelRow(top, count);
    if (now !== ticked.current) {
      ticked.current = now;
      setMiddle(now);
      // While a number is typed the wheel only follows the field: it rolls silently.
      if (!typingOpen.current) wheelTick();
    }
    settleAfter(120);
    if (heading.current === null) report();
    else if (Math.abs(top - heading.current * WHEEL_ROW) < 1) heading.current = null;
  }

  useEffect(() => () => clearTimeout(settleTimer.current), []);

  // A value set from outside (the step buttons, the other wheel's carry, a typed number) rolls the wheel to it.
  useEffect(() => {
    // While the finger or its fling moves the wheel, a value that differs is the echo of a row it has already
    // left (the render came late): scrolling back to it would jerk the wheel. The wheel settles the value itself.
    if (byFinger.current) return;
    if (row !== shown.current) scrollToRow(row);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [row]);

  const press = useCallback((index: number) => {
    // A number being typed in either wheel is over: it is in the weight already.
    Keyboard.dismiss();
    if (index !== shown.current) move.current(index);
    // Only a wheel at rest is typed into: a second quick touch on a row still rolling in is not a request to type.
    else if (heading.current === null && Math.abs(offset.current - index * WHEEL_ROW) < 1) setTyping(String(index * step));
  }, [step]);

  const endTyping = () => {
    if (typing === null) return;
    setTyping(null);
    onTyping(null);
  };

  const onAccessibilityAction = (event: AccessibilityActionEvent) => {
    if (event.nativeEvent.actionName === 'increment') go(shown.current + 1);
    else if (event.nativeEvent.actionName === 'decrement') go(shown.current - 1);
  };

  return (
    <View style={styles.wheel}>
      <Text style={styles.wheelUnit} accessibilityElementsHidden importantForAccessibility="no">{unit}</Text>
      <View
        style={styles.wheelFrame}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ text: `${value} ${unit}` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={onAccessibilityAction}
      >
        <ScrollView
          ref={scroll}
          style={styles.wheelScroll}
          contentContainerStyle={styles.wheelContent}
          contentOffset={start}
          snapToInterval={WHEEL_ROW}
          decelerationRate="fast"
          showsVerticalScrollIndicator={false}
          bounces={false}
          overScrollMode="never"
          nestedScrollEnabled
          scrollEventThrottle={16}
          keyboardShouldPersistTaps="handled"
          onScroll={onScroll}
          // A finger takes the wheel over from a scroll that was still running.
          onScrollBeginDrag={() => {
            held.current = true;
            byFinger.current = true;
            heading.current = null;
            Keyboard.dismiss();
          }}
          onScrollEndDrag={() => {
            held.current = false;
            settleAfter(120);
          }}
          onMomentumScrollEnd={() => settleAfter(0)}
          // Android may ignore the first offset of a list that is not laid out yet.
          onLayout={() => {
            if (heading.current === null && Math.abs(offset.current - shown.current * WHEEL_ROW) < 1) {
              scroll.current?.scrollTo({ y: shown.current * WHEEL_ROW, animated: false });
            }
          }}
        >
          {Array.from({ length: count }, (_, index) => (
            <WheelRow key={index} index={index} text={String(index * step)} selected={index === row}
              opacity={wheelRowOpacity(Math.min(3, Math.abs(index - middle)))} onPress={press} />
          ))}
        </ScrollView>
        {typing !== null ? (
          <TextInput
            autoFocus
            accessibilityLabel={label}
            value={typing}
            onChangeText={(text) => {
              const digits = text.replace(/[^\d.,]/g, '');
              setTyping(digits);
              onTyping(digits);
            }}
            onBlur={endTyping}
            onSubmitEditing={endTyping}
            keyboardType="number-pad"
            returnKeyType="done"
            selectTextOnFocus
            maxLength={5}
            style={styles.wheelInput}
          />
        ) : null}
      </View>
    </View>
  );
}

const WheelRow = React.memo(function WheelRow({ index, text, selected, opacity, onPress }: {
  index: number;
  text: string;
  selected: boolean;
  opacity: number;
  onPress: (index: number) => void;
}) {
  return (
    <FastPressable onPress={() => onPress(index)} style={[styles.wheelRow, { opacity }]} accessible={false}>
      <Text style={[styles.wheelText, selected && styles.wheelTextSelected]}>{text}</Text>
    </FastPressable>
  );
});

function Step({ label, onPress, disabled = false }: { label: string; onPress: () => void; disabled?: boolean }) {
  const till = usePosPalette();
  const scale = useSharedValue(1);
  const animationStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <Animated.View style={[styles.stepBox, animationStyle]}>
      <FastPressable disabled={disabled} onPress={onPress}
        onPressIn={() => { scale.value = withTiming(0.95, { duration: 120 }); }}
        onPressOut={() => { scale.value = withTiming(1, { duration: 120 }); }}
        style={[styles.step, till && [styles.stepTile, { backgroundColor: till.tile }], disabled && styles.disabled]}>
        <Text style={[styles.stepText, till && [styles.stepTileText, { color: till.ink }]]}>{label}</Text>
      </FastPressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  panel: { width: '100%', maxWidth: 448, alignSelf: 'center', borderTopLeftRadius: 28, borderTopRightRadius: 28 },
  sheetHeader: { paddingHorizontal: spacing.lg, paddingTop: 10 },
  sheetBody: { paddingHorizontal: 0, paddingTop: 0, paddingBottom: 0 },
  scroll: { flexShrink: 1, minHeight: 0 },
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg },
  header: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.lg },
  headerCopy: { flex: 1, minWidth: 0 },
  title: { fontSize: 24, lineHeight: 30, fontWeight: '700', color: colors.textPrimary },
  subtitle: { marginTop: spacing.sm, fontSize: 16, lineHeight: 22, color: colors.textMuted },
  closeButton: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.slate100 },

  // PWA: mt-3 flex justify-center gap-2; a wheel is flex-1 up to 150 px.
  wheels: { marginTop: spacing.md, flexDirection: 'row', justifyContent: 'center', gap: spacing.sm },
  wheel: { flex: 1, minWidth: 0, maxWidth: 150, alignItems: 'center' },
  wheelUnit: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.textSecondary },
  wheelFrame: { marginTop: 4, width: '100%', height: WHEEL_ROW * 5, borderRadius: radius.md, overflow: 'hidden' },
  wheelScroll: { flex: 1 },
  wheelContent: { paddingVertical: WHEEL_ROW * 2 },
  wheelRow: { height: WHEEL_ROW, alignItems: 'center', justifyContent: 'center' },
  wheelText: { fontSize: 24, lineHeight: 30, fontVariant: ['tabular-nums'], color: colors.textMuted },
  wheelTextSelected: { fontWeight: '600', color: colors.textPrimary, transform: [{ scale: 1.3 }] },
  wheelInput: {
    position: 'absolute', left: 4, right: 4, top: WHEEL_ROW * 2, height: WHEEL_ROW, paddingVertical: 0, paddingHorizontal: 4,
    borderWidth: 1, borderColor: colors.primary, borderRadius: radius.sm, backgroundColor: colors.white,
    textAlign: 'center', fontSize: 26, fontWeight: '700', color: colors.textPrimary,
  },

  // PWA: mt-3 grid grid-cols-5 gap-2, each button 52 px high.
  steps: { marginTop: spacing.md, flexDirection: 'row', gap: spacing.sm },
  stepBox: { flex: 1, minWidth: 0 },
  step: { height: 52, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.white, ...softShadow },
  stepText: { fontSize: 17, fontWeight: '600', color: colors.primary },
  stepTile: { height: 56, borderWidth: 0, borderRadius: 6, shadowOpacity: 0, elevation: 0 },
  stepTileText: { fontSize: 16, fontWeight: '500' },
  disabled: { opacity: 0.35 },
  priceRow: { minHeight: 62, marginTop: spacing.md, paddingHorizontal: spacing.lg, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.white },
  priceLabel: { fontSize: 13, color: colors.textMuted },
  price: { fontSize: 20, lineHeight: 24, fontWeight: '600', color: colors.textPrimary },
  addButton: { height: 56, marginTop: spacing.lg, borderRadius: radius.md, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  addText: { fontSize: 18, fontWeight: '600', color: colors.white },
  addDisabled: { opacity: 0.5 },
  tillBlock: { borderWidth: 0, borderRadius: 6 },
});
