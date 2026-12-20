import React from 'react';
import { StyleSheet, type ViewInstance } from 'react-native';
import { create } from 'zustand';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { colors, radius } from '@/theme';

/**
 * The table's actions on the phone's tables screen (PWA TableActionsMenu `icon`): a pencil in the header,
 * beside the connection dot. The tables screen owns the menu and the sheets; the header only opens it.
 */
type TableActionsState = {
  /** A table is chosen on the tables screen. */
  enabled: boolean;
  /** Where the pencil is in the window while its menu is open: the menu hangs from its right edge. */
  anchor: { right: number; bottom: number } | null;
};

export const useTableActions = create<TableActionsState>(() => ({ enabled: false, anchor: null }));

export function TableActionsButton({ disabled = false }: { disabled?: boolean }) {
  const enabled = useTableActions((state) => state.enabled);
  const open = useTableActions((state) => state.anchor != null);
  const ref = React.useRef<ViewInstance>(null);
  const off = disabled || !enabled;
  // The menu belongs to the tables screen: leaving it (another tab) closes the menu.
  React.useEffect(() => () => useTableActions.setState({ anchor: null }), []);
  const toggle = () => {
    if (open) {
      useTableActions.setState({ anchor: null });
      return;
    }
    ref.current?.measureInWindow((x, y, width, height) => {
      useTableActions.setState({ anchor: { right: x + width, bottom: y + height } });
    });
  };
  return (
    <FastPressable ref={ref} disabled={off} onPress={toggle} accessibilityRole="button" accessibilityLabel="Редактировать"
      accessibilityState={{ disabled: off, expanded: open }} style={[styles.button, off && styles.disabled]}>
      <PwaIcon name="pencil" size={18} color={open ? colors.primary : colors.textSecondary} />
    </FastPressable>
  );
}

const styles = StyleSheet.create({
  // PWA: h-9 w-9 rounded-lg text-text-secondary, disabled:opacity-40.
  button: { width: 36, height: 36, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.4 },
});
