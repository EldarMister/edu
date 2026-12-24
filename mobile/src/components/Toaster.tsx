import { View } from '@/components/themed';
import React from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { Text } from '@/components/typography';
import Animated, {
  Easing,
  LinearTransition,
  withTiming,
  type EntryAnimationsValues,
  type ExitAnimationsValues,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FastPressable } from '@/components/FastPressable';
import Svg, { Circle, Path } from 'react-native-svg';
import { type AppNotification, type NotificationType, useNotifications } from '@/store/notifications';

/** Тона и символы PWA Toaster: инфо, успех, ошибка и удаление/отмена (корзина). */
const tones: Record<NotificationType, { rgb: string; path: string; width: number }> = {
  info: { rgb: '48, 50, 55', path: 'M12 11v6 M12 7h.01', width: 2.6 },
  success: { rgb: '24, 104, 68', path: 'm7 12 3.5 3.5L17 9', width: 2.6 },
  error: { rgb: '153, 39, 52', path: 'M12 7v6 M12 17h.01', width: 2.6 },
  danger: { rgb: '153, 39, 52', path: 'M7.2 8.6h9.6 M10.2 8.6V7h3.6v1.6 M8.6 8.6l.6 8.4h5.6l.6-8.4 M11 11.2v3.6 M13 11.2v3.6', width: 1.7 },
};

// PWA .toast-shell: въезжает справа с лёгким перелётом (460 мс) и уезжает туда же,
// а стек под ним плавно закрывает промежуток.
function toastEnter(values: EntryAnimationsValues) {
  'worklet';
  return {
    initialValues: { opacity: 0, transform: [{ translateX: values.targetWidth + 24 }, { scale: 0.96 }] },
    animations: {
      opacity: withTiming(1, { duration: 207, easing: Easing.bezier(0.2, 0.9, 0.3, 1.18) }),
      transform: [
        { translateX: withTiming(0, { duration: 460, easing: Easing.bezier(0.2, 0.9, 0.3, 1.18) }) },
        { scale: withTiming(1, { duration: 460, easing: Easing.bezier(0.2, 0.9, 0.3, 1.18) }) },
      ],
    },
  };
}

function toastExit(values: ExitAnimationsValues) {
  'worklet';
  return {
    initialValues: { opacity: 1, transform: [{ translateX: 0 }, { scale: 1 }] },
    animations: {
      opacity: withTiming(0, { duration: 220, easing: Easing.ease }),
      transform: [
        { translateX: withTiming(values.currentWidth + 24, { duration: 300, easing: Easing.bezier(0.5, 0, 0.75, 0) }) },
        { scale: withTiming(0.96, { duration: 300, easing: Easing.bezier(0.5, 0, 0.75, 0) }) },
      ],
    },
  };
}

const stackMove = LinearTransition.duration(300).delay(60).easing(Easing.bezierFn(0.4, 0, 0.2, 1));

export function Toaster() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const sm = width >= 640;
  const maxWidth = sm ? 384 : width - 16;
  const toasts = useNotifications((s) => s.toasts);
  return (
    <View collapsable={false} pointerEvents="box-none"
      style={[styles.host, { top: Math.max(sm ? 12 : 8, insets.top), right: sm ? 12 : 8, maxWidth }]}>
      {toasts.map((t) => (
        <Toast key={t.id} toast={t} maxWidth={maxWidth} compact={!sm} />
      ))}
    </View>
  );
}

function Toast({ toast, maxWidth, compact }: { toast: AppNotification; maxWidth: number; compact: boolean }) {
  const dismiss = useNotifications((s) => s.dismiss);
  const type = toast.type ?? 'info';
  const tone = tones[type];

  React.useEffect(() => {
    const ms = toast.durationMs ?? (type === 'error' || type === 'danger' ? 4000 : 2800);
    const timer = setTimeout(() => dismiss(toast.id), ms);
    return () => clearTimeout(timer);
  }, [dismiss, toast.durationMs, toast.id, type]);

  const icon = compact ? 20 : 28;
  const closeIcon = compact ? 16 : 18;
  return (
    <Animated.View entering={toastEnter} exiting={toastExit} layout={stackMove}
      style={[styles.shell, { marginBottom: compact ? 6 : 8 }]}>
      <View style={[styles.card, compact ? styles.cardCompact : styles.cardWide, { maxWidth, backgroundColor: `rgba(${tone.rgb}, 0.9)` }]}>
        <Svg width={icon} height={icon} viewBox="0 0 24 24">
          <Circle cx={12} cy={12} r={11} fill="#fff" />
          <Path d={tone.path} fill="none" stroke={`rgb(${tone.rgb})`} strokeWidth={tone.width} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
        <Text translate style={[styles.text, compact ? styles.textCompact : styles.textWide]}
          accessibilityRole={type === 'error' ? 'alert' : 'text'}
          accessibilityLiveRegion={type === 'error' ? 'assertive' : 'polite'}>
          {toast.message}
        </Text>
        <FastPressable onPress={() => dismiss(toast.id)} accessibilityRole="button" accessibilityLabel="Закрыть уведомление"
          style={({ pressed }) => [styles.close, compact ? styles.closeCompact : styles.closeWide, pressed && styles.closePressed]}>
          <Svg width={closeIcon} height={closeIcon} viewBox="0 0 24 24">
            <Path d="m6 6 12 12M18 6 6 18" fill="none" stroke="#fff" strokeWidth={2.5} strokeLinecap="round" />
          </Svg>
        </FastPressable>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  host: { position: 'absolute', zIndex: 1000, alignItems: 'flex-end' },
  shell: { alignItems: 'flex-end' },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 9,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  cardCompact: { gap: 8, borderRadius: 12, paddingVertical: 2, paddingLeft: 10, paddingRight: 2 },
  cardWide: { gap: 10, borderRadius: 16, paddingVertical: 4, paddingLeft: 12, paddingRight: 4 },
  text: { flexShrink: 1, fontWeight: '600', color: '#fff' },
  textCompact: { fontSize: 13, lineHeight: 18, paddingVertical: 6 },
  textWide: { fontSize: 14, lineHeight: 20, paddingVertical: 8 },
  close: { flexShrink: 0, marginLeft: 'auto', alignItems: 'center', justifyContent: 'center' },
  closeCompact: { width: 32, height: 32, borderRadius: 8 },
  closeWide: { width: 40, height: 40, borderRadius: 12 },
  closePressed: { backgroundColor: 'rgba(255,255,255,0.15)' },
});
