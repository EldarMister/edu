import { View } from '@/components/themed';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { Text, TextInput } from '@/components/typography';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop, Text as SvgText } from 'react-native-svg';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { colors, radius, softShadow, spacing, useThemeColors } from '@/theme';
import { dishUnitPrice, money } from '@/utils/format';
import { useT } from '@/lib/i18n';
import type { Dish } from '@/types';

const BASE_DIAL_MAX = 1000;
const DEFAULT_AMOUNT = 500;
const STEP = 10;
const START_ANGLE = 135;
const END_ANGLE = 405;

function polar(cx: number, cy: number, radiusValue: number, angle: number) {
  const radians = (angle * Math.PI) / 180;
  return { x: cx + radiusValue * Math.cos(radians), y: cy + radiusValue * Math.sin(radians) };
}

function arcPath(cx: number, cy: number, radiusValue: number, from: number, to: number) {
  const start = polar(cx, cy, radiusValue, from);
  const end = polar(cx, cy, radiusValue, to);
  return `M ${start.x} ${start.y} A ${radiusValue} ${radiusValue} 0 ${to - from > 180 ? 1 : 0} 1 ${end.x} ${end.y}`;
}

function clampAmount(value: number) {
  return Math.max(0, Math.round(value / STEP) * STEP);
}

function dialMaxForAmount(value: number) {
  return Math.max(BASE_DIAL_MAX, Math.ceil(value / BASE_DIAL_MAX) * BASE_DIAL_MAX);
}

function amountLabel(value: number, measure: Dish['weightedMeasure']) {
  const volume = measure === 'volume';
  if (value < 1000) return { value: String(value), unit: volume ? 'мл' : 'г' };
  const scaled = value / 1000;
  return {
    value: Number.isInteger(scaled) ? String(scaled) : scaled.toFixed(2).replace(/0+$/, '').replace(/\.$/, ''),
    unit: volume ? 'л' : 'кг',
  };
}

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
  const { width, height } = useWindowDimensions();
  const palette = useThemeColors();
  const dialSize = Math.max(0, Math.min(width, 448) - 140);
  const [amount, setAmount] = useState(DEFAULT_AMOUNT);
  const [editing, setEditing] = useState(false);
  const [input, setInput] = useState(String(DEFAULT_AMOUNT));
  const dragRef = useRef<{ lastAngle: number; scale: number } | null>(null);
  const lastDishRef = useRef(dish);
  if (dish) lastDishRef.current = dish;
  const renderedDish = dish ?? lastDishRef.current;

  useEffect(() => {
    if (!dish) return;
    setAmount(DEFAULT_AMOUNT);
    setInput(String(DEFAULT_AMOUNT));
    setEditing(false);
    dragRef.current = null;
  }, [dish]);

  const dialMax = dialMaxForAmount(amount);
  const angle = START_ANGLE + (amount / dialMax) * (END_ANGLE - START_ANGLE);
  const knob = polar(180, 180, 116, angle);
  const measure = renderedDish?.weightedMeasure ?? 'weight';
  const display = amountLabel(amount, measure);
  const amountNumberWidth = [...display.value].reduce((sum, character) => sum + (character === '.' ? 12 : 27), 0);
  const amountUnitGap = 13;
  const amountUnitWidth = [...display.unit].length * 13;
  const amountTextStart = 180 - (amountNumberWidth + amountUnitGap + amountUnitWidth) / 2;
  const ticks = useMemo(
    () =>
      Array.from({ length: 51 }, (_, index) => {
        const tickAngle = START_ANGLE + (index / 50) * (END_ANGLE - START_ANGLE);
        const major = index % 5 === 0;
        return {
          major,
          inner: polar(180, 180, major ? 132 : 137, tickAngle),
          outer: polar(180, 180, 144, tickAngle),
        };
      }),
    [],
  );

  if (!renderedDish) return null;

  const price = dishUnitPrice(
    String((Number(renderedDish.price) * amount) / (renderedDish.weightedPriceBase ?? 100)),
    renderedDish.discountType,
    renderedDish.discountValue,
  );

  const pointerAngle = (x: number, y: number) => {
    const svgX = (x / dialSize) * 360;
    const svgY = (y / dialSize) * 360;
    return (((Math.atan2(svgY - 180, svgX - 180) * 180) / Math.PI) + 360) % 360;
  };

  const beginDial = (x: number, y: number) => {
    const raw = pointerAngle(x, y);
    dragRef.current = { lastAngle: raw, scale: dialMax };
    let selected = raw;
    if (selected < START_ANGLE) selected += 360;
    selected = Math.max(START_ANGLE, Math.min(END_ANGLE, selected));
    setAmount(clampAmount(((selected - START_ANGLE) / (END_ANGLE - START_ANGLE)) * dialMax));
  };

  const moveDial = (x: number, y: number) => {
    const drag = dragRef.current;
    if (!drag) return;
    const raw = pointerAngle(x, y);
    let delta = raw - drag.lastAngle;
    if (delta > 180) delta -= 360;
    if (delta < -180) delta += 360;
    drag.lastAngle = raw;
    setAmount((current) => {
      const next = clampAmount(current + (delta / (END_ANGLE - START_ANGLE)) * drag.scale);
      if (dragRef.current) dragRef.current.scale = dialMaxForAmount(next);
      return next;
    });
  };

  const commitInput = () => {
    const next = Number(input);
    setAmount(clampAmount(Number.isFinite(next) ? next : amount));
    setEditing(false);
  };

  return (
    <BottomSheet
      visible={!!dish}
      onClose={onClose}
      sheet
      maxHeight={width >= 768 ? undefined : '94%'}
      animationPreset="weight"
      modal={448}
      dialogFrom={768}
      panelStyle={width >= 768 ? undefined : { ...styles.panel, minHeight: height * 0.55 }}
      bodyStyle={styles.sheetBody}
      headerContent={<View style={styles.sheetHeader}>

        <View style={styles.header}>
          <View style={styles.headerCopy}>
            <Text style={styles.title} translate>Весовой</Text>
            <Text style={styles.subtitle} translate>{measure === 'volume' ? 'Выберите объём' : 'Выберите вес'}</Text>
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
        <View style={styles.dialRow} accessibilityLabel={t('Выбор веса')}>
          <View style={[styles.steps, styles.leftSteps]}>
            <Step label="−50" disabled={amount === 0} onPress={() => setAmount((value) => clampAmount(value - 50))} />
            <Step label="−100" disabled={amount === 0} onPress={() => setAmount((value) => clampAmount(value - 100))} />
          </View>

          <View
            style={{ width: dialSize, height: dialSize }}
            onStartShouldSetResponder={() => !editing}
            onMoveShouldSetResponder={() => !editing}
            onResponderGrant={(event) => beginDial(event.nativeEvent.locationX, event.nativeEvent.locationY)}
            onResponderMove={(event) => moveDial(event.nativeEvent.locationX, event.nativeEvent.locationY)}
            onResponderRelease={() => { dragRef.current = null; }}
            onResponderTerminate={() => { dragRef.current = null; }}
          >
            <View pointerEvents="none" style={styles.dialShadow} />
            <Svg width={dialSize} height={dialSize} viewBox="0 0 360 360">
              <Defs>
                <LinearGradient id="weightedProgress" x1="50" y1="270" x2="300" y2="65" gradientUnits="userSpaceOnUse">
                  <Stop offset="0" stopColor="#9cc4ff" />
                  <Stop offset="0.55" stopColor="#1672f9" />
                  <Stop offset="1" stopColor="#075ce5" />
                </LinearGradient>
              </Defs>
              {ticks.map((tick, index) => (
                <Line
                  key={index}
                  x1={tick.inner.x}
                  y1={tick.inner.y}
                  x2={tick.outer.x}
                  y2={tick.outer.y}
                  stroke={index / 50 <= amount / dialMax ? palette.link : palette.border}
                  strokeWidth={tick.major ? 2.4 : 1.7}
                  strokeLinecap="round"
                />
              ))}
              <Circle cx="180" cy="180" r="110" fill={palette.card} />
              <Path d={arcPath(180, 180, 116, START_ANGLE, END_ANGLE)} fill="none" stroke={palette.border} strokeWidth="7" strokeLinecap="round" />
              {amount > 0 ? <Path d={arcPath(180, 180, 116, START_ANGLE, angle)} fill="none" stroke="url(#weightedProgress)" strokeWidth="7" strokeLinecap="round" /> : null}
              <Circle cx={knob.x} cy={knob.y} r="11" fill={palette.card} stroke={palette.primary} strokeWidth="7" />
              {!editing ? (
                <>
                  <SvgText x={amountTextStart} y="197" fill={palette.textPrimary} fontFamily="Inter_700Bold" fontSize="50">{display.value}</SvgText>
                  <SvgText x={amountTextStart + amountNumberWidth + amountUnitGap} y="197" fill={palette.textPrimary} fontFamily="Inter_600SemiBold" fontSize="22">{display.unit}</SvgText>
                </>
              ) : null}
              <DialMark x={180} y={27} value={dialMax / 2} measure={measure} />
              <DialMark x={40} y={130} value={dialMax / 4} measure={measure} />
              <DialMark x={320} y={130} value={(dialMax * 3) / 4} measure={measure} />
              <SvgText x="71" y="322" textAnchor="middle" fill={palette.textMuted} fontFamily="Inter_400Regular" fontSize="15">0</SvgText>
              <DialMark x={289} y={322} value={dialMax} measure={measure} />
            </Svg>
            {editing ? (
              <TextInput
                autoFocus
                accessibilityLabel={measure === 'volume' ? t('Объём в миллилитрах') : t('Вес в граммах')}
                value={input}
                onChangeText={setInput}
                onBlur={commitInput}
                onSubmitEditing={commitInput}
                keyboardType="number-pad"
                selectTextOnFocus
                style={styles.amountInput}
              />
            ) : (
              <FastPressable
                style={styles.editHitbox}
                accessibilityRole="button"
                accessibilityLabel={`${t(measure === 'volume' ? 'Изменить объём' : 'Изменить вес')}: ${amount} ${measure === 'volume' ? t('миллилитров') : t('грамм')}`}
                onPress={() => {
                  setInput(String(amount));
                  setEditing(true);
                }}
              />
            )}
          </View>

          <View style={[styles.steps, styles.rightSteps]}>
            <Step label="+50" onPress={() => setAmount((value) => clampAmount(value + 50))} />
            <Step label="+100" onPress={() => setAmount((value) => clampAmount(value + 100))} />
            <Step label="+200" onPress={() => setAmount((value) => clampAmount(value + 200))} />
          </View>
        </View>

        <View style={styles.priceRow}>
          <Text style={styles.priceLabel} translate>Стоимость</Text>
          <Text style={styles.price}>{money(price)}</Text>
        </View>
        <FastPressable
          onPress={() => onAdd(amount)}
          disabled={amount <= 0}
          style={[styles.addButton, amount <= 0 && styles.addDisabled]}
        ><Text style={styles.addText} translate>Добавить</Text></FastPressable>
      </SheetScrollView>
    </BottomSheet>
  );
}

function DialMark({ x, y, value, measure }: { x: number; y: number; value: number; measure: Dish['weightedMeasure'] }) {
  const palette = useThemeColors();
  const label = amountLabel(value, measure);
  return <SvgText x={x} y={y} textAnchor="middle" fill={palette.textMuted} fontFamily="Inter_400Regular" fontSize="15">{`${label.value} ${label.unit}`}</SvgText>;
}

function Step({ label, onPress, disabled = false }: { label: string; onPress: () => void; disabled?: boolean }) {
  const scale = useSharedValue(1);
  const animationStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <Animated.View style={animationStyle}>
      <FastPressable disabled={disabled} onPress={onPress}
        onPressIn={() => { scale.value = withTiming(0.95, { duration: 120 }); }}
        onPressOut={() => { scale.value = withTiming(1, { duration: 120 }); }}
        style={[styles.step, disabled && styles.disabled]}>
        <Text style={styles.stepText}>{label}</Text>
      </FastPressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  panel: { width: '100%', maxWidth: 448, alignSelf: 'center', borderTopLeftRadius: 28, borderTopRightRadius: 28 },
  sheetHeader: { paddingHorizontal: spacing.lg, paddingTop: 10 },
  handle: { alignSelf: 'center', width: 40, height: 6, borderRadius: 3, backgroundColor: colors.slate300, marginBottom: spacing.lg },
  sheetBody: { paddingHorizontal: 0, paddingTop: 0, paddingBottom: 0 },
  scroll: { flexShrink: 1, minHeight: 0 },
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg },
  header: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.lg },
  headerCopy: { flex: 1, minWidth: 0 },
  title: { fontSize: 24, lineHeight: 30, fontWeight: '700', color: colors.textPrimary },
  subtitle: { marginTop: spacing.sm, fontSize: 16, lineHeight: 22, color: colors.textMuted },
  closeButton: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.slate100 },
  dialRow: { marginTop: spacing.xs, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 },
  steps: { width: 50, gap: spacing.sm, zIndex: 2 },
  leftSteps: { paddingTop: 48 },
  rightSteps: { paddingTop: 24 },
  step: { height: 54, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.white, ...softShadow },
  stepText: { fontSize: 17, fontWeight: '600', color: colors.primary },
  disabled: { opacity: 0.35 },
  dialShadow: { position: 'absolute', left: '19.5%', top: '19.5%', width: '61%', height: '61%', borderRadius: 999, backgroundColor: colors.white, shadowColor: colors.textPrimary, shadowOffset: { width: 0, height: 10 }, shadowOpacity: 0.1, shadowRadius: 10, elevation: 4 },
  editHitbox: { position: 'absolute', left: '29%', top: '34%', width: '42%', height: '34%', borderRadius: radius.pill },
  amountInput: { position: 'absolute', left: '31%', top: '42%', width: '38%', height: 48, borderWidth: 1, borderColor: colors.primary, borderRadius: radius.sm, backgroundColor: 'rgba(255,255,255,0.96)', textAlign: 'center', fontSize: 28, fontWeight: '700', color: colors.textPrimary },
  priceRow: { minHeight: 62, marginTop: spacing.md, paddingHorizontal: spacing.lg, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.white },
  priceLabel: { fontSize: 13, color: colors.textMuted },
  price: { fontSize: 20, lineHeight: 24, fontWeight: '600', color: colors.textPrimary },
  addButton: { height: 56, marginTop: spacing.lg, borderRadius: radius.md, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  addText: { fontSize: 18, fontWeight: '600', color: colors.white },
  addDisabled: { opacity: 0.5 },
});
