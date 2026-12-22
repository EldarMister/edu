import React, { useRef, type ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon, type PwaIconName } from '@/components/PwaIcon';
import { ActivityIndicator, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button } from '@/components/ui';
import { apiError } from '@/lib/api';
import { colors, spacing } from '@/theme';
import { RowActionButton, RowActionsMenu, type RowMenuAction } from './RowActions';
import { ToolButton } from './WorkspaceHeader';

/** Icon-only toolbar action (columns, export, print): the PWA ToolButton with a loading state. */
export function WarehouseToolButton({ icon, label, onPress, disabled = false, loading = false, active = false }: {
  icon: PwaIconName; label: string; onPress: () => void; disabled?: boolean; loading?: boolean; active?: boolean;
}) {
  return <ToolButton label={label} disabled={disabled || loading} expanded={active || undefined} onPress={onPress}
    icon={loading ? <ActivityIndicator size="small" color={colors.primary} /> : <PwaIcon name={icon} size={20} color={colors.primary} />} />;
}

/** Labelled header tool (PWA .workspace-tool): borderless link text, with an icon when it has one. */
export function WarehouseTextTool({ icon, label, onPress, disabled = false, loading = false, expanded }: {
  icon?: PwaIconName; label: string; onPress: () => void; disabled?: boolean; loading?: boolean; expanded?: boolean;
}) {
  return <FastPressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: disabled || loading, busy: loading, expanded }}
    disabled={disabled || loading} onPress={onPress} style={[styles.textTool, (disabled || loading) && styles.toolDisabled]}>
    {loading ? <ActivityIndicator size="small" color={colors.primary} /> : icon ? <PwaIcon name={icon} size={20} color={colors.primary} /> : null}
    <Text style={styles.textToolLabel} translate>{label}</Text>
  </FastPressable>;
}

/** PWA RowActionButton: «edit» opens the editor, «details» is the eye (view or expand the row), «copy» copies the document. */
export function WarehouseRowIconButton({ icon, label, expanded, onPress, disabled }: {
  icon: 'edit' | 'details' | 'copy'; label: string; expanded?: boolean; onPress: () => void; disabled?: boolean;
}) {
  return <RowActionButton kind={icon === 'details' ? 'view' : icon} label={label} expanded={expanded} disabled={disabled} onPress={onPress} />;
}

export type WarehouseRowAction = RowMenuAction;

/** «⋯» menu of a register row, anchored to the trigger's right edge (PWA RowActionsMenu). */
export function WarehouseRowMenu({ label, actions, disabled }: { label: string; actions: WarehouseRowAction[]; disabled?: boolean }) {
  return <RowActionsMenu label={'Другие действия: ' + label} actions={actions} disabled={disabled} />;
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

/** PWA `.supply-payment-status` chip: the text colour outlines it; unpaid blue, paid green, partly paid amber. */
export function WarehousePaymentChip({ status, children }: { status?: string | null; children: ReactNode }) {
  const color = status === 'unpaid' ? '#0878B4' : status === 'paid' ? '#11743F' : status === 'partly_paid' ? '#885000' : colors.textMuted;
  return <View style={[styles.payment, { borderColor: color }]}><Text style={[styles.statusText, { color }]} translate>{children}</Text></View>;
}

/** Centered confirmation with inline error, like the PWA RemoveDirectoryEntry/Modal pair. */
export function WarehouseConfirmDialog({ title, children, confirmLabel = 'Удалить', pendingLabel = 'Удаление…', danger = true,
  pending, confirmDisabled = false, error, onClose, onConfirm }: {
  title: string; children: ReactNode; confirmLabel?: string; pendingLabel?: string; danger?: boolean;
  pending: boolean; confirmDisabled?: boolean; error?: unknown; onClose: () => void; onConfirm: () => void;
}) {
  const close = () => { if (!pending) onClose(); };
  return <BottomSheet visible title={title} presentation="center" hideHandle onClose={close}
    footer={<View style={styles.footer}>
      <Button title="Отмена" variant="secondary" size="md" disabled={pending} onPress={close} />
      <Button title={pending ? pendingLabel : confirmLabel} variant={danger ? 'danger' : 'primary'} size="md" disabled={pending || confirmDisabled} onPress={onConfirm} />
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
  textTool: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 10, borderRadius: 8 },
  textToolLabel: { fontSize: 14, color: colors.primary },
  toolDisabled: { opacity: 0.56 },
  danger: { color: colors.danger, fontSize: 14 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: '100%' },
  dot: { width: 10, height: 10, borderRadius: 5 },
  badgeText: { flexShrink: 1, fontSize: 13, color: colors.textPrimary },
  status: { alignSelf: 'flex-start', borderWidth: 1, borderColor: colors.border, borderRadius: 2, paddingHorizontal: 6, paddingVertical: 1 },
  statusText: { fontSize: 12, color: colors.textMuted },
  statusPosted: { borderColor: 'rgba(22,163,74,0.25)' },
  statusDeleted: { borderColor: 'rgba(220,38,38,0.35)' },
  statusReopened: { backgroundColor: 'rgba(245,158,11,0.10)' },
  payment: { alignSelf: 'flex-start', maxWidth: '100%', borderWidth: 1, borderRadius: 3, paddingHorizontal: 6, paddingVertical: 2 },
  successText: { color: colors.success },
  dangerText: { color: colors.danger },
  primaryText: { color: colors.textPrimary },
  footer: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm },
  dialogBody: { gap: spacing.sm },
  dialogText: { fontSize: 14, color: colors.textSecondary },
});
