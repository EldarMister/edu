import { isOffsite } from './orderRules';
import { ScrollView, View } from '@/components/themed';
import React from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { Text } from '@/components/typography';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { Button, DialogNote } from '@/components/ui';
import { colors, fontSize, radius, spacing, waiterLayout } from '@/theme';
import { usePosPalette } from '@/theme/pos';
import { TABLE_STATUS, waiterTableStatus } from '@/theme/status';
import { useActiveOrders, useHalls } from '@/services/api/waiter';
import { usePublicSettings } from '@/services/api/settings';
import { useAuth } from '@/store/auth';
import { useSeesAllOrders } from '@/hooks/useTerminalRoles';
import { useCart } from '@/store/cart';
import { useNotifications } from '@/store/notifications';
import type { TableItem } from '@/types';
import { WaiterTablesGrid } from './WaiterTablesGrid';

/**
 * PWA returnDraftToTable: the draft of a new order goes from the delivery back to a table without an order, without a
 * draft of its own and not served by another waiter. False when the table is not in the halls or is taken.
 */
export function useReturnDraft() {
  const halls = useHalls();
  const orders = useActiveOrders();
  const userId = useAuth((s) => s.user?.id);
  const seesAllOrders = useSeesAllOrders();
  const push = useNotifications((s) => s.push);
  return (tableId: string) => {
    const hall = halls.data?.find((entry) => entry.tables.some(({ id }) => id === tableId));
    const table = hall?.tables.find(({ id }) => id === tableId);
    if (!hall || !table) return false;
    const cart = useCart.getState();
    const draft = cart.lines.length > 0 || !!cart.comment || !!cart.orderSourceId;
    if ((orders.data ?? []).some((order) => !isOffsite(order.source) && order.table.id === tableId)
      || table.occupiedBy && table.occupiedBy.id !== userId && !seesAllOrders
      || draft && cart.carts[tableId]?.lines.length) {
      push({ message: 'Выберите свободный стол без другого черновика', type: 'error', at: new Date().toISOString() });
      return false;
    }
    const target = { id: table.id, number: table.number, name: table.name, hallName: hall.name };
    if (draft) cart.moveDraftTo(target);
    else cart.selectTable(target);
    return useCart.getState().tableId === tableId;
  };
}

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
  const returnDraft = useReturnDraft();
  const till = usePosPalette();
  // The table picked over a filled cart: the question opens once the picker has closed (PWA «Сменить стол?»).
  const asked = React.useRef<{ table: TableItem; hallName: string } | null>(null);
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

  const cartTable = (tbl: TableItem, hallName: string) => ({ id: tbl.id, number: tbl.number, name: tbl.name, hallName });

  const pick = (tbl: TableItem, hallName: string) => {
    if (newOrderOnly) {
      if (returnDraft(tbl.id)) onClose();
      return;
    }
    if (tbl.id === currentTableId) {
      onClose();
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
    // An order edit is not a draft to move: switching tables keeps the edit with its table.
    if (lines.length > 0 && !useCart.getState().editingOrderId) asked.current = { table: tbl, hallName };
    else selectTable(cartTable(tbl, hallName), ordersByTable.get(tbl.id) ?? null);
    onClose();
  };

  const moveCart = () => {
    if (pending) moveDraftTo(cartTable(pending.table, pending.hallName), ordersByTable.get(pending.table.id) ?? null);
    setPending(null);
  };

  return (<>
    <BottomSheet modal={hasMap ? 672 : 448}
      visible={visible}
      onClose={onClose}
      onDismiss={() => {
        if (asked.current) setPending(asked.current);
        asked.current = null;
      }}
      title="Выбор стола"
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
                    style={[styles.table, { width: tableWidth }, selected && styles.tableSelected,
                      till && [styles.tableTile, { backgroundColor: selected ? till.accent : till.tile }]]}
                  >
                    {!selected ? <View style={[styles.dot, { backgroundColor: meta.dot }]} /> : null}
                    <Text style={[styles.tableNumber, till && [styles.tableTileText, { color: till.ink }], selected && { color: colors.white }]} numberOfLines={1}>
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
    <BottomSheet modal={448} visible={!!pending} onClose={() => setPending(null)} title="Сменить стол?"
      footer={<View style={styles.confirmActions}>
        <Button title="Отмена" variant="secondary" onPress={() => setPending(null)} style={{ flex: 1 }} />
        <Button title="Перенести" fontWeight="600" onPress={moveCart} style={{ flex: 1 }} />
      </View>}>
      <DialogNote>В корзине уже есть блюда. Перенести корзину на другой стол?</DialogNote>
    </BottomSheet>
  </>);
}

const styles = StyleSheet.create({
  section: { marginBottom: spacing.md },
  confirmActions: { flexDirection: 'row', gap: spacing.sm },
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
  tableTile: { borderWidth: 0, borderRadius: 6 },
  tableTileText: { fontSize: 16 },
  tableSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  dot: { position: 'absolute', right: 8, top: 8, width: 10, height: 10, borderRadius: 5 },
  tableNumber: { maxWidth: '100%', paddingHorizontal: 4, fontSize: fontSize.base, fontWeight: '500', color: colors.textPrimary },
});
