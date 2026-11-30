import React from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon, type PwaIconName } from '@/components/PwaIcon';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { useCashShift } from '@/features/cash-shifts/CashShiftControls';
import { usePermissions } from '@/hooks/usePermissions';
import { disconnectSocket } from '@/services/socket';
import { unregisterPushDevice } from '@/services/push';
import { useAuth } from '@/store/auth';
import { colors, fontSize, radius, spacing } from '@/theme';

export type CashShiftEditor = 'open' | 'close' | 'operation';

/** PWA TerminalFunctionsButton: квадратная кнопка-бургер «Функции» в шапке терминала. */
export function TerminalFunctionsButton({ open, onOpen }: { open: boolean; onOpen: () => void }) {
  return (
    <FastPressable accessibilityRole="button" accessibilityLabel="Функции" accessibilityState={{ expanded: open }}
      onPress={onOpen} style={styles.burger}>
      <PwaIcon name="burger" size={20} color={colors.textPrimary} strokeWidth={2} />
    </FastPressable>
  );
}

type FunctionAction = { label: string; icon: PwaIconName; disabled?: boolean; onPress: () => void };

/**
 * Порт PWA TerminalFunctions: меню «Функции» кассира/администратора — чеки, касса,
 * рабочее место. Склад в PWA открывается ссылкой в админке (новой вкладкой).
 */
export function TerminalFunctions({ visible, onClose, onArchive, onAllOrders, onPrintQueue, canWork, onCashShift, onDelivery, onProfile }: {
  visible: boolean;
  onClose: () => void;
  onArchive?: () => void;
  onAllOrders?: () => void;
  onPrintQueue?: () => void;
  canWork: boolean;
  onCashShift: (editor: CashShiftEditor) => void;
  onDelivery?: () => void;
  onProfile: () => void;
}) {
  const { width } = useWindowDimensions();
  const logout = useAuth((state) => state.logout);
  const { canAction } = usePermissions();
  const canManageCash = canAction('financeCashShifts');
  const cashShift = useCashShift(visible && canManageCash);

  const receipts: FunctionAction[] = [];
  if (onAllOrders) receipts.push({ label: 'Все заказы', icon: 'adminOrders', onPress: onAllOrders });
  if (onArchive) receipts.push({ label: 'Архив заказов', icon: 'adminJournal', onPress: onArchive });
  if (onPrintQueue) receipts.push({ label: 'Печать чека', icon: 'adminPrinter', onPress: onPrintQueue, disabled: !canWork });

  const cash: FunctionAction[] = [];
  if (canManageCash && cashShift.data?.enabled) {
    const current = cashShift.data.current;
    cash.push({ label: current ? 'Закрыть кассовую смену' : 'Открыть кассовую смену', icon: 'cash',
      onPress: () => onCashShift(current ? 'close' : 'open') });
    if (current) cash.push({ label: 'Операция с наличными', icon: 'cash', onPress: () => onCashShift('operation') });
  }

  const workspace: FunctionAction[] = [];
  if (onDelivery) workspace.push({ label: 'Новая доставка', icon: 'cart', onPress: onDelivery, disabled: !canWork });
  workspace.push(
    { label: 'Профиль', icon: 'adminStaff', onPress: onProfile },
    { label: 'Выйти', icon: 'logout', onPress: () => { void unregisterPushDevice(); disconnectSocket(); logout(); } },
  );

  const groups = [
    { label: 'Чеки', actions: receipts },
    { label: 'Касса', actions: cash },
    { label: 'Рабочее место', actions: workspace },
  ].filter(({ actions }) => actions.length > 0);
  const twoColumns = width >= 640;

  return (
    <BottomSheet visible={visible} onClose={onClose} title="Функции" presentation={width >= 768 ? 'dialog' : 'bottom'}
      hideHandle={width >= 768} panelStyle={width >= 768 ? { maxWidth: 768 } : undefined}>
      <SheetScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {groups.map(({ label, actions }) => (
          <View key={label} style={styles.group}>
            <Text style={styles.groupTitle} translate>{label}</Text>
            <View style={styles.grid}>
              {actions.map((action) => (
                <FastPressable key={action.label} accessibilityRole="button" disabled={action.disabled}
                  accessibilityState={{ disabled: !!action.disabled }}
                  onPress={() => { onClose(); action.onPress(); }}
                  style={[styles.action, twoColumns && styles.actionHalf, action.disabled && styles.disabled]}>
                  <View style={styles.iconBox}>
                    <PwaIcon name={action.icon} size={20} color={colors.primary} />
                  </View>
                  <Text style={styles.actionText} translate>{action.label}</Text>
                </FastPressable>
              ))}
            </View>
          </View>
        ))}
      </SheetScrollView>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  burger: {
    height: 40, minWidth: 40, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center',
    borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white,
  },
  content: { gap: 20, paddingVertical: spacing.sm },
  group: { gap: 10 },
  groupTitle: { paddingHorizontal: 4, fontSize: fontSize.sm, fontWeight: '600', color: colors.textSecondary },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  action: {
    width: '100%', minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background, padding: 10,
  },
  actionHalf: { width: '48.8%' },
  iconBox: {
    width: 36, height: 36, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.primarySoft,
  },
  actionText: { flexShrink: 1, fontSize: fontSize.sm, fontWeight: '500', color: colors.textPrimary },
  disabled: { opacity: 0.5 },
});
