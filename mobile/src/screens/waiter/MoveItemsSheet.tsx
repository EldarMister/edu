import { useEffect, useRef, useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button, Field } from '@/components/ui';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useMoveOrderItems } from '@/services/api/waiter';
import { useAuth } from '@/store/auth';
import { colors, fontSize, radius, spacing } from '@/theme';
import { isForeignTable, TABLE_STATUS } from '@/theme/status';
import { tableLabel } from '@/utils/floorPlan';
import { money, orderItemDisplayName } from '@/utils/format';
import type { Hall, Order } from '@/types';
import { activeSplitItems, indivisibleSplitItem, splitItemSelection } from './splitBillModel';

export type MoveResult = { sourceOrder: Order; targetOrder: Order };

/** Выбор блюд, количества и стола для переноса (PWA useMoveItemsDraft). */
export function useMoveItemsDraft(order: Order, initialItemIds: string[], halls: Hall[], onMoved: (result: MoveResult) => void) {
  const move = useMoveOrderItems();
  const viewerId = useAuth((state) => (state.user?.role === 'WAITER' ? state.user.id : null));
  const request = useRef<{ payload: string; key: string } | undefined>(undefined);
  const submitting = useRef(false);
  const mounted = useRef(true);
  const items = activeSplitItems(order.items);
  const [selected, setSelected] = useState<Record<string, string>>(() => Object.fromEntries(items
    .filter((item) => initialItemIds.includes(item.id)).map((item) => [item.id, String(item.quantity)])));
  const [targetId, setTargetId] = useState<string | null>(null);
  const lines = splitItemSelection(items, selected, true);
  const allSelected = items.length > 0 && items.every((item) => Number(selected[item.id]) === item.quantity);
  const groups = halls
    .map((hall) => ({ id: hall.id, name: hall.name, tables: hall.tables.filter((table) => table.id !== order.table.id) }))
    .filter((group) => group.tables.length > 0);
  const target = groups.flatMap((group) => group.tables).find((table) => table.id === targetId);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  function pickTable(tableId: string) {
    move.reset();
    setTargetId(tableId);
  }

  function toggleAll() {
    move.reset();
    setSelected(allSelected ? {} : Object.fromEntries(items.map((item) => [item.id, String(item.quantity)])));
  }

  /** Что произойдёт после переноса: зависит от того, весь ли это заказ и свободен ли стол. */
  const outcome = !target ? null : allSelected
    ? target.status === 'free' ? 'Весь заказ переедет на этот стол.' : 'Все блюда добавятся в заказ этого стола, а этот заказ закроется.'
    : target.status === 'free' ? 'Стол свободен: на нём откроется новый заказ.' : 'Блюда добавятся в заказ этого стола.';

  function change(itemId: string, quantity?: string) {
    move.reset();
    setSelected((current) => {
      if (quantity !== undefined) return { ...current, [itemId]: quantity };
      const remaining = { ...current };
      delete remaining[itemId];
      return remaining;
    });
  }

  async function submit() {
    if (submitting.current || !lines || !targetId) return;
    const payload = JSON.stringify([targetId, lines]);
    // Повтор того же переноса (например, после обрыва сети) идёт с тем же ключом и не задваивает блюда.
    if (request.current?.payload !== payload) request.current = { payload, key: randomUUID() };
    submitting.current = true;
    try {
      const result = await move.mutateAsync({ orderId: order.id, targetTableId: targetId, items: lines, idempotencyKey: request.current.key });
      if (mounted.current) onMoved(result);
    } catch {
      // Ошибка показана в окне, выбор сохраняется для повтора.
    } finally {
      submitting.current = false;
    }
  }

  return { move, viewerId, items, selected, change, toggleAll, outcome, lines, allSelected, groups, targetId, pickTable, submit, submitting };
}

/** Перенос блюд на другой стол (PWA MoveItemsModal): в его заказ или, если стол свободен, в новый заказ. */
export function MoveItemsSheet({ order, initialItemIds, halls, onClose, onMoved }: {
  order: Order;
  /** Блюда, отмеченные заранее (из меню блюда или «Изменить заказ»). */
  initialItemIds: string[];
  halls: Hall[];
  onClose: () => void;
  onMoved: (result: MoveResult) => void;
}) {
  const t = useT();
  const { width: windowWidth } = useWindowDimensions();
  const columns = windowWidth >= 640 ? 5 : 4;
  const [gridWidth, setGridWidth] = useState(0);
  const tableWidth = Math.max(0, ((gridWidth || Math.min(windowWidth, 576) - 32) - spacing.sm * (columns - 1)) / columns);
  const { move, viewerId, items, selected, change, toggleAll, outcome, lines, allSelected, groups, targetId, pickTable, submit, submitting } =
    useMoveItemsDraft(order, initialItemIds, halls, onMoved);

  function close() {
    if (!submitting.current) onClose();
  }

  return <BottomSheet visible title="Перенести на другой стол" modal={576} panelStyle={styles.panel}
    onClose={close} dismissible={!move.isPending}
    footer={<View style={styles.footer}>
      {outcome ? <Text style={styles.outcome} translate>{outcome}</Text> : null}
      <View style={styles.actions}>
        <Button title="Отмена" variant="secondary" disabled={move.isPending} onPress={close} style={styles.action} />
        <Button title="Перенести" fontWeight="600" loading={move.isPending} disabled={!lines || !targetId}
          onPress={() => void submit()} style={styles.action} />
      </View>
    </View>}>
    <SheetScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <View style={styles.block}>
        <View style={styles.headRow}>
          <Text style={styles.hint} translate>Отметьте блюда и количество для переноса.</Text>
          <FastPressable accessibilityRole="button" disabled={move.isPending} onPress={toggleAll} style={styles.toggleAll}>
            <Text style={styles.toggleAllText} translate>{allSelected ? 'Снять все' : 'Выбрать все'}</Text>
          </FastPressable>
        </View>
        <View style={styles.items}>{items.map((item, index) => {
          const name = orderItemDisplayName(item);
          const quantity = selected[item.id];
          const checked = quantity !== undefined;
          return <View key={item.id} style={[styles.row, index > 0 && styles.divider]}>
            <FastPressable accessibilityRole="checkbox" accessibilityState={{ checked, disabled: move.isPending }}
              accessibilityLabel={name} style={styles.selection} disabled={move.isPending}
              onPress={() => change(item.id, checked ? undefined : String(item.quantity))}>
              <View style={[styles.checkBox, checked && styles.checked]}>
                {checked && <PwaIcon name="check" size={14} color={colors.white} />}
              </View>
              <View style={styles.item}>
                <Text style={styles.itemName}>{name}</Text>
                <Text style={styles.muted}>×{item.quantity} · {money(item.finalPrice)}</Text>
              </View>
            </FastPressable>
            {checked && !indivisibleSplitItem(item) ? <View style={styles.quantityRow}>
              <Text style={styles.hint} translate>Количество</Text>
              <Field value={quantity} keyboardType="number-pad" selectTextOnFocus
                accessibilityLabel={`${t('Количество')} · ${name}`} editable={!move.isPending}
                onChangeText={(value) => change(item.id, value)} style={styles.quantity} />
            </View> : null}
          </View>;
        })}</View>
      </View>
      <View style={styles.tables}>
        <Text style={styles.hint} translate>Выберите стол, на который нужно перенести блюда</Text>
        {!groups.length ? <Text style={styles.empty} translate>Нет доступных столов для переноса</Text> : null}
        {groups.map((group) => (
          <View key={group.id}>
            {groups.length > 1 ? <Text style={styles.hallName}>{group.name}</Text> : null}
            <View style={styles.grid} onLayout={(event) => setGridWidth(event.nativeEvent.layout.width)}>
              {group.tables.map((table) => {
                const foreign = isForeignTable(table, viewerId);
                const chosen = table.id === targetId;
                const label = tableLabel(table, t('Стол'));
                return <FastPressable key={table.id} accessibilityRole="button" disabled={foreign || move.isPending}
                  accessibilityLabel={foreign ? `${label} · ${t('Стол занят другим официантом')}` : label}
                  accessibilityState={{ selected: chosen, disabled: foreign || move.isPending }}
                  onPress={() => pickTable(table.id)}
                  style={[styles.table, { width: tableWidth }, chosen && styles.tableChosen, (foreign || move.isPending) && styles.tableOff]}>
                  <Text style={[styles.tableText, chosen && { color: colors.white }]} numberOfLines={1}>{table.name || table.number}</Text>
                  {!chosen && table.status !== 'free' ? <View style={[styles.dot,
                    { backgroundColor: TABLE_STATUS[foreign ? 'occupied' : table.status].dot }]} /> : null}
                </FastPressable>;
              })}
            </View>
          </View>
        ))}
      </View>
      {move.isError ? <Text accessibilityRole="alert" style={styles.error}>{apiError(move.error)}</Text> : null}
    </SheetScrollView>
  </BottomSheet>;
}

const styles = StyleSheet.create({
  panel: { maxWidth: 576 },
  content: { gap: spacing.lg },
  footer: { gap: spacing.sm },
  outcome: { fontSize: fontSize.sm, color: colors.textMuted },
  actions: { flexDirection: 'row', gap: spacing.sm },
  action: { flex: 1 },
  block: { gap: spacing.sm },
  headRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.md },
  hint: { flexShrink: 1, fontSize: fontSize.sm, color: colors.textSecondary },
  toggleAll: { flexShrink: 0 },
  toggleAllText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.primary },
  items: { borderColor: colors.border, borderWidth: 1, borderRadius: radius.md },
  // PWA li: min-h-14 px-3 py-2, gap-x-4 gap-y-2.
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', minHeight: 56,
    paddingHorizontal: 12, paddingVertical: spacing.sm, columnGap: 16, rowGap: 8 },
  divider: { borderTopWidth: 1, borderColor: colors.border },
  selection: { flex: 1, minWidth: 104, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  item: { flex: 1, minWidth: 0 },
  itemName: { fontWeight: '500', color: colors.textPrimary },
  muted: { fontSize: fontSize.sm, color: colors.textMuted },
  checkBox: { width: 20, height: 20, borderRadius: 5, borderColor: colors.border, borderWidth: 1,
    alignItems: 'center', justifyContent: 'center' },
  checked: { backgroundColor: colors.primary, borderColor: colors.primary },
  quantityRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  quantity: { width: 72, paddingHorizontal: spacing.sm },
  tables: { gap: spacing.md },
  empty: { paddingVertical: 24, textAlign: 'center', fontSize: fontSize.sm, color: colors.textMuted },
  hallName: { marginBottom: 6, fontSize: 12, fontWeight: '500', color: colors.textMuted },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  // PWA: h-[60px] rounded-xl border text-[15px] font-medium.
  table: { height: 60, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white,
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  tableChosen: { backgroundColor: colors.primary, borderColor: colors.primary },
  tableOff: { opacity: 0.4 },
  tableText: { maxWidth: '100%', fontSize: 15, fontWeight: '500', color: colors.textPrimary },
  dot: { position: 'absolute', right: 8, top: 8, width: 10, height: 10, borderRadius: 5 },
  error: { fontSize: fontSize.sm, color: colors.danger },
});
