import React, { useEffect, useRef, useState, type ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import { AnchoredDropdown } from '@/components/AnchoredDropdown';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon, type PwaIconName } from '@/components/PwaIcon';
import { ActivityIndicator, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button } from '@/components/ui';
import { apiError } from '@/lib/api';
import { colors, radius, spacing } from '@/theme';

/** Icon-only toolbar action (columns, export, print) with a long-press hint, like the PWA ToolButton. */
export function WarehouseToolButton({ icon, label, onPress, disabled = false, loading = false, active = false }: {
  icon: PwaIconName; label: string; onPress: () => void; disabled?: boolean; loading?: boolean; active?: boolean;
}) {
  const [hint, setHint] = useState(false);
  useEffect(() => {
    if (!hint) return;
    const timer = setTimeout(() => setHint(false), 1600);
    return () => clearTimeout(timer);
  }, [hint]);
  return <View>
    <FastPressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: disabled || loading, busy: loading }}
      disabled={disabled || loading} onPress={onPress} onLongPress={() => setHint(true)}
      style={[styles.tool, active && styles.toolActive, (disabled || loading) && styles.disabled]}>
      {loading ? <ActivityIndicator size="small" color={colors.primary} /> : <PwaIcon name={icon} size={18} color={colors.textSecondary} />}
    </FastPressable>
    {hint ? <View pointerEvents="none" style={styles.hint}><Text style={styles.hintText} numberOfLines={1} translate>{label}</Text></View> : null}
  </View>;
}

/** Row icon button: «edit» opens the editor, «details» expands the row. */
export function WarehouseRowIconButton({ icon, label, expanded, onPress, disabled }: {
  icon: 'edit' | 'details'; label: string; expanded?: boolean; onPress: () => void; disabled?: boolean;
}) {
  return <FastPressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled}
    accessibilityState={expanded === undefined ? undefined : { expanded }} onPress={onPress}
    style={[styles.rowIcon, expanded && styles.rowIconActive, disabled && styles.disabled]}>
    <PwaIcon name={icon === 'edit' ? 'pencil' : 'eye'} size={16} color={icon === 'edit' ? colors.textSecondary : colors.primary} />
  </FastPressable>;
}

export type WarehouseRowAction = { label: string; onAction: () => void; danger?: boolean };

/** «⋯» menu of a register row, anchored to the trigger. */
export function WarehouseRowMenu({ label, actions, disabled }: { label: string; actions: WarehouseRowAction[]; disabled?: boolean }) {
  if (!actions.length) return null;
  return <AnchoredDropdown label={'Другие действия: ' + label} disabled={disabled} buttonStyle={styles.rowIcon}
    width={184} height={actions.length * 42 + 10}
    trigger={() => <PwaIcon name="ellipsis" size={16} color={colors.textSecondary} />}>
    {(close) => actions.map((action) => <FastPressable key={action.label} accessibilityRole="menuitem" style={styles.menuItem}
      onPress={() => { close(); action.onAction(); }}>
      {action.label === 'Удалить' ? <PwaIcon name="trash" size={16} color={colors.danger} /> : null}
      <Text style={[styles.menuText, action.danger && styles.danger]} translate>{action.label}</Text>
    </FastPressable>)}
  </AnchoredDropdown>;
}

const builtinReasonColors: Record<string, string> = {
  spoilage: '#e87061', expired: '#e6aa4a', damage: '#d983cc', staff_meal: '#63b97e',
  tasting: '#44bec9', household: '#a88cf5', other: '#9aa8b9',
};

function hslToHex(hue: number, saturation: number, lightness: number) {
  const s = saturation / 100;
  const l = lightness / 100;
  const a = s * Math.min(l, 1 - l);
  const channel = (n: number) => {
    const k = (n + hue / 30) % 12;
    const value = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(value * 255).toString(16).padStart(2, '0');
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}

/** Stable color per reason id, matching the PWA badge (custom reasons hash to a hue). */
export function writeoffReasonColor(id?: string | null) {
  if (!id) return '#5495ed';
  if (Object.prototype.hasOwnProperty.call(builtinReasonColors, id)) return builtinReasonColors[id];
  let hash = 0;
  for (const char of id) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0;
  return hslToHex(hash % 360, 70, 63);
}

export function WarehouseReasonBadge({ id, children, translate = false }: { id?: string | null; children: ReactNode; translate?: boolean }) {
  return <View style={styles.badge}>
    <View style={[styles.dot, { backgroundColor: writeoffReasonColor(id) }]} />
    <Text style={styles.badgeText} translate={translate}>{children}</Text>
  </View>;
}

/** PWA `.document-status` chip: thin border, muted text; posted green, deleted red, reopened tinted. */
export function WarehouseStatusChip({ status, children }: { status: string; children: ReactNode }) {
  const posted = status === 'posted' || status === 'completed';
  return <View style={[styles.status, posted && styles.statusPosted, status === 'deleted' && styles.statusDeleted,
    status === 'reopened' && styles.statusReopened]}>
    <Text style={[styles.statusText, posted && styles.successText, status === 'deleted' && styles.dangerText,
      status === 'reopened' && styles.primaryText]} numberOfLines={1} translate>{children}</Text>
  </View>;
}

/** Centered confirmation with inline error, like the PWA RemoveDirectoryEntry/Modal pair. */
export function WarehouseConfirmDialog({ title, children, confirmLabel = 'Удалить', pendingLabel = 'Удаление…', danger = true,
  pending, error, onClose, onConfirm }: {
  title: string; children: ReactNode; confirmLabel?: string; pendingLabel?: string; danger?: boolean;
  pending: boolean; error?: unknown; onClose: () => void; onConfirm: () => void;
}) {
  const close = () => { if (!pending) onClose(); };
  return <BottomSheet visible title={title} presentation="center" hideHandle onClose={close}
    footer={<View style={styles.footer}>
      <Button title="Отмена" variant="secondary" size="md" disabled={pending} onPress={close} />
      <Button title={pending ? pendingLabel : confirmLabel} variant={danger ? 'danger' : 'primary'} size="md" disabled={pending} onPress={onConfirm} />
    </View>}>
    <SheetScrollView contentContainerStyle={styles.dialogBody}>
      {typeof children === 'string' ? <Text style={styles.dialogText} translate>{children}</Text> : children}
      {error ? <Text accessibilityRole="alert" style={styles.danger}>{apiError(error)}</Text> : null}
    </SheetScrollView>
  </BottomSheet>;
}

/** Keeps a press handler from firing twice while an async action is running. */
export function useSingleFlight() {
  const active = useRef(false);
  return async (work: () => Promise<void>) => {
    if (active.current) return;
    active.current = true;
    try { await work(); } finally { active.current = false; }
  };
}

const styles = StyleSheet.create({
  tool: { width: 36, height: 36, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card,
    alignItems: 'center', justifyContent: 'center' },
  toolActive: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  disabled: { opacity: 0.45 },
  hint: { position: 'absolute', top: 40, right: 0, zIndex: 10, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6,
    backgroundColor: colors.textPrimary, maxWidth: 220 },
  hintText: { color: colors.white, fontSize: 12 },
  rowIcon: { width: 32, height: 32, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  rowIconActive: { backgroundColor: colors.primarySoft },
  menuItem: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, borderRadius: 4 },
  menuText: { fontSize: 14, color: colors.textPrimary },
  danger: { color: colors.danger, fontSize: 14 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: '100%' },
  dot: { width: 10, height: 10, borderRadius: 5 },
  badgeText: { flexShrink: 1, fontSize: 13, color: colors.textPrimary },
  status: { alignSelf: 'flex-start', borderWidth: 1, borderColor: colors.border, borderRadius: 2, paddingHorizontal: 6, paddingVertical: 1 },
  statusText: { fontSize: 12, color: colors.textMuted },
  statusPosted: { borderColor: 'rgba(22,163,74,0.25)' },
  statusDeleted: { borderColor: 'rgba(220,38,38,0.35)' },
  statusReopened: { backgroundColor: 'rgba(245,158,11,0.10)' },
  successText: { color: colors.success },
  dangerText: { color: colors.danger },
  primaryText: { color: colors.textPrimary },
  footer: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm },
  dialogBody: { gap: spacing.sm },
  dialogText: { fontSize: 14, color: colors.textSecondary },
});
