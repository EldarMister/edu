import React from 'react';
import { StyleSheet, useWindowDimensions, type TextStyle } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FastPressable } from '@/components/FastPressable';
import { ActivityIndicator, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { useT } from '@/lib/i18n';
import { colors } from '@/theme';
import { usePos } from '@/theme/pos';
import { money } from '@/utils/format';

const rows = [['7', '8', '9'], ['4', '5', '6'], ['1', '2', '3'], ['.', '0', '⌫']];

/**
 * The sizes of the till's money screens (the payment, the start and the end of a cash shift): spacing and row heights
 * follow the window (vh of the PWA), so everything fits the screen and nothing scrolls.
 */
export function useMoneyScreen() {
  const { width, height } = useWindowDimensions();
  const { bottom } = useSafeAreaInsets();
  /** The panels reach the edge of the screen, their keys stay above the system bar. */
  const aboveBar = (padding: number) => ({ paddingBottom: Math.max(padding, bottom ? bottom + 8 : 0) });
  const vh = (least: number, share: number, most: number) => Math.min(most, Math.max(least, height * share / 100));
  const large = width >= 1024, huge = width >= 1280, roomy = width >= 900;
  const size = (base: number, onLarge: number, onHuge: number) => ({ fontSize: huge ? onHuge : large ? onLarge : base });
  const keypadSpace = huge ? 32 : roomy ? 24 : 16;
  return {
    vh, size, large, huge, roomy,
    keypadPadding: { padding: keypadSpace, ...aboveBar(keypadSpace) },
    keyGap: { gap: huge ? 16 : 12 },
    rowHeight: vh(56, 8.5, 80),
    checkoutSpace: { gap: vh(12, 2.2, 24), paddingVertical: vh(16, 3, 40), paddingHorizontal: huge ? 48 : roomy ? 32 : 20, ...aboveBar(vh(16, 3, 40)) },
    actionText: { fontSize: huge ? 20 : 18 },
  };
}

/** PWA PaymentKeypad: quick cash sums, digits, then «Точная сумма» and C, all in equal rows that fill the column. */
export function PaymentKeypad({ disabled, onKey, onExact, exactLabel = 'Точная сумма', presets }: {
  disabled: boolean;
  /** A digit, «.», «⌫» or «C». */
  onKey: (key: string) => void;
  onExact: () => void;
  /** «Точная сумма» unless the screen gives the wide key another meaning. */
  exactLabel?: string;
  /** The quick sums; their row stays when they run out, so the keys never jump. */
  presets?: { amounts: readonly number[]; disabled: boolean; onPress: (amount: number) => void };
}) {
  const t = useT();
  const { size, keypadPadding, keyGap } = useMoneyScreen();
  return (
    <View style={[styles.panel, keypadPadding]}>
      <View style={[styles.keypad, keyGap]} accessibilityLabel={t('Клавиатура ввода суммы')}>
        {presets && <View style={[styles.row, keyGap]} accessibilityLabel={t('Быстрые суммы наличными')}>
          {[0, 1].map((index) => presets.amounts[index] === undefined ? <View key={index} style={styles.noPreset} />
            : <PaymentKey key={index} label={money(presets.amounts[index])} textStyle={{ ...size(24, 30, 36), fontWeight: '600' }}
              disabled={presets.disabled} onPress={() => presets.onPress(presets.amounts[index])} />)}
        </View>}
        {rows.map((row) => <View key={row[0]} style={[styles.row, keyGap]}>
          {row.map((key) => <PaymentKey key={key} label={key} textStyle={{ ...size(30, 36, 48), fontWeight: '500' }}
            accessibilityLabel={key === '⌫' ? t('Стереть цифру') : undefined} disabled={disabled} onPress={() => onKey(key)} />)}
        </View>)}
        <View style={[styles.row, keyGap]}>
          <PaymentKey label={exactLabel} disabled={disabled} wide onPress={onExact} textStyle={{ ...size(20, 24, 24), fontWeight: '600' }} />
          <PaymentKey label="C" accessibilityLabel={t('Очистить сумму')} textStyle={{ ...size(30, 36, 36), fontWeight: '500' }}
            disabled={disabled} onPress={() => onKey('C')} />
        </View>
      </View>
    </View>
  );
}

/** A large button of the money screens. */
export function PaymentKey({ label, height, wide, accept, loading, disabled, accessibilityLabel, onPress, textStyle }: {
  label: string;
  /** Without one the key fills its row. */
  height?: number;
  /** Two columns and the gap between them. */
  wide?: boolean;
  /** The one green button of the screen. */
  accept?: boolean;
  loading?: boolean; textStyle?: TextStyle;
  disabled: boolean; accessibilityLabel?: string; onPress: () => void;
}) {
  const till = usePos();
  const huge = useWindowDimensions().width >= 1280;
  const reduceMotion = useReducedMotion();
  const scale = useSharedValue(1);
  const motion = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const green = disabled ? till.greenOff : till.green;
  const text = <Text style={[styles.keyText, textStyle, accept && { color: disabled ? till.greenOffInk : till.onColor }]} translate>{label}</Text>;
  return (
    <Animated.View style={[height ? styles.grow : wide ? { flexGrow: 2, flexBasis: huge ? 16 : 12 } : { flexGrow: 1, flexBasis: 0 }, motion]}>
      <FastPressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityState={{ disabled, busy: !!loading }}
        disabled={disabled}
        style={({ pressed }) => [styles.key, height ? { height } : styles.keyFill, accept ? { backgroundColor: green, borderColor: green } : disabled && styles.disabled,
          pressed && !accept && styles.pressed]}
        onPress={() => {
          // PWA animatePaymentButton: scale 1 → 0.96 → 1 over 160 ms.
          if (!reduceMotion) scale.value = withSequence(withTiming(0.96, { duration: 48 }), withTiming(1, { duration: 112 }));
          onPress();
        }}>
        {loading ? <ActivityIndicator color={colors.white} /> : height ? text : <View style={styles.keyLabel}>{text}</View>}
      </FastPressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // In shares of the width: with flex the padding of a panel would be added on top of its part.
  panel: { width: '45%', alignItems: 'center', borderRightWidth: 1, borderColor: colors.border, backgroundColor: colors.background },
  keypad: { flex: 1, width: '100%', maxWidth: 896 },
  noPreset: { flex: 1, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.border, borderRadius: 12 },
  row: { flex: 1, minHeight: 52, flexDirection: 'row' },
  grow: { flexGrow: 1 },
  key: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', paddingHorizontal: 16, borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.card },
  keyFill: { flex: 1, paddingHorizontal: 4 },
  // Out of the flow, so the size of the figures does not make one row of keys taller than another.
  keyLabel: { position: 'absolute', top: 0, right: 4, bottom: 0, left: 4, alignItems: 'center', justifyContent: 'center' },
  keyText: { textAlign: 'center', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  // enabled:active:bg-background.
  pressed: { backgroundColor: colors.background },
  disabled: { opacity: 0.5 },
});
