import React, { type ReactNode } from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { AnchoredDropdown } from '@/components/AnchoredDropdown';
import { SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { colors, useThemeColors, useThemeMode } from '@/theme';

/**
 * Port of PWA components/RowActions.tsx, one look for the «Действие» column of every admin table: borderless
 * 20px outline icons (Просмотр, Редактировать, Копировать) and «⋯» with the secondary and dangerous actions.
 */
export type RowActionKind = 'view' | 'edit' | 'copy';

function RowActionIcon({ kind, active = false }: { kind: RowActionKind | 'more'; active?: boolean }) {
  const dark = useThemeMode() === 'dark';
  const palette = useThemeColors();
  // PWA light-dark(#4b5563, text-muted); primary while the row or the menu is open.
  const color = active ? palette.link : dark ? palette.textMuted : '#4B5563';
  return <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={kind === 'more' ? 'none' : color} strokeWidth={1.5}
    strokeLinecap="round" strokeLinejoin="round">
    {kind === 'view' ? <>
      <Path d="M2.4 12.3a1 1 0 0 1 0-.6C3.9 7.9 7.6 5.3 12 5.3s8.1 2.6 9.6 6.4a1 1 0 0 1 0 .6c-1.5 3.8-5.2 6.4-9.6 6.4s-8.1-2.6-9.6-6.4Z" />
      <Circle cx={12} cy={12} r={2.8} />
    </> : kind === 'edit' ? <>
      <Path d="M16.6 3.9a2.2 2.2 0 0 1 3.1 3.1L8.1 18.6l-4.4 1.4a.4.4 0 0 1-.5-.5l1.4-4.4Z" />
      <Path d="m14.6 5.9 3.5 3.5" />
    </> : kind === 'copy' ? <>
      <Rect x={8.5} y={8.5} width={12} height={12} rx={2.2} />
      <Path d="M15.5 5.6V5.2a1.7 1.7 0 0 0-1.7-1.7H5.2a1.7 1.7 0 0 0-1.7 1.7v8.6a1.7 1.7 0 0 0 1.7 1.7h.4" />
    </> : <>
      <Circle cx={5.5} cy={12} r={1.6} fill={color} />
      <Circle cx={12} cy={12} r={1.6} fill={color} />
      <Circle cx={18.5} cy={12} r={1.6} fill={color} />
    </>}
  </Svg>;
}

/** The row's action cell: icons in a line, right-aligned. */
export function RowActions({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.actions, style]}>{children}</View>;
}

/** Просмотр / Редактировать / Копировать. `label` is the full name for screen readers. */
export function RowActionButton({ kind, label, expanded, disabled, onPress }: {
  kind: RowActionKind; label: string; expanded?: boolean; disabled?: boolean; onPress: () => void;
}) {
  return <FastPressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded, disabled: !!disabled }}
    disabled={disabled} hitSlop={2} onPress={onPress} style={[styles.icon, expanded && styles.iconActive, disabled && styles.iconDisabled]}>
    <RowActionIcon kind={kind} active={expanded} />
  </FastPressable>;
}

export type RowMenuAction = { label: string; onAction: () => void; danger?: boolean; disabled?: boolean };

/** «⋯» with the row's secondary and dangerous actions. Renders nothing when there are none. */
export function RowActionsMenu({ label, actions, disabled }: { label: string; actions: RowMenuAction[]; disabled?: boolean }) {
  if (!actions.length) return null;
  return <AnchoredDropdown label={label} disabled={disabled} buttonStyle={styles.icon} openStyle={styles.iconActive}
    align="end" width={208} height={actions.length * 40 + 14} popupStyle={styles.menu} trigger={(open) => <RowActionIcon kind="more" active={open} />}>
    {(close) => <SheetScrollView showsVerticalScrollIndicator={false}>
      {actions.map((action) => <FastPressable key={action.label} accessibilityRole="menuitem" disabled={action.disabled}
        accessibilityState={{ disabled: !!action.disabled }} style={[styles.menuItem, action.disabled && styles.menuItemDisabled]}
        onPress={() => { close(); action.onAction(); }}>
        <Text numberOfLines={1} style={[styles.menuText, action.danger && styles.menuDanger]} translate>{action.label}</Text>
      </FastPressable>)}
    </SheetScrollView>}
  </AnchoredDropdown>;
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4 },
  icon: { width: 32, height: 32, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  iconActive: { backgroundColor: colors.primarySoft },
  iconDisabled: { opacity: 0.4 },
  menu: { borderRadius: 14, padding: 6 },
  menuItem: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 9 },
  menuItemDisabled: { opacity: 0.45 },
  menuText: { fontSize: 14, color: colors.textPrimary },
  // A finger has no hover, so the dangerous action is red from the start.
  menuDanger: { color: colors.danger },
});
