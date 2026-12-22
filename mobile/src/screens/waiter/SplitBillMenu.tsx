import React, { useState, type ReactNode } from 'react';
import { StyleSheet, type ViewStyle } from 'react-native';
import { AnchoredDropdown } from '@/components/AnchoredDropdown';
import { FastPressable } from '@/components/FastPressable';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { colors, fontSize, spacing } from '@/theme';
import { posLayout, usePosPalette } from '@/theme/pos';
import { PosDialog, Tile } from './pos/PosParts';
import { SPLIT_OPTIONS, type SplitMode } from './splitBillModel';

const OPTION_HEIGHT = 38;

/**
 * Порт PWA SplitBillMenu: кнопка открывает всплывающее меню «Разделить счёт»
 * с режимами (по позициям / по сумме / поровну). Недоступные режимы — серые.
 * На широкой кассе — окно с крупными плитками: по мелкому списку трудно попасть пальцем.
 */
export function SplitBillMenu({ modes, availableModes, disabled, buttonStyle, trigger, onSelect }: {
  modes?: readonly SplitMode[];
  availableModes: readonly SplitMode[];
  disabled?: boolean;
  buttonStyle: ViewStyle | (ViewStyle | false | undefined)[];
  trigger: (open: boolean) => ReactNode;
  onSelect: (mode: SplitMode) => void;
}) {
  const options = modes ? modes.flatMap((mode) => SPLIT_OPTIONS.filter(({ value }) => value === mode)) : SPLIT_OPTIONS;
  const till = !!usePosPalette();
  const [open, setOpen] = useState(false);
  if (till) return <>
    <FastPressable accessibilityRole="button" accessibilityLabel="Разделить счёт" accessibilityState={{ disabled: !!disabled, expanded: open }}
      disabled={disabled} onPress={() => setOpen(true)} style={[buttonStyle, disabled && styles.disabled]}>{trigger(open)}</FastPressable>
    {open ? <PosDialog flat title="Разделить счёт" width={672} onClose={() => setOpen(false)}>
      <View style={styles.choice}>{options.map(({ value, label }) => <Tile key={value} grow minHeight={132} textStyle={styles.choiceText}
        disabled={!availableModes.includes(value)} onPress={() => { setOpen(false); onSelect(value); }}>{label}</Tile>)}</View>
    </PosDialog> : null}
  </>;
  return (
    <AnchoredDropdown label="Разделить счёт" disabled={disabled} buttonStyle={buttonStyle}
      width={208} height={40 + options.length * OPTION_HEIGHT} trigger={trigger}>
      {(close) => <View>
        <Text style={styles.title} translate>Разделить счёт</Text>
        {options.map(({ value, label }) => {
          const available = availableModes.includes(value);
          return <FastPressable key={value} accessibilityRole="menuitem" disabled={!available}
            accessibilityState={{ disabled: !available }} style={[styles.option, !available && styles.disabled]}
            onPress={() => { close(); onSelect(value); }}>
            <Text style={styles.optionText} translate>{label}</Text>
          </FastPressable>;
        })}
      </View>}
    </AnchoredDropdown>
  );
}

const styles = StyleSheet.create({
  title: {
    paddingHorizontal: spacing.sm, paddingTop: 6, paddingBottom: 8,
    fontSize: fontSize.sm, fontWeight: '600', color: colors.textPrimary,
  },
  option: { minHeight: OPTION_HEIGHT, justifyContent: 'center', borderRadius: 6, paddingHorizontal: spacing.sm },
  optionText: { fontSize: fontSize.sm, color: colors.textPrimary },
  disabled: { opacity: 0.5 },
  choice: { flexDirection: 'row', gap: posLayout.gap },
  choiceText: { fontSize: 19, lineHeight: 23 },
});
