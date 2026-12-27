import React from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon, type PwaIconName } from '@/components/PwaIcon';
import { View } from '@/components/themed';
import { Alert, Text } from '@/components/typography';
import { cashRegisterName, useCashShift } from '@/features/cash-shifts/CashShiftControls';
import { usePermissions } from '@/hooks/usePermissions';
import { useAuth } from '@/store/auth';
import { useTerminalLock } from '@/store/terminalLock';
import type { TerminalWarehouseView } from '@/store/terminal';
import { canOpenWorkspace, workspacePermissions } from '@/lib/workspaces';
import { warehouseNavigation } from '@/navigation/adminWorkspaceNavigation';
import type { AuthUser } from '@/types';
import { colors, fontSize, radius, spacing } from '@/theme';
import { useT } from '@/lib/i18n';
import { usePosPalette } from '@/theme/pos';
import { leaveTerminal, lockTerminal } from './lockTerminal';
import { OFFICE_GROUP_LABEL, useOfficeActions } from './officeActions';
import { PosBadge, PosDialog, Tile, TileGrid, tileText } from './pos/PosParts';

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

type FunctionAction = { key?: string; label: string; icon: PwaIconName; disabled?: boolean; count?: number; onPress: () => void };

/** Меню терминала с переходами в складские разделы админки. На широкой кассе — плитками в её цветах (PWA `pos`). */
export function TerminalFunctions({ visible, onClose, onArchive, onAllOrders, onPrintQueue, printRequests, onReport, onAutoLock, canWork, onCashShift, onWarehouse, onDelivery, onProfile }: {
  visible: boolean;
  onClose: () => void;
  onArchive?: () => void;
  onAllOrders?: () => void;
  onPrintQueue?: () => void;
  /** How many waiters' requests wait for the cashier in «Печать чека». */
  printRequests?: number;
  /** The cashier's report for a period. */
  onReport?: () => void;
  /** The register's own lock after a time without a touch; the wide cash desk only, with its theme beside it. */
  onAutoLock?: () => void;
  canWork: boolean;
  onCashShift: (editor: CashShiftEditor) => void;
  onWarehouse: (view: TerminalWarehouseView) => void;
  onDelivery?: () => void;
  onProfile: () => void;
}) {
  const { width } = useWindowDimensions();
  const user = useAuth((state) => state.user);
  const { canAction } = usePermissions();
  const canManageCash = canAction('financeCashShifts');
  const cashShift = useCashShift(visible && canManageCash);
  const queryClient = useQueryClient();
  const t = useT();
  const pos = usePosPalette();
  const office = useOfficeActions();
  const autoLockMinutes = useTerminalLock((state) => state.autoLockMinutes);
  const lightTheme = useTerminalLock((state) => state.lightTheme);

  const receipts: FunctionAction[] = [];
  if (onAllOrders) receipts.push({ label: 'Все заказы', icon: 'adminOrders', onPress: onAllOrders });
  if (onArchive) receipts.push({ label: 'Архив заказов', icon: 'adminJournal', onPress: onArchive });
  if (onPrintQueue) receipts.push({ label: 'Печать чека', icon: 'adminPrinter', onPress: onPrintQueue, disabled: !canWork, count: printRequests });

  const cash: FunctionAction[] = [];
  if (onReport) cash.push({ label: 'Отчёт за период', icon: 'adminStats', onPress: onReport });
  if (canManageCash && cashShift.data?.enabled) {
    const current = cashShift.data.current;
    cash.push({ label: current ? 'Закрыть кассовую смену' : 'Открыть кассовую смену', icon: 'cash',
      onPress: () => onCashShift(current ? 'close' : 'open') });
    if (current) cash.push({ label: 'Операция с наличными', icon: 'cash', onPress: () => onCashShift('operation') });
  }

  if (onAutoLock) cash.push(
    { key: 'autoLock', label: `${t('Автоблокировка')}: ${autoLockMinutes ? `${autoLockMinutes} ${t('мин')}` : t('выключена')}`, icon: 'clock', onPress: onAutoLock },
    { key: 'theme', label: lightTheme ? 'Тема: светлая' : 'Тема: тёмная', icon: 'adminSettings', onPress: () => useTerminalLock.getState().setLightTheme(!lightTheme) },
  );

  // With several tills the device picks the one it stands at: its sales, refunds and cash shift go there from now on.
  const registers = cashShift.data?.registers ?? [];
  const tills: FunctionAction[] = registers.length > 1 ? registers.map(({ id, number, name }) => ({
    key: id,
    label: (id === cashShift.data?.register?.id ? '✓ ' : '') + name,
    icon: 'cash',
    onPress: () => {
      useTerminalLock.getState().setRegister({ id, number, name });
      void queryClient.invalidateQueries();
    },
  })) : [];

  const warehouse: FunctionAction[] = terminalWarehouseLinks(user)
    .map(({ key, label }) => ({ label, icon: 'adminWarehouse', onPress: () => onWarehouse(key) }));

  const workspace: FunctionAction[] = [];
  if (onDelivery) workspace.push({ label: 'Новая доставка', icon: 'cart', onPress: onDelivery, disabled: !canWork });
  workspace.push(
    { label: 'Профиль', icon: 'adminStaff', onPress: onProfile },
    // The wide cash desk has its lock on the board. PWA lockRegister: the PIN screen takes over; offline or on an
    // older server only the plain exit is left.
    ...(pos ? [] : [{ label: 'Заблокировать кассу', icon: 'lock' as const, onPress: () => {
      lockTerminal().catch(() => Alert.alert('Выйти из кассы?',
        'Касса закроется до следующего входа. Рабочая и кассовая смены останутся открытыми, черновики заказов сохранятся.',
        [{ text: 'Отмена', style: 'cancel' }, { text: 'Выйти', onPress: leaveTerminal }]));
    } }]),
    // PWA leaveTerminal: the plain exit, the next entry is by phone and password (the picked till stays).
    { label: 'Выйти', icon: 'logout', onPress: leaveTerminal },
  );

  const groups = ([
    { label: 'Чеки', actions: receipts },
    // With several tills the group names the one this device works at.
    { label: 'Касса', actions: cash, suffix: cashRegisterName(cashShift.data) },
    { label: 'Эта касса', actions: tills },
    { label: 'Склад', actions: warehouse },
    { label: OFFICE_GROUP_LABEL, actions: office.map(({ key, label, icon, open }) => ({ key, label, icon, onPress: open })) },
    { label: 'Рабочее место', actions: workspace },
  ] as { label: string; actions: FunctionAction[]; suffix?: string | null }[]).filter(({ actions }) => actions.length > 0);
  const twoColumns = width >= 640;

  if (pos) {
    return (
      <PosDialog title="Функции" visible={visible} onClose={onClose} width={768}>
        <View style={styles.tileGroups}>
          {groups.map(({ label, actions, suffix }) => (
            <View key={label} style={styles.tileGroup}>
              <Text style={[styles.tileGroupTitle, { color: pos.muted }]}><Text translate>{label}</Text>{suffix ? ' · ' + suffix : ''}</Text>
              <TileGrid>
                {actions.map((action) => (
                  <Tile key={action.key ?? action.label} square minHeight={92} disabled={action.disabled} style={[styles.tile, !!action.count && styles.tileCounted]}
                    onPress={() => { onClose(); action.onPress(); }}>
                    {(ink) => <><PwaIcon name={action.icon} size={24} color={ink} />
                      <Text translate numberOfLines={2} style={tileText(ink)}>{action.label}</Text>
                      <PosBadge count={action.count} label={t('Заявки на печать')} /></>}
                  </Tile>
                ))}
              </TileGrid>
            </View>
          ))}
        </View>
      </PosDialog>
    );
  }

  return (
    <BottomSheet visible={visible} onClose={onClose} title="Функции" presentation={width >= 768 ? 'dialog' : 'bottom'}
      hideHandle={width >= 768} panelStyle={width >= 768 ? { maxWidth: 768 } : undefined}>
      <SheetScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {groups.map(({ label, actions, suffix }) => (
          <View key={label} style={styles.group}>
            <Text style={styles.groupTitle}><Text translate>{label}</Text>{suffix ? ' · ' + suffix : ''}</Text>
            <View style={styles.grid}>
              {actions.map((action) => (
                <FastPressable key={action.key ?? action.label} accessibilityRole="button" disabled={action.disabled}
                  accessibilityState={{ disabled: !!action.disabled }}
                  onPress={() => { onClose(); action.onPress(); }}
                  style={[styles.action, twoColumns && styles.actionHalf, action.disabled && styles.disabled]}>
                  <View style={styles.iconBox}>
                    <PwaIcon name={action.icon} size={20} color={colors.primary} />
                  </View>
                  <Text style={styles.actionText}>{t(action.label)}{action.count ? ` · ${action.count}` : ''}</Text>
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
  tileGroups: { gap: 16, paddingVertical: spacing.sm },
  tileGroup: { gap: spacing.sm },
  tileGroupTitle: { fontSize: 14, fontWeight: '500' },
  tile: { flexDirection: 'column' },
  tileCounted: { gap: 4 },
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
