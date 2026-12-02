import React from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { AnchoredDropdown } from './AnchoredDropdown';
import { FastPressable } from './FastPressable';
import { PwaIcon } from './PwaIcon';
import { View } from './themed';
import { Text } from './typography';
import { colors } from '@/theme';

export type DropdownOption<T extends string> = { value: T; label: string };

/**
 * PWA components/Select outside the admin workspace: a rounded-xl bordered trigger whose list opens 6px below it
 * (above when there is no room) as a rounded-xl p-1 popup at least 160 wide with 40px rows.
 */
export function DropdownSelect<T extends string>({ value, options, onChange, label, placeholder = 'Выберите', style }: {
  value: T;
  options: DropdownOption<T>[];
  onChange: (value: T) => void;
  label?: string;
  placeholder?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const selected = options.find((option) => option.value === value);
  return <AnchoredDropdown label={label} fit width={160} height={Math.min(256, options.length * 40 + 8)}
    buttonStyle={[styles.trigger, style]} openStyle={styles.triggerOpen} popupStyle={styles.popup}
    trigger={(open) => <>
      <Text numberOfLines={1} style={[styles.value, !selected && styles.placeholder]} translate>{selected?.label ?? placeholder}</Text>
      <View style={open && styles.flipped}><PwaIcon name="chevronDown" size={16} color={colors.textLight} strokeWidth={2} /></View>
    </>}>
    {(close) => options.map((option) => {
      const active = option.value === value;
      return <FastPressable key={option.value} accessibilityRole="button" accessibilityState={{ selected: active }}
        onPress={() => { onChange(option.value); close(); }} style={[styles.option, active && styles.optionActive]}>
        <Text style={[styles.optionText, active && styles.optionTextActive]} translate>{option.label}</Text>
        {active ? <PwaIcon name="check" size={16} color={colors.primary} strokeWidth={2.2} /> : null}
      </FastPressable>;
    })}
  </AnchoredDropdown>;
}

const styles = StyleSheet.create({
  // flex items-center justify-between gap-2 rounded-xl border border-border bg-white px-3.5 text-[15px].
  trigger: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, borderWidth: 1,
    borderColor: colors.border, borderRadius: 12, backgroundColor: colors.white, paddingHorizontal: 14 },
  // open: border-primary ring-2 ring-primary/15.
  triggerOpen: { borderColor: colors.primary, shadowColor: colors.primary, shadowOpacity: 0.15, shadowRadius: 2,
    shadowOffset: { width: 0, height: 0 } },
  value: { flexShrink: 1, fontSize: 15, color: colors.textPrimary },
  placeholder: { color: colors.textLight },
  flipped: { transform: [{ rotate: '180deg' }] },
  // rounded-xl border border-border bg-white p-1 shadow-soft.
  popup: { borderRadius: 12, padding: 4, backgroundColor: colors.white },
  // rounded-lg px-3 py-2 text-[15px]; selected bg-primary/5 font-medium text-primary.
  option: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, borderRadius: 8,
    paddingHorizontal: 12, paddingVertical: 8 },
  optionActive: { backgroundColor: colors.primaryFaint },
  optionText: { flexShrink: 1, fontSize: 15, lineHeight: 22, color: colors.textSecondary },
  optionTextActive: { fontWeight: '500', color: colors.primary },
});
