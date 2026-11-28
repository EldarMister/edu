import { View } from '@/components/themed';
import React from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { Text } from '@/components/typography';
import Animated, { FadeInRight, FadeOutRight } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FastPressable } from '@/components/FastPressable';
import Svg, { Circle, Path } from 'react-native-svg';
import { fontSize, spacing } from '@/theme';
import { type AppNotification, type NotificationType, useNotifications } from '@/store/notifications';

const toastEnter = FadeInRight.duration(180);
const toastExit = FadeOutRight.duration(140);
const tones: Record<NotificationType, { rgb: string; path: string }> = {
  info: { rgb: '48, 50, 55', path: 'M12 11v6 M12 7h.01' },
  success: { rgb: '24, 104, 68', path: 'm7 12 3.5 3.5L17 9' },
  error: { rgb: '153, 39, 52', path: 'M12 7v6 M12 17h.01' },
  danger: { rgb: '153, 39, 52', path: 'M12 7v6 M12 17h.01' },
};

export function Toaster() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const maxWidth = width >= 640 ? 384 : width - 24;
  const toasts = useNotifications((s) => s.toasts);
  return (
    <View collapsable={false} pointerEvents="box-none" style={[styles.host, { top: insets.top + 12, maxWidth }]}>
      {toasts.map((t) => (
        <Toast key={t.id} toast={t} maxWidth={maxWidth} />
      ))}
    </View>
  );
}

function Toast({ toast, maxWidth }: { toast: AppNotification; maxWidth: number }) {
  const dismiss = useNotifications((s) => s.dismiss);
  const tone = tones[toast.type ?? 'info'];

  React.useEffect(() => {
    const ms = toast.durationMs ?? (toast.type === 'error' || toast.type === 'danger' ? 4000 : 2800);
    const timer = setTimeout(() => dismiss(toast.id), ms);
    return () => clearTimeout(timer);
  }, [dismiss, toast.durationMs, toast.id, toast.type]);

  return (
    <Animated.View entering={toastEnter} exiting={toastExit} style={styles.toastShell}>
      <View style={[styles.toast, { maxWidth, backgroundColor: `rgba(${tone.rgb}, 0.9)` }]}>
        <Svg width={28} height={28} viewBox="0 0 24 24">
          <Circle cx={12} cy={12} r={11} fill="#fff" />
          <Path d={tone.path} fill="none" stroke={`rgb(${tone.rgb})`} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
        <Text style={styles.toastText} accessibilityLiveRegion={toast.type === 'error' ? 'assertive' : 'polite'}>
          {toast.message}
        </Text>
        <FastPressable onPress={() => dismiss(toast.id)} style={styles.close} accessibilityRole="button" accessibilityLabel="Закрыть уведомление">
          <Svg width={18} height={18} viewBox="0 0 24 24">
            <Path d="m6 6 12 12M18 6 6 18" fill="none" stroke="#fff" strokeWidth={2.5} strokeLinecap="round" />
          </Svg>
        </FastPressable>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    right: spacing.md,
    zIndex: 1000,
    alignItems: 'flex-end',
  },
  toastShell: {
    marginBottom: spacing.sm,
  },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 16,
    paddingLeft: 12,
    paddingRight: 4,
    paddingVertical: 4,
  },
  toastText: {
    flexShrink: 1,
    fontSize: fontSize.sm,
    fontWeight: '600',
    color: '#fff',
    paddingVertical: 8,
  },
  close: {
    width: 40,
    height: 40,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
