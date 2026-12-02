import { isOffsite } from './orderRules';
import { RefreshControl, View, SafeAreaView } from '@/components/themed';
import React, { useMemo, useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import type { ViewStyle } from 'react-native';
import { Text } from '@/components/typography';
import Animated, {
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { useNavigation } from '@react-navigation/native';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { Button, Loading, PillTabs } from '@/components/ui';
import { popTiming } from '@/components/motion';
import { PwaIcon } from '@/components/PwaIcon';
import { colors, fontSize, radius, softShadow, spacing, waiterLayout, useThemedStyle } from '@/theme';
import { TABLE_STATUS } from '@/theme/status';
import { useAuth } from '@/store/auth';
import {
  useActiveOrders,
  useAvailableWaiters,
  useCloseTable,
  useHalls,
  useMoveTable,
  useTransferTable,
  type AvailableWaiter,
} from '@/services/api/waiter';
import { NEW_DELIVERY_CART, useCart } from '@/store/cart';
import { usePermissions } from '@/hooks/usePermissions';
import { useConnectionStatus } from '@/services/socket';
import { useNotifications } from '@/store/notifications';
import { apiError } from '@/lib/api';
import { tableGridLayout, tabletContentWidth } from '@/lib/layout';
import { FloorPlanCanvas } from '@/components/FloorPlanCanvas';
import { usePublicSettings } from '@/services/api/settings';
import { layoutFloorTables, tableLabel } from '@/utils/floorPlan';
import { useRadioVisibility } from '@/features/ptt/radioVisibility';
import type { Hall, TableItem, Order } from '@/types';
import { HallRowButton, WaiterTablesGrid } from './WaiterTablesGrid';
import { useCurrentShift } from '@/services/api/waiter';

type TableModal = 'close' | 'move' | 'transfer' | null;

/** «Выбор стола» with the table actions button (PWA Panel title + TableActionsMenu); also shown in the floor editor preview. */
export function TablesPanelTitle({ embedded = false, editable, onEdit }: { embedded?: boolean; editable: boolean; onEdit?: () => void }) {
  return <View style={[styles.titleRow, embedded && styles.embeddedTitleRow]}>
    <Text style={styles.panelTitle} translate>Выбор стола</Text>
    <View style={styles.actionsAnchor}>
      <FastPressable disabled={!editable || !onEdit} onPress={onEdit}
        style={[styles.editBtn, !editable && styles.editBtnDisabled]}>
        {/* PWA: text and icon stay text-secondary; disabled only adds opacity-40. */}
        <PwaIcon name="pencil" size={16} color={colors.textSecondary} />
        <Text style={styles.editBtnText} translate>Редактировать</Text>
      </FastPressable>
    </View>
  </View>;
}

export function TablesScreen({ embedded = false }: { embedded?: boolean } = {}) {
  const actionSurface = useThemedStyle(styles.tableActionsMenu);
  const navigation = useNavigation<any>();
  const user = useAuth((s) => s.user);
  const push = useNotifications((s) => s.push);
  const halls = useHalls();
  const settings = usePublicSettings();
  const ordersQ = useActiveOrders();
  const selectTable = useCart((s) => s.selectTable);
  const { canAction } = usePermissions();
  const connected = useConnectionStatus();
  const deliveryPending = useCart((s) => Boolean(s.pendingTables[NEW_DELIVERY_CART.id]));
  const { width } = useWindowDimensions();
  const wide = width >= 768;
  const trackShift = useAuth((s) => s.user?.permissions?.workShiftRequired !== false);
  const shiftQ = useCurrentShift(trackShift);
  const canWork = !trackShift || shiftQ.data?.status === 'active';
  const selectedTableId = useCart((s) => s.tableId);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [actionsRender, setActionsRender] = useState(false);
  const actionsProgress = useSharedValue(0);
  const [tableModal, setTableModal] = useState<TableModal>(null);

  const closeTable = useCloseTable();
  const moveTable = useMoveTable();
  const transferTable = useTransferTable();
  const waitersQ = useAvailableWaiters(tableModal === 'transfer');

  const ordersByTable = useMemo(() => {
    const m = new Map<string, Order>();
    for (const o of ordersQ.data ?? []) {
      if (!isOffsite(o.source) && !m.has(o.table.id)) m.set(o.table.id, o);
    }
    return m;
  }, [ordersQ.data]);

  const onTablePress = React.useCallback((tbl: TableItem, hall: Hall) => {
    const occupiedByOther = tbl.occupiedBy && tbl.occupiedBy.id !== user?.id;
    if (occupiedByOther) {
      push({
        message: `Этот стол занят другим официантом: ${tbl.occupiedBy?.name}`,
        type: 'error',
        at: new Date().toISOString(),
      });
      return;
    }
    const activeOrder = ordersByTable.get(tbl.id);
    // PWA WaiterApp: picking a table opens the menu, where the radio is hidden (also for the same table again).
    useRadioVisibility.setState({ tabletMenuOpen: true });
    selectTable(
      { id: tbl.id, number: tbl.number, name: tbl.name, hallName: hall.name },
      activeOrder?.id ?? null,
    );
    if (embedded) return;
    if (activeOrder) {
      navigation.navigate('Orders', { screen: 'OrderDetail', params: { orderId: activeOrder.id } });
    } else {
      navigation.navigate('Menu');
    }
  }, [embedded, navigation, ordersByTable, push, selectTable, user?.id]);

  const selectedTable = useMemo(
    () => (halls.data ?? []).flatMap((h) => h.tables).find((tbl) => tbl.id === selectedTableId) ?? null,
    [halls.data, selectedTableId],
  );
  const selectedOrder = selectedTableId ? ordersByTable.get(selectedTableId) ?? null : null;

  const openTableAction = (modal: TableModal) => {
    setActionsOpen(false);
    setActionsRender(false);
    actionsProgress.value = 0;
    if (!selectedTable) {
      push({ message: 'Сначала выберите стол', type: 'error', at: new Date().toISOString() });
      return;
    }
    setTableModal(modal);
  };

  React.useEffect(() => {
    if (actionsOpen) {
      setActionsRender(true);
      actionsProgress.value = 0;
      actionsProgress.value = withTiming(1, {
        duration: popTiming.enterMs,
        easing: popTiming.easing,
      });
      return;
    }
    actionsProgress.value = withTiming(
      0,
      {
        duration: popTiming.exitMs,
        easing: popTiming.easing,
      },
      (finished) => {
        if (finished) runOnJS(setActionsRender)(false);
      },
    );
  }, [actionsOpen, actionsProgress]);

  const actionsMenuStyle = useAnimatedStyle(() => ({
    opacity: actionsProgress.value,
    transform: [
      { translateY: interpolate(actionsProgress.value, [0, 1], [-6, 0]) },
      { scale: interpolate(actionsProgress.value, [0, 1], [0.98, 1]) },
    ],
  }));

  const doCloseTable = () => {
    if (!selectedTable) return;
    closeTable.mutate(selectedTable.id, {
      onSuccess: () => {
        push({ message: 'Стол успешно закрыт', type: 'success', at: new Date().toISOString() });
        setTableModal(null);
      },
      onError: (e: unknown) => push({ message: apiError(e), type: 'error', at: new Date().toISOString() }),
    });
  };

  const doMoveTable = (targetTableId: string) => {
    if (!selectedTable) return;
    moveTable.mutate(
      { tableId: selectedTable.id, targetTableId },
      {
        onSuccess: (updated) => {
          selectTable(
            { id: updated.table.id, number: updated.table.number, name: updated.table.name, hallName: updated.table.hall?.name },
            updated.id,
          );
          const target = (halls.data ?? []).flatMap((hall) => hall.tables).find((table) => table.id === updated.table.id);
          push({ message: `Заказ перенесён на стол ${target?.name ? `«${target.name}»` : `№${updated.table.number}`}`, type: 'success', at: new Date().toISOString() });
          setTableModal(null);
        },
        onError: (e: unknown) => push({ message: apiError(e), type: 'error', at: new Date().toISOString() }),
      },
    );
  };

  const doTransferTable = (waiter: AvailableWaiter) => {
    if (!selectedTable) return;
    transferTable.mutate(
      { tableId: selectedTable.id, waiterId: waiter.id },
      {
        onSuccess: () => {
          push({ message: `Стол передан официанту ${waiter.name}`, type: 'success', at: new Date().toISOString() });
          setTableModal(null);
        },
        onError: (e: unknown) => push({ message: apiError(e), type: 'error', at: new Date().toISOString() }),
      },
    );
  };

  return (
    <SafeAreaView style={styles.safe} edges={[]}>
      {/* PWA Panel: p-2 on tablets, xl:p-3 (12) from 1280 px in the terminal's three-column layout. */}
      <View style={[styles.panel, { paddingTop: embedded ? 8 : 10 }, embedded && width >= tabletContentWidth && styles.panelWide]}>
        <TablesPanelTitle embedded={embedded} editable={!!selectedTable} onEdit={() => setActionsOpen((v) => !v)} />

        <WaiterTablesGrid
          halls={halls.data ?? []}
          selectedTableId={selectedTableId}
          onSelect={onTablePress}
          useMap={settings.data?.useFloorPlan}
          loading={halls.isLoading}
          refreshing={halls.isFetching}
          onRefresh={() => void halls.refetch()}
          trailingAction={canAction('createDeliveryOrders') && !wide ? (
            <HallRowButton title="Доставка" disabled={!canWork || !connected || deliveryPending} onPress={() => {
              selectTable(NEW_DELIVERY_CART);
              navigation.navigate('Menu');
            }} />
          ) : undefined}
        />
      </View>

      {actionsRender ? (
        <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
          <FastPressable style={StyleSheet.absoluteFill} onPress={() => setActionsOpen(false)} />
          <Animated.View
            style={[
              actionSurface,
              actionsMenuStyle,
            ]}
          >
            <FastPressable onPress={() => openTableAction('close')} style={styles.tableActionItem}>
              <PwaIcon name="close" size={16} color={colors.textLight} />
              <Text style={styles.tableActionText} translate>Закрыть стол</Text>
            </FastPressable>
            <FastPressable onPress={() => openTableAction('move')} style={styles.tableActionItem}>
              <PwaIcon name="move" size={16} color={colors.textLight} />
              <Text style={styles.tableActionText} translate>Перенести стол</Text>
            </FastPressable>
            <FastPressable onPress={() => openTableAction('transfer')} style={styles.tableActionItem}>
              <PwaIcon name="transfer" size={16} color={colors.textLight} />
              <Text style={styles.tableActionText} translate>Передать стол</Text>
            </FastPressable>
          </Animated.View>
        </View>
      ) : null}

      <CloseTableSheet
        visible={tableModal === 'close'}
        table={selectedTable}
        hasActiveOrder={!!selectedOrder}
        pending={closeTable.isPending}
        onConfirm={doCloseTable}
        onClose={() => setTableModal(null)}
      />
      <MoveTableSheet
        visible={tableModal === 'move'}
        halls={halls.data ?? []}
        currentTableId={selectedTable?.id ?? null}
        pending={moveTable.isPending}
        onConfirm={doMoveTable}
        onClose={() => setTableModal(null)}
      />
      <TransferTableSheet
        visible={tableModal === 'transfer'}
        waiters={waitersQ.data ?? []}
        loading={waitersQ.isLoading}
        excludeWaiterId={user?.id ?? null}
        pending={transferTable.isPending}
        onConfirm={doTransferTable}
        onClose={() => setTableModal(null)}
      />
    </SafeAreaView>
  );
}

function CloseTableSheet({
  visible,
  table,
  hasActiveOrder,
  pending,
  onConfirm,
  onClose,
}: {
  visible: boolean;
  table: TableItem | null;
  hasActiveOrder: boolean;
  pending: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <BottomSheet modal={448}
      visible={visible}
      onClose={onClose}
      title="Закрыть стол?"
      footer={
        hasActiveOrder ? (
          <Button title="Понятно" variant="secondary" onPress={onClose} />
        ) : (
          <View style={styles.sheetActions}>
            <Button title="Отмена" variant="secondary" onPress={onClose} style={{ flex: 1 }} />
            <Button title="Закрыть стол" fontWeight="600" onPress={onConfirm} loading={pending} disabled={!table} style={{ flex: 1 }} />
          </View>
        )
      }
    >
      <Text style={styles.sheetText} translate>
        {hasActiveOrder
          ? 'У этого стола есть активный заказ. Завершите или оплатите заказ перед закрытием стола.'
          : <>
            {/* PWA TableActions: only the fixed phrase is translated, the name or number is appended as is. */}
            <Text translate>Вы действительно хотите закрыть стол</Text>
            {` ${table?.name ? `«${table.name}»` : `№${table?.number ?? ''}`}?`}
          </>}
      </Text>
    </BottomSheet>
  );
}

function MoveTableSheet({
  visible,
  halls,
  currentTableId,
  pending,
  onConfirm,
  onClose,
}: {
  visible: boolean;
  halls: { id: string; name: string; tables: TableItem[] }[];
  currentTableId: string | null;
  pending: boolean;
  onConfirm: (targetTableId: string) => void;
  onClose: () => void;
}) {
  const [target, setTarget] = React.useState<string | null>(null);
  const { width: windowWidth } = useWindowDimensions();
  const columns = windowWidth >= 640 ? 5 : 4;
  const [gridWidth, setGridWidth] = React.useState(0);
  const tableWidth = Math.max(0, ((gridWidth || Math.min(windowWidth, 448) - 32) - spacing.sm * (columns - 1)) / columns);
  React.useEffect(() => setTarget(null), [visible]);
  const groups = halls
    .map((hall) => ({
      name: hall.name,
      tables: hall.tables.filter((tbl) => tbl.status === 'free' && tbl.id !== currentTableId),
    }))
    .filter((group) => group.tables.length > 0);

  return (
    <BottomSheet modal={448}
      visible={visible}
      onClose={onClose}
      title="Перенести стол"
      footer={
        <View style={styles.sheetActions}>
          <Button title="Отмена" variant="secondary" onPress={onClose} style={{ flex: 1 }} />
          <Button
            title="Перенести"
            fontWeight="600"
            onPress={() => target && onConfirm(target)}
            loading={pending}
            disabled={!target}
            style={{ flex: 1 }}
          />
        </View>
      }
    >
      <Text style={styles.sheetHint} translate>Выберите стол, на который нужно перенести заказ</Text>
      {groups.length === 0 ? (
        <Text style={styles.emptySheetText} translate>Нет доступных столов для переноса</Text>
      ) : (
        <SheetScrollView style={{ flexShrink: 1, minHeight: 0 }} contentContainerStyle={styles.sheetSections} showsVerticalScrollIndicator={false}>
          {groups.map((group) => (
            <View key={group.name}>
              <Text style={styles.sheetSectionTitle}>{group.name}</Text>
              <View style={styles.pickGrid} onLayout={(event) => setGridWidth(event.nativeEvent.layout.width)}>
                {group.tables.map((tbl) => (
                  <FastPressable
                    key={tbl.id}
                    onPress={() => setTarget(tbl.id)}
                    style={[styles.pickTable, { width: tableWidth }, target === tbl.id && styles.pickTableSelected]}
                  >
                    <Text numberOfLines={1} style={[styles.pickTableText, target === tbl.id && styles.pickTableTextSelected]}>{tbl.name || tbl.number}</Text>
                  </FastPressable>
                ))}
              </View>
            </View>
          ))}
        </SheetScrollView>
      )}
    </BottomSheet>
  );
}

function TransferTableSheet({
  visible,
  waiters,
  loading,
  excludeWaiterId,
  pending,
  onConfirm,
  onClose,
}: {
  visible: boolean;
  waiters: AvailableWaiter[];
  loading: boolean;
  excludeWaiterId: string | null;
  pending: boolean;
  onConfirm: (waiter: AvailableWaiter) => void;
  onClose: () => void;
}) {
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  React.useEffect(() => setSelectedId(null), [visible]);
  const list = waiters.filter((waiter) => waiter.id !== excludeWaiterId);
  const selected = list.find((waiter) => waiter.id === selectedId) ?? null;

  return (
    <BottomSheet modal={448}
      visible={visible}
      onClose={onClose}
      title="Передать стол"
      footer={
        <View style={styles.sheetActions}>
          <Button title="Отмена" variant="secondary" onPress={onClose} style={{ flex: 1 }} />
          <Button
            title="Передать"
            fontWeight="600"
            onPress={() => selected && onConfirm(selected)}
            loading={pending}
            disabled={!selected}
            style={{ flex: 1 }}
          />
        </View>
      }
    >
      <Text style={styles.sheetHint} translate>Выберите официанта, которому нужно передать стол</Text>
      {loading ? (
        <Loading />
      ) : list.length === 0 ? (
        <Text style={styles.emptySheetText} translate>Нет доступных официантов для передачи</Text>
      ) : (
        <SheetScrollView style={{ flexShrink: 1, minHeight: 0 }} contentContainerStyle={styles.waiterList} showsVerticalScrollIndicator={false}>
          {list.map((waiter) => (
            <FastPressable
              key={waiter.id}
              onPress={() => setSelectedId(waiter.id)}
              style={[styles.waiterPick, selectedId === waiter.id && styles.waiterPickSelected]}
            >
              <View style={styles.waiterAvatar}>
                <Text style={styles.waiterAvatarText}>{waiter.name[0]}</Text>
              </View>
              <Text style={styles.waiterName}>{waiter.name}</Text>
            </FastPressable>
          ))}
        </SheetScrollView>
      )}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.white },
  // PWA mobile: main px-1 pt-0.5 + Panel px-1 py-2, title row mb-3.
  panel: { flex: 1, paddingHorizontal: spacing.sm, paddingBottom: spacing.sm },
  panelWide: { paddingTop: 12, paddingHorizontal: 12, paddingBottom: 12 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  embeddedTitleRow: { flexWrap: 'wrap', gap: spacing.sm },
  hallTabs: { marginBottom: spacing.md },
  deliveryButton: { alignSelf: 'flex-start', marginBottom: spacing.sm },
  panelTitle: { fontSize: fontSize.lg, fontWeight: '600', color: colors.textPrimary },
  actionsAnchor: { position: 'relative', zIndex: 30 },
  editBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  editBtnDisabled: { opacity: 0.4 },
  editBtnText: { fontSize: 12, color: colors.textSecondary, fontWeight: '500' },
  tableActionsMenu: {
    position: 'absolute',
    right: spacing.sm,
    top: 46,
    width: 192,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.white,
    paddingVertical: 4,
    overflow: 'hidden',
    zIndex: 50,
    ...softShadow,
  },
  tableActionItem: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  tableActionText: { fontSize: fontSize.sm, color: colors.textSecondary },

  tableList: { flex: 1, minHeight: 0 },
  grid: { flexGrow: 1 },
  tableGrid: { alignSelf: 'center' },
  tableRow: { flexDirection: 'row' },
  table: {
    borderRadius: waiterLayout.tableCardRadius,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tableSelected: { backgroundColor: 'rgba(0,91,255,0.90)', borderColor: 'rgba(0,91,255,0.90)' },
  dot: { position: 'absolute', right: 8, top: 8, width: 10, height: 10, borderRadius: 5 },
  dotRoomy: { right: 16, top: 16, width: 16, height: 16, borderRadius: 8 },
  mapDot: { right: 5, top: 5, width: 7, height: 7 },
  tableNumber: { fontWeight: '500', color: colors.textPrimary, textAlign: 'center', paddingHorizontal: 4 },

  legend: {
    marginTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    flexGrow: 0,
  },
  legendContent: { gap: spacing.md, paddingTop: spacing.sm, paddingBottom: spacing.xs },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendText: { fontSize: 11, color: colors.textMuted },
  sheetText: { fontSize: 14, color: colors.textSecondary, lineHeight: 20 },
  sheetHint: { fontSize: 14, color: colors.textMuted, marginBottom: spacing.md, lineHeight: 20 },
  sheetActions: { flexDirection: 'row', gap: spacing.sm, paddingBottom: spacing.sm },
  sheetSections: { gap: spacing.md },
  sheetSectionTitle: { fontSize: 12, fontWeight: '500', color: colors.textMuted, marginBottom: 6 },
  pickGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  pickTable: {
    height: 60,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickTableSelected: { borderColor: 'rgba(0,91,255,0.90)', backgroundColor: 'rgba(0,91,255,0.90)' },
  pickTableText: { maxWidth: '100%', paddingHorizontal: 4, fontSize: fontSize.base, fontWeight: '500', color: colors.textPrimary },
  pickTableTextSelected: { color: colors.white },
  emptySheetText: { paddingVertical: spacing.xxl, textAlign: 'center', fontSize: fontSize.sm, color: colors.textMuted },
  waiterList: { gap: spacing.sm },
  waiterPick: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: spacing.md,
  },
  waiterPickSelected: { borderColor: colors.primary, backgroundColor: colors.primaryFaint },
  waiterAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  waiterAvatarText: { fontSize: 14, fontWeight: '600', color: colors.primary },
  waiterName: { fontSize: fontSize.base, fontWeight: '500', color: colors.textPrimary },
});
