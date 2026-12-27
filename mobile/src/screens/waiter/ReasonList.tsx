import React from 'react';
import { StyleSheet } from 'react-native';
import { FastPressable } from '@/components/FastPressable';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { colors, fontSize, spacing } from '@/theme';
import { usePosPalette } from '@/theme/pos';
import { DialogList, dialogListTile, Tile } from './pos/PosParts';

/** Why something is cancelled (PWA .pos-options): radio cards on a phone, one block of tiles on the till. */
export function ReasonList<T extends string>({ reasons, value, onChange }: { reasons: readonly T[]; value: string; onChange: (value: T) => void }) {
  if (usePosPalette()) {
    return <DialogList>{reasons.map((reason) => <Tile key={reason} square minHeight={56} kind={reason === value ? 'accent' : 'plain'} pressed={reason === value}
      style={dialogListTile} textStyle={styles.tileText} onPress={() => onChange(reason)}>{reason}</Tile>)}</DialogList>;
  }
  return <View accessibilityRole="radiogroup" style={styles.list}>
    {reasons.map((reason) => {
      const active = reason === value;
      return (
        <FastPressable key={reason} accessibilityRole="radio" accessibilityState={{ checked: active }} onPress={() => onChange(reason)}
          style={[styles.row, active && styles.rowActive]}>
          <View style={[styles.radio, active && styles.radioActive]}>{active ? <View style={styles.dot} /> : null}</View>
          <Text style={[styles.text, active && styles.textActive]} translate>{reason}</Text>
        </FastPressable>
      );
    })}
  </View>;
}

const styles = StyleSheet.create({
  tileText: { fontSize: 16 },
  list: { gap: spacing.sm },
  row: {
    minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: spacing.md, paddingVertical: 10,
    borderWidth: 1, borderColor: colors.border, borderRadius: 12,
  },
  rowActive: { borderColor: colors.primary, backgroundColor: colors.primaryFaint },
  radio: { width: 18, height: 18, borderRadius: 9, borderWidth: 1, borderColor: colors.slate300, alignItems: 'center', justifyContent: 'center' },
  radioActive: { borderColor: colors.primary },
  dot: { width: 9, height: 9, borderRadius: 4.5, backgroundColor: colors.primary },
  text: { fontSize: fontSize.base, color: colors.textSecondary },
  textActive: { color: colors.textPrimary },
});
