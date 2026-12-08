import { useState } from 'react';
import { StyleSheet } from 'react-native';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { colors, radius, spacing } from '@/theme';
import { TERMINAL_ORDER_TYPES, orderTypeLabel, type TerminalOrderType } from './orderRules';

export function OrderTypeSelect({ value, disabled, onChange }: { value: TerminalOrderType; disabled?: boolean; onChange: (value: TerminalOrderType) => void }) {
  const [expanded, setExpanded] = useState(false);
  return <View style={{ gap: spacing.xs }}>
    <FastPressable accessibilityRole="button" accessibilityLabel="Тип заказа" accessibilityState={{ expanded, disabled }}
      disabled={disabled} onPress={() => setExpanded(!expanded)} style={styles.choice}>
      <PwaIcon name={value === 'dine_in' ? 'grid' : 'transfer'} size={15} color={colors.textSecondary} />
      <Text style={styles.label} translate>{orderTypeLabel(value)}</Text>
      <PwaIcon name="chevronDown" size={14} color={colors.textMuted} />
    </FastPressable>
    {expanded && TERMINAL_ORDER_TYPES.map(({ value: option, label }) =>
      <FastPressable key={option} accessibilityRole="button" accessibilityState={{ selected: value === option }}
        style={styles.choice} onPress={() => { setExpanded(false); onChange(option); }}>
        <Text style={styles.label} translate>{label}</Text>
      </FastPressable>)}
  </View>;
}

const styles = StyleSheet.create({
  choice: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.sm, minHeight: 32,
    borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm },
  label: { color: colors.textSecondary, fontSize: 13 },
});
