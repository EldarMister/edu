import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { FastPressable } from '@/components/FastPressable';
import { Text } from '@/components/typography';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { posLayout, usePos } from '@/theme/pos';
import type { Hall, Order, OrderItem } from '@/types';
import { displayOrderNumber, money, orderItemDisplayName } from '@/utils/format';
import { useMoveItemsDraft, type MoveResult } from '../MoveItemsSheet';
import { indivisibleSplitItem } from '../splitBillModel';
import { Chevron } from './PosIcons';
import { ordersByTable } from './posModel';
import { Joined, PosInfo, PosNotice, PosRow, PosScreen, Tile } from './PosParts';
import { PosTablePicker } from './PosTableScreens';
import { useBackButton } from './useBackButton';

/**
 * Moving dishes to another table in the layout of the till (PWA PosMoveItems): the dishes of the order on the left (a
 * touch marks one, the arrows set how many), the tables of a hall as tiles on the right.
 */
export function PosMoveItems({ order, initialItemIds, halls, orders, onClose, onMoved }: {
  order: Order; initialItemIds: string[]; halls: Hall[]; orders: Order[]; onClose: () => void; onMoved: (result: MoveResult) => void;
}) {
  const t = useT();
  const c = usePos();
  const { move, viewerId, items, selected, change, toggleAll, outcome, lines, allSelected, targetId, pickTable, submit, submitting } =
    useMoveItemsDraft(order, initialItemIds, halls, onMoved);
  const byTable = React.useMemo(() => ordersByTable(orders), [orders]);
  const [focusId, setFocusId] = React.useState<string | null>(() => initialItemIds[0] ?? null);
  const focused = items.find((item) => item.id === focusId && selected[item.id] !== undefined && !indivisibleSplitItem(item));
  const count = focused ? Number(selected[focused.id]) || 0 : 0;
  const busy = move.isPending;
  const close = () => { if (!submitting.current) onClose(); };
  useBackButton(close);

  function toggle(item: OrderItem) {
    if (selected[item.id] === undefined) {
      change(item.id, String(item.quantity));
      setFocusId(item.id);
    } else if (focusId !== item.id && !indivisibleSplitItem(item)) {
      // A second touch on a marked dish of several portions first offers how many of them.
      setFocusId(item.id);
    } else {
      change(item.id);
      setFocusId(null);
    }
  }

  return (
    <PosScreen>
      <PosRow>
        <Tile fixed disabled={busy} onPress={close}>Назад</Tile>
        <PosInfo title={t('Перенести на другой стол')} facts={[`${t('Заказ')} ${displayOrderNumber(order.orderNumber)}`,
          `${t('Стол')}: ${order.table.name || order.table.number}`, order.table.hall?.name ?? ''].filter(Boolean)} />
      </PosRow>
      <PosNotice hint={!move.isError}>{move.isError ? apiError(move.error)
        : outcome ?? (allSelected ? 'Выбран весь заказ. Выберите стол справа.' : 'Отметьте блюда слева и выберите стол справа.')}</PosNotice>

      <View style={styles.body}>
        <View style={styles.dishes}>
          <Joined>
            <Tile grow square>Блюда для переноса</Tile>
            <Tile action square kind={allSelected ? 'accent' : 'plain'} pressed={allSelected} disabled={busy}
              onPress={() => { toggleAll(); setFocusId(null); }}>Весь заказ</Tile>
          </Joined>
          <ScrollView style={styles.list} contentContainerStyle={styles.listBody} showsVerticalScrollIndicator={false}>
            {items.map((item) => {
              const chosen = selected[item.id];
              const on = chosen !== undefined;
              const ink = { color: on ? c.inkOn : c.ink };
              return (
                <FastPressable key={item.id} accessibilityRole="button" accessibilityState={{ selected: on, disabled: busy }} disabled={busy}
                  onPress={() => toggle(item)} style={[styles.line, on && { backgroundColor: c.inkFill }]}>
                  <Text numberOfLines={1} style={[styles.name, ink]}>{orderItemDisplayName(item)}</Text>
                  <Text style={[styles.count, ink]}>{on && Number(chosen) !== item.quantity ? `${chosen}/${item.quantity}` : item.quantity}</Text>
                  <Text numberOfLines={1} style={[styles.sum, ink]}>{money(item.finalPrice)}</Text>
                </FastPressable>
              );
            })}
          </ScrollView>
          {focused ? <Joined label={`${t('Количество')} · ${orderItemDisplayName(focused)}`}>
            <Tile fixed square label="Меньше" disabled={busy || count <= 1} onPress={() => change(focused.id, String(count - 1))}>{(ink) => <Chevron direction="left" color={ink} />}</Tile>
            <Tile grow square translate={false}>{`${t('Количество')}: ${count} / ${focused.quantity}`}</Tile>
            <Tile fixed square label="Больше" disabled={busy || count >= focused.quantity} onPress={() => change(focused.id, String(count + 1))}>{(ink) => <Chevron direction="right" color={ink} />}</Tile>
          </Joined> : null}
        </View>
        <View style={styles.tables}>
          <PosTablePicker halls={halls} excludeId={order.table.id} viewerId={viewerId} ordersByTable={byTable}
            selectedId={targetId} busy={busy} columns={4} onPick={(table) => pickTable(table.id)} />
        </View>
      </View>

      <PosRow>
        <Tile grow kind="red" disabled={busy} onPress={close}>Отмена</Tile>
        <Tile grow kind="green" busy={busy} disabled={!lines || !targetId} onPress={() => void submit()}>Перенести</Tile>
      </PosRow>
    </PosScreen>
  );
}

const styles = StyleSheet.create({
  body: { flex: 1, flexDirection: 'row', gap: posLayout.gap, minHeight: 0 },
  dishes: { flex: 37, gap: posLayout.gap, minWidth: 0, minHeight: 0 },
  tables: { flex: 62.5, gap: posLayout.gap, minWidth: 0, minHeight: 0 },
  list: { flex: 1, minHeight: 0 },
  listBody: { gap: posLayout.joined },
  line: { flexDirection: 'row', alignItems: 'center', minHeight: posLayout.bar, paddingVertical: 6, paddingHorizontal: 10 },
  name: { flex: 1, minWidth: 0, fontSize: 15 },
  count: { width: 44, textAlign: 'center', fontSize: 15 },
  sum: { width: 92, textAlign: 'right', fontSize: 15 },
});
