// PWA .poster-number-unit: a number with its unit in a grey cell at the right.
import React from 'react';
import { StyleSheet, type StyleProp, type TextInputProps, type ViewStyle } from 'react-native';
import { View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { colors } from '@/theme';

export function UnitInput({ unit, unitWidth = 32, style, invalid, editable = true, ...input }: TextInputProps & {
  unit: string; unitWidth?: number; style?: StyleProp<ViewStyle>; invalid?: boolean;
}) {
  return <View style={[styles.box, invalid && styles.invalid, !editable && styles.disabled, style]}>
    <TextInput keyboardType="decimal-pad" {...input} editable={editable} style={styles.input} />
    <View style={[styles.unit, { minWidth: unitWidth }]} pointerEvents="none"><Text style={styles.unitText} translate>{unit}</Text></View>
  </View>;
}

const styles = StyleSheet.create({
  box: { height: 40, flexDirection: 'row', borderWidth: 1, borderColor: colors.border, borderRadius: 4, backgroundColor: colors.white, overflow: 'hidden' },
  invalid: { borderColor: colors.danger },
  disabled: { opacity: 0.6 },
  input: { flex: 1, minWidth: 0, paddingHorizontal: 11, paddingVertical: 0, fontSize: 14, color: colors.textPrimary },
  unit: { alignItems: 'center', justifyContent: 'center', borderLeftWidth: 1, borderLeftColor: colors.border, backgroundColor: colors.background,
    paddingHorizontal: 8 },
  unitText: { fontSize: 14, color: colors.textPrimary },
});
