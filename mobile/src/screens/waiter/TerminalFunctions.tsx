import React from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon, type PwaIconName } from '@/components/PwaIcon';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { cashRegisterName, useCashShift } from '@/features/cash-shifts/CashShiftControls';
import { cashShiftKey } from '@/features/finance/api';
import { usePermissions } from '@/hooks/usePermissions';
import { disconnectSocket } from '@/services/socket';
import { unregisterPushDevice } from '@/services/push';
import { useAuth } from '@/store/auth';
import { useTerminalLock } from '@/store/terminalLock';
import type { TerminalWarehouseView } from '@/store/terminal';
import { canOpenWorkspace, workspacePermissions } from '@/lib/workspaces';
import { warehouseNavigation } from '@/navigation/adminWorkspaceNavigation';
import type { AuthUser } from '@/types';
import { colors, fontSize, radius, spacing } from '@/theme';

export type CashShiftEditor = 'open' | 'close' | 'operation';

function terminalWarehouseLinks(user: AuthUser | null) {
  if (!user || !canOpenWorkspace(user, 'admin')) return [];
  const admin = workspacePermissions(user, 'admin');
  const owner = user.role === 'OWNER';
  if (!owner && !admin.sections.warehouse) return [];
  const readOnly = !owner && admin.readOnlySections?.includes('warehouse');
  return warehouseNavigation((action) => owner || admin.actions[action], 0, undefined, readOnly)
    .filter((entry): entry is { section: 'warehouse'; key: TerminalWarehouseView; label: string } =>
      entry.key === 'supplies' || entry.key === 'inventory');
}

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

/** Меню терминала с переходами в складские разделы админки. */
export function TerminalFunctions({ visible, onClose, onArchive, onAllOrders, onPrintQueue, onReport, canWork, onCashShift, onWarehouse, onDelivery, onProfile }: {
  visible: boolean;
  onClose: () => void;
  onArchive?: () => void;
  onAllOrders?: () => void;
  onPrintQueue?: () => void;
  /** The cashier's report for a period. */
  onReport?: () => void;
  canWork: boolean;
  onCashShift: (editor: CashShiftEditor) => void;
  onWarehouse: (view: TerminalWarehouseView) => void;
  onDelivery?: () => void;
  onProfile: () => void;
}) {
  const { width } = useWindowDimensions();
  const logout = useAuth((state) => state.logout);
  const user = useAuth((state) => state.user);
  const { canAction } = usePermissions();
  const canManageCash = canAction('financeCashShifts');
  const cashShift = useCashShift(visible && canManageCash);
  const queryClient = useQueryClient();
  // With two tills or more the device picks the one it works at: its payments and cash shift go there.
  const registers = (cashShift.data?.registers?.length ?? 0) > 1 ? cashShift.data!.registers! : [];
  const registerId = cashShift.data?.register?.id;
  const pickRegister = (register: { id: string; number: number; name: string }) => {
    if (register.id === registerId) return;
    useTerminalLock.getState().setRegister({ id: register.id, number: register.number, name: register.name });
    void queryClient.invalidateQueries({ queryKey: cashShiftKey });
  };

  const receipts: FunctionAction[] = [];
  if (onAllOrders) receipts.push({ label: 'Все заказы', icon: 'adminOrders', onPress: onAllOrders });
  if (onArchive) receipts.push({ label: 'Архив заказов', icon: 'adminJournal', onPress: onArchive });
  if (onPrintQueue) receipts.push({ label: 'Печать чека', icon: 'adminPrinter', onPress: onPrintQueue, disabled: !canWork });

  const cash: FunctionAction[] = [];
  if (onReport) cash.push({ label: 'Отчёт за период', icon: 'adminStats', onPress: onReport });
  if (canManageCash && cashShift.data?.enabled) {
    const current = cashShift.data.current;
    cash.push({ label: current ? 'Закрыть кассовую смену' : 'Открыть кассовую смену', icon: 'cash',
      onPress: () => onCashShift(current ? 'close' : 'open') });
    if (current) cash.push({ label: 'Операция с наличными', icon: 'cash', onPress: () => onCashShift('operation') });
  }

  const warehouse: FunctionAction[] = terminalWarehouseLinks(user)
    .map(({ key, label }) => ({ label, icon: 'adminWarehouse', onPress: () => onWarehouse(key) }));

  const workspace: FunctionAction[] = [];
  if (onDelivery) workspace.push({ label: 'Новая доставка', icon: 'cart', onPress: onDelivery, disabled: !canWork });
  workspace.push(
    { label: 'Профиль', icon: 'adminStaff', onPress: onProfile },
    // PWA leaveTerminal: the plain exit, the next entry is by phone and password (the picked till stays).
    { label: 'Выйти', icon: 'logout', onPress: () => {
      useTerminalLock.getState().clearDevice();
      void unregisterPushDevice(); disconnectSocket(); logout();
    } },
  );

  const groups = [
    { label: 'Чеки', actions: receipts },
    // With several tills the group names the one this device works at and lets it pick another.
    { label: 'Касса', actions: cash, suffix: cashRegisterName(cashShift.data), registers },
    { label: 'Склад', actions: warehouse },
    { label: 'Рабочее место', actions: workspace },
  ].filter(({ actions, registers: tiles }) => actions.length > 0 || (tiles?.length ?? 0) > 0);
  const twoColumns = width >= 640;

  return (
    <BottomSheet visible={visible} onClose={onClose} title="Функции" presentation={width >= 768 ? 'dialog' : 'bottom'}
      hideHandle={width >= 768} panelStyle={width >= 768 ? { maxWidth: 768 } : undefined}>
      <SheetScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {groups.map(({ label, actions, suffix, registers: tiles }) => (
          <View key={label} style={styles.group}>
            <Text style={styles.groupTitle}><Text translate>{label}</Text>{suffix ? ' · ' + suffix : ''}</Text>
            {tiles?.length ? (
              <View style={styles.registers} accessibilityRole="radiogroup">
                {tiles.map((register) => {
                  const selected = register.id === registerId;
                  return (
                    <FastPressable key={register.id} accessibilityRole="radio" accessibilityState={{ selected }}
                      accessibilityLabel={register.name} onPress={() => pickRegister(register)}
                      style={[styles.register, selected && styles.registerSelected]}>
                      <Text style={[styles.registerText, selected && styles.registerTextSelected]} numberOfLines={1}>
                        {register.name}
                      </Text>
                    </FastPressable>
                  );
                })}
              </View>
            ) : null}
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
  registers: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  register: {
    minHeight: 44, minWidth: 96, flexGrow: 1, flexBasis: '30%', alignItems: 'center', justifyContent: 'center',
    borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background, paddingHorizontal: 12,
  },
  registerSelected: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  registerText: { fontSize: fontSize.sm, fontWeight: '600', color: colors.textPrimary },
  registerTextSelected: { color: colors.primary },
  iconBox: {
    width: 36, height: 36, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.primarySoft,
  },
  actionText: { flexShrink: 1, fontSize: fontSize.sm, fontWeight: '500', color: colors.textPrimary },
  disabled: { opacity: 0.5 },
});
