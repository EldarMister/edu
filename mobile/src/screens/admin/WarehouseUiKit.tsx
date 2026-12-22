import React, { useRef, type ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { AnchoredDropdown } from '@/components/AnchoredDropdown';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon, type PwaIconName } from '@/components/PwaIcon';
import { ActivityIndicator, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button } from '@/components/ui';
import { apiError } from '@/lib/api';
import { colors, spacing, useThemeColor } from '@/theme';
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

/** PWA RowActions icons: 20px outlines, stroke 1.5. */
function RowGlyph({ icon, color }: { icon: 'edit' | 'details' | 'copy' | 'more'; color: string }) {
  const stroke = useThemeColor()(color);
  const line = { stroke, strokeWidth: 1.5, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  return <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
    {icon === 'details' ? <><Path d="M2.4 12.3a1 1 0 0 1 0-.6C3.9 7.9 7.6 5.3 12 5.3s8.1 2.6 9.6 6.4a1 1 0 0 1 0 .6c-1.5 3.8-5.2 6.4-9.6 6.4s-8.1-2.6-9.6-6.4Z" {...line} />
      <Circle cx={12} cy={12} r={2.8} {...line} /></> : null}
    {icon === 'edit' ? <><Path d="M16.6 3.9a2.2 2.2 0 0 1 3.1 3.1L8.1 18.6l-4.4 1.4a.4.4 0 0 1-.5-.5l1.4-4.4Z" {...line} />
      <Path d="m14.6 5.9 3.5 3.5" {...line} /></> : null}
    {icon === 'copy' ? <><Rect x={8.5} y={8.5} width={12} height={12} rx={2.2} {...line} />
      <Path d="M15.5 5.6V5.2a1.7 1.7 0 0 0-1.7-1.7H5.2a1.7 1.7 0 0 0-1.7 1.7v8.6a1.7 1.7 0 0 0 1.7 1.7h.4" {...line} /></> : null}
    {icon === 'more' ? [5.5, 12, 18.5].map((x) => <Circle key={x} cx={x} cy={12} r={1.6} fill={stroke} />) : null}
  </Svg>;
}

/** PWA RowActionButton: «edit» opens the editor, «details» is the eye (view or expand the row), «copy» copies the document. */
export function WarehouseRowIconButton({ icon, label, expanded, onPress, disabled }: {
  icon: 'edit' | 'details' | 'copy'; label: string; expanded?: boolean; onPress: () => void; disabled?: boolean;
}) {
  return <FastPressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled}
    accessibilityState={expanded === undefined ? undefined : { expanded }} onPress={onPress}
    style={[styles.rowIcon, expanded && styles.rowIconActive, disabled && styles.disabled]}>
    <RowGlyph icon={icon} color={expanded ? colors.primary : ROW_ICON} />
  </FastPressable>;
}

export type WarehouseRowAction = { label: string; onAction: () => void; danger?: boolean };

/** «⋯» menu of a register row, anchored to the trigger's right edge (PWA RowActionsMenu). */
export function WarehouseRowMenu({ label, actions, disabled }: { label: string; actions: WarehouseRowAction[]; disabled?: boolean }) {
  if (!actions.length) return null;
  return <AnchoredDropdown label={'Другие действия: ' + label} disabled={disabled} buttonStyle={styles.rowIcon} openStyle={styles.rowIconActive}
    popupStyle={styles.menu} align="end" width={208} height={actions.length * 40 + 14}
    trigger={(open) => <RowGlyph icon="more" color={open ? colors.primary : ROW_ICON} />}>
    {(close) => actions.map((action) => <FastPressable key={action.label} accessibilityRole="menuitem" style={styles.menuItem}
      onPress={() => { close(); action.onAction(); }}>
      <Text style={[styles.menuText, action.danger && styles.danger]} translate>{action.label}</Text>
    </FastPressable>)}
  </AnchoredDropdown>;
}

const ROW_ICON = '#4B5563';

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
  disabled: { opacity: 0.4 },
  rowIcon: { width: 32, height: 32, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  rowIconActive: { backgroundColor: colors.primarySoft },
  menu: { padding: 6, borderRadius: 14 },
  menuItem: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, borderRadius: 9 },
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
  payment: { alignSelf: 'flex-start', maxWidth: '100%', borderWidth: 1, borderRadius: 3, paddingHorizontal: 6, paddingVertical: 2 },
  successText: { color: colors.success },
  dangerText: { color: colors.danger },
  primaryText: { color: colors.textPrimary },
  footer: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm },
  dialogBody: { gap: spacing.sm },
  dialogText: { fontSize: 14, color: colors.textSecondary },
});
