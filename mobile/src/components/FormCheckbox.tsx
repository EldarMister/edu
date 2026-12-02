import React from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { View } from '@/components/themed';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { colors } from '@/theme';

/**
 * PWA `<label><input type="checkbox" class="h-4 w-4 accent-primary" />…</label>`: a 16px box filled with the
 * primary colour when checked, the label beside it. `alignTop` mirrors `items-start` with the box nudged down.
 */
export function FormCheckbox({ checked, onChange, disabled = false, accessibilityLabel, alignTop = false, gap = 8, style, children }: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  accessibilityLabel: string;
  alignTop?: boolean;
  gap?: number;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  return <FastPressable accessibilityRole="checkbox" accessibilityLabel={accessibilityLabel} accessibilityState={{ checked, disabled }}
    disabled={disabled} onPress={() => onChange(!checked)}
    style={[styles.row, { gap, alignItems: alignTop ? 'flex-start' : 'center' }, disabled && styles.disabled, style]}>
    <View style={[styles.box, alignTop && styles.boxTop, checked && styles.boxChecked]}>
      {checked ? <PwaIcon name="check" size={12} color={colors.white} strokeWidth={3} /> : null}
    </View>
    <View style={styles.label}>{children}</View>
  </FastPressable>;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row' },
  box: { width: 16, height: 16, borderRadius: 3, borderWidth: 1, borderColor: colors.textMuted, backgroundColor: colors.card,
    alignItems: 'center', justifyContent: 'center' },
  boxTop: { marginTop: 2 },
  boxChecked: { borderColor: colors.primary, backgroundColor: colors.primary },
  label: { flex: 1, minWidth: 0 },
  disabled: { opacity: 0.5 },
});
