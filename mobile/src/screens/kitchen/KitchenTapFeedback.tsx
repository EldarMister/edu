import { View } from '@/components/themed';
import React from 'react';
import { StyleSheet, useWindowDimensions, type GestureResponderEvent } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { create } from 'zustand';
import { Text } from '@/components/typography';
import { Card, Toggle } from '@/components/ui';
import { colors, fontSize, spacing } from '@/theme';

const storageKey = 'edu-pos:kitchen:show-taps';

/** «Показывать нажатия» — та же настройка, что в PWA KitchenTapFeedback (по умолчанию включено). */
const useTapPreference = create<{ enabled: boolean; hydrated: boolean; set: (enabled: boolean) => void }>((set) => ({
  enabled: true,
  hydrated: false,
  set: (enabled) => {
    set({ enabled });
    void AsyncStorage.setItem(storageKey, String(enabled)).catch(() => undefined);
  },
}));

function useHydratedPreference() {
  const state = useTapPreference();
  React.useEffect(() => {
    if (state.hydrated) return;
    void AsyncStorage.getItem(storageKey).catch(() => null).then((value) => {
      useTapPreference.setState({ enabled: value !== 'false', hydrated: true });
    });
  }, [state.hydrated]);
  return state;
}

export function KitchenTapFeedbackSetting() {
  const { enabled, set } = useHydratedPreference();
  const { width } = useWindowDimensions();
  return (
    <Card style={StyleSheet.flatten([styles.settingCard, { paddingHorizontal: width >= 640 ? 24 : 16 }])}>
      <View style={styles.settingRow}>
        <Text style={styles.settingLabel} translate>Показывать нажатия</Text>
        <Toggle accessibilityLabel="Показывать нажатия" checked={enabled} onChange={set} />
      </View>
    </Card>
  );
}

type TapPoint = { x: number; y: number; id: number };

/**
 * Кольцо в точке касания (480 мс), как PWA `.kitchen-tap-feedback`. Оборачивает экран
 * кухни и слушает касания, не перехватывая их у кнопок.
 */
export function KitchenTapFeedbackScope({ children, style }: { children: React.ReactNode; style?: object }) {
  const { enabled } = useHydratedPreference();
  const host = React.useRef<View>(null);
  const origin = React.useRef({ x: 0, y: 0 });
  const [point, setPoint] = React.useState<TapPoint | null>(null);

  React.useEffect(() => {
    if (!point) return;
    const timeout = setTimeout(() => setPoint(null), 480);
    return () => clearTimeout(timeout);
  }, [point]);

  const onTouchStart = (event: GestureResponderEvent) => {
    if (!enabled || event.nativeEvent.touches.length > 1) return;
    const { pageX, pageY, timestamp } = event.nativeEvent;
    setPoint({ x: pageX - origin.current.x, y: pageY - origin.current.y, id: timestamp });
  };

  return (
    <View
      ref={host}
      style={[styles.scope, style]}
      onLayout={() => host.current?.measureInWindow((x, y) => { origin.current = { x, y }; })}
      onTouchStart={onTouchStart}
    >
      {children}
      {enabled && point ? <TapRing key={point.id} x={point.x} y={point.y} /> : null}
    </View>
  );
}

function TapRing({ x, y }: { x: number; y: number }) {
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(0);
  React.useEffect(() => {
    if (!reduceMotion) progress.value = withTiming(1, { duration: 480, easing: Easing.out(Easing.ease) });
  }, [progress, reduceMotion]);
  const animated = useAnimatedStyle(() => ({
    opacity: reduceMotion ? 1 : 1 - progress.value,
    transform: [{ scale: reduceMotion ? 1 : 0.55 + progress.value * 0.85 }],
  }));
  return (
    <Animated.View pointerEvents="none" style={[styles.ringHalo, { left: x - 21, top: y - 21 }, animated]}>
      <View style={styles.ring} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  scope: { flex: 1 },
  settingCard: { paddingVertical: spacing.md },
  settingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.lg, paddingVertical: spacing.sm },
  settingLabel: { flex: 1, fontSize: fontSize.base, fontWeight: '500', color: colors.textPrimary },
  ringHalo: { position: 'absolute', zIndex: 10001, width: 42, height: 42, borderRadius: 21, borderWidth: 2, borderColor: 'rgba(255,255,255,0.8)', alignItems: 'center', justifyContent: 'center' },
  ring: { width: 38, height: 38, borderRadius: 19, borderWidth: 2, borderColor: colors.primary, backgroundColor: 'rgba(0,91,255,0.2)' },
});
