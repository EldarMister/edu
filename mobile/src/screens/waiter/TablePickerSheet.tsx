import { isOffsite } from './orderRules';
import { ScrollView, View } from '@/components/themed';
import React from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { Text } from '@/components/typography';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { Button } from '@/components/ui';
import { colors, fontSize, radius, spacing, waiterLayout } from '@/theme';
import { TABLE_STATUS, waiterTableStatus } from '@/theme/status';
import { useActiveOrders, useHalls } from '@/services/api/waiter';
import { usePublicSettings } from '@/services/api/settings';
import { useAuth } from '@/store/auth';
import { useSeesAllOrders } from '@/hooks/useTerminalRoles';
import { useCart } from '@/store/cart';
import { useNotifications } from '@/store/notifications';
import type { TableItem } from '@/types';
import { WaiterTablesGrid } from './WaiterTablesGrid';

/** Смена стола на экране меню — карта зала или список столов по залам (как в PWA TableSelectModal). */
export function TablePickerSheet({ visible, onClose, newOrderOnly = false }: { visible: boolean; onClose: () => void; newOrderOnly?: boolean }) {
  const halls = useHalls();
  const useMap = usePublicSettings().data?.useFloorPlan ?? false;
  // PWA: a hall drawn as a map shows the tables grid with its map; the map scrolls in a dialog.
  const hasMap = (halls.data ?? []).some((hall) => hall.useFloorPlan ?? useMap);
  const orders = useActiveOrders();
  const user = useAuth((s) => s.user);
  // The till's cashier works on every table, whoever serves it.
  const seesAllOrders = useSeesAllOrders();
  const push = useNotifications((s) => s.push);
  const selectTable = useCart((s) => s.selectTable);
  const moveDraftTo = useCart((s) => s.moveDraftTo);
  const currentTableId = useCart((s) => s.tableId);
  const lines = useCart((s) => s.lines);
  const [pending, setPending] = React.useState<{ table: TableItem; hallName: string } | null>(null);
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const columns = windowWidth >= 640 ? 5 : 4;
  const [gridWidth, setGridWidth] = React.useState(0);
  const tableWidth = Math.max(0, ((gridWidth || Math.min(windowWidth, 448) - 32) - spacing.sm * (columns - 1)) / columns);

  const ordersByTable = React.useMemo(() => {
    const m = new Map<string, string>();
    for (const order of orders.data ?? []) {
      if (!isOffsite(order.source) && !m.has(order.table.id)) m.set(order.table.id, order.id);
    }
    return m;
  }, [orders.data]);

  const close = () => {
    setPending(null);
    onClose();
  };

  const apply = (tbl: TableItem, hallName: string, preserveDraft = false) => {
    const table = { id: tbl.id, number: tbl.number, name: tbl.name, hallName };
    const activeOrderId = ordersByTable.get(tbl.id) ?? null;
    if (preserveDraft) moveDraftTo(table, activeOrderId);
    else selectTable(table, activeOrderId);
    close();
  };

  const pick = (tbl: TableItem, hallName: string) => {
    if (tbl.id === currentTableId) {
      close();
      return;
    }
    if (tbl.occupiedBy && tbl.occupiedBy.id !== user?.id && !seesAllOrders) {
      push({
        message: `Этот стол занят другим официантом: ${tbl.occupiedBy?.name}`,
        type: 'error',
        at: new Date().toISOString(),
      });
      return;
    }
    if (newOrderOnly) {
      if (tbl.status !== 'free' || ordersByTable.has(tbl.id) || useCart.getState().carts[tbl.id]?.lines.length) {
        push({ message: 'Выберите свободный стол без другого черновика', type: 'error', at: new Date().toISOString() });
        return;
      }
      apply(tbl, hallName, true);
      return;
    }
    // An order edit is not a draft to move: switching tables keeps the edit with its table.
    if (lines.length > 0 && !useCart.getState().editingOrderId) {
      setPending({ table: tbl, hallName });
    } else {
      apply(tbl, hallName);
    }
  };

  return (
    <BottomSheet modal={hasMap ? 672 : 448}
      visible={visible}
      onClose={close}
      title="Выбор стола"
      footer={
        pending ? (
          <View style={styles.confirmFooter}>
            <Text style={styles.confirmTitle} translate>Сменить стол?</Text>
            <Text style={styles.confirmText} translate>
              В корзине уже есть блюда. Перенести корзину на другой стол?
            </Text>
            <View style={styles.confirmActions}>
              <Button title="Отмена" variant="secondary" onPress={() => setPending(null)} style={{ flex: 1 }} />
              <Button title="Перенести" onPress={() => apply(pending.table, pending.hallName, true)} style={{ flex: 1 }} />
            </View>
          </View>
        ) : undefined
      }
    >
      {hasMap ? <View style={{ height: Math.round(windowHeight * 0.62) }}>
        <WaiterTablesGrid halls={halls.data ?? []} selectedTableId={currentTableId} useMap={useMap}
          onSelect={(tbl, hall) => pick(tbl, hall.name)} />
      </View> : <SheetScrollView showsVerticalScrollIndicator={false}>
        {(halls.data ?? []).filter((hall) => hall.tables.length > 0).map((hall) => (
          <View key={hall.id} style={styles.section}>
            <Text style={styles.hallName}>{hall.name}</Text>
            <View style={styles.grid} onLayout={(event) => setGridWidth(event.nativeEvent.layout.width)}>
              {hall.tables.map((tbl) => {
                const selected = tbl.id === currentTableId;
                const meta = TABLE_STATUS[waiterTableStatus(tbl, user?.role === 'WAITER' ? user.id : null)];
                return (
                  <FastPressable
                    key={tbl.id}
                    onPress={() => pick(tbl, hall.name)}
                    style={[styles.table, { width: tableWidth }, selected && styles.tableSelected]}
                  >
                    {!selected ? <View style={[styles.dot, { backgroundColor: meta.dot }]} /> : null}
                    <Text style={[styles.tableNumber, selected && { color: colors.white }]} numberOfLines={1}>
                      {tbl.name || tbl.number}
                    </Text>
                  </FastPressable>
                );
              })}
            </View>
          </View>
        ))}
      </SheetScrollView>}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  section: { marginBottom: spacing.md },
  confirmFooter: { gap: spacing.sm, paddingBottom: spacing.sm },
  confirmTitle: { fontSize: fontSize.md, fontWeight: '700', color: colors.textPrimary },
  confirmText: { fontSize: fontSize.sm, color: colors.textMuted, lineHeight: 18 },
  confirmActions: { flexDirection: 'row', gap: spacing.sm, paddingTop: 2 },
  hallName: { fontSize: 12, fontWeight: '500', color: colors.textMuted, marginBottom: 6 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  table: {
    height: waiterLayout.tablePickerCardHeight,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tableSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  dot: { position: 'absolute', right: 8, top: 8, width: 10, height: 10, borderRadius: 5 },
  tableNumber: { maxWidth: '100%', paddingHorizontal: 4, fontSize: fontSize.base, fontWeight: '500', color: colors.textPrimary },
});
