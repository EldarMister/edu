import React from 'react';
import { Animated, Easing, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { FastPressable } from '@/components/FastPressable';
import { View } from '@/components/themed';
import { colors } from '@/theme';
import { useThemeColor, useThemeMode } from '@/theme/runtime';

/**
 * PWA components/Switch: an on/off setting (track 36 × 20, thumb 16), the label to its right. Lists of choices,
 * filters and agreements keep the checkbox.
 */
export function Switch({ checked, onChange, disabled = false, accessibilityLabel, style, children }: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  accessibilityLabel: string;
  style?: StyleProp<ViewStyle>;
  /** The label to the right of the switch. */
  children?: React.ReactNode;
}) {
  const mode = useThemeMode();
  const mapColor = useThemeColor();
  const progress = React.useRef(new Animated.Value(checked ? 1 : 0)).current;
  React.useEffect(() => {
    Animated.timing(progress, { toValue: checked ? 1 : 0, duration: 180, easing: Easing.ease, useNativeDriver: false }).start();
  }, [checked, progress]);
  const translateX = progress.interpolate({ inputRange: [0, 1], outputRange: [0, 16] });
  const backgroundColor = progress.interpolate({ inputRange: [0, 1], outputRange: [OFF_TRACK[mode], mapColor(colors.primary, 'backgroundColor')] });
  return <FastPressable accessibilityRole="switch" accessibilityLabel={accessibilityLabel} accessibilityState={{ checked, disabled }}
    disabled={disabled} onPress={() => onChange(!checked)} hitSlop={children ? undefined : 8} style={[styles.row, style]}>
    <Animated.View style={[styles.track, { backgroundColor }, disabled && styles.disabled]}>
      <Animated.View style={[styles.thumb, { transform: [{ translateX }] }]} />
    </Animated.View>
    {children != null ? <View style={styles.text}>{children}</View> : null}
  </FastPressable>;
}

/** PWA `rgb(var(--edu-text-muted) / .4)` in either theme. */
const OFF_TRACK = { light: 'rgba(100, 116, 139, 0.4)', dark: 'rgba(174, 174, 174, 0.4)' } as const;

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, minHeight: 24 },
  track: { width: 36, height: 20, borderRadius: 10 },
  thumb: {
    position: 'absolute', left: 2, top: 2, width: 16, height: 16, borderRadius: 8, backgroundColor: '#FFFFFF',
    shadowColor: '#0F172A', shadowOpacity: 0.3, shadowRadius: 2, shadowOffset: { width: 0, height: 1 }, elevation: 1,
  },
  text: { flex: 1, minWidth: 0 },
  disabled: { opacity: 0.5 },
});
