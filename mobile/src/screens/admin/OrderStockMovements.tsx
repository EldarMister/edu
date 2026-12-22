import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { ScrollView, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { Button, Loading } from '@/components/ui';
import { financeDateTime, financeMoney } from '@/features/finance/format';
import { usePermissions } from '@/hooks/usePermissions';
import { api, apiError } from '@/lib/api';
import { colors, radius, spacing } from '@/theme';

type OrderStockMovement = {
  id: string;
  type: 'sale' | 'return' | 'writeoff' | 'prepared-loss';
  occurredAt: string;
  name: string;
  warehouseName: string;
  unit: string;
  quantity: number;
  lineCost: number | null;
};
type OrderStockDetail = { rows: OrderStockMovement[]; canViewCosts: boolean; totalCost: number | null };

const MOVEMENT_LABELS: Record<OrderStockMovement['type'], string> = {
  sale: 'Списание', return: 'Возврат на склад', writeoff: 'Списание при отмене', 'prepared-loss': 'Потери при приготовлении',
};
const quantity = (amount: number, unit: string) => `${amount.toLocaleString('ru-RU', { maximumFractionDigits: 6 })} ${unit}`.trim();

/**
 * Port of PWA components/OrderStockMovements.tsx: a collapsible list of the check's warehouse movements.
 * In the order's «Списания» tab (`inTab`) the list is always open and loads at once.
 */
export function OrderStockMovements({ orderId, inTab = false }: { orderId: string; inTab?: boolean }) {
  const [open, setOpen] = useState(false);
  const costsAllowed = usePermissions().canAction('warehouseCosts');
  const query = useQuery({
    queryKey: ['admin', 'orders', 'stock-movements', orderId, costsAllowed],
    enabled: open || inTab,
    queryFn: async ({ signal }) => (await api.get<OrderStockDetail>(`/admin/orders/${encodeURIComponent(orderId)}/stock-movements`, { signal })).data,
  });
  const data = query.data;
  const showCosts = costsAllowed && data?.canViewCosts === true;
  return <View style={[styles.card, inTab && styles.tabCard]}>
    {inTab ? null : <FastPressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen((value) => !value)} style={styles.summary}>
      <View style={open ? styles.caretOpen : styles.caret}><PwaIcon name="chevronRight" size={14} color={colors.textPrimary} /></View>
      <Text style={styles.summaryText} translate>Списания со склада</Text>
    </FastPressable>}
    {open || inTab ? <View style={[styles.body, inTab && styles.tabBody]}>
      {query.isPending ? <Loading /> : query.isError ? <View style={styles.failed}>
        <Text style={styles.error} accessibilityRole="alert">{apiError(query.error)}</Text>
        <Button title="Повторить загрузку" variant="secondary" size="md" onPress={() => void query.refetch()} />
      </View> : data?.rows.length ? <MovementTable data={data} showCosts={showCosts} />
        : <Text style={styles.empty} translate>По этому чеку нет складских движений.</Text>}
    </View> : null}
  </View>;
}

/** The PWA table: scrolled sideways on a narrow phone, the movement's kind and time under the name. */
function MovementTable({ data, showCosts }: { data: OrderStockDetail; showCosts: boolean }) {
  return <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tableScroll} accessibilityLabel="Складские движения">
    <View style={[styles.table, { minWidth: showCosts ? 580 : 460 }]}>
      <View style={[styles.row, styles.head]}>
        <Text style={[styles.headText, styles.nameCell]} translate>Товар и ингредиенты</Text>
        <Text style={[styles.headText, styles.warehouseCell]} translate>Склад</Text>
        <Text style={[styles.headText, styles.numberCell]} translate>Количество</Text>
        {showCosts ? <Text style={[styles.headText, styles.numberCell]} translate>Себестоимость</Text> : null}
      </View>
      {data.rows.map((movement, index) => {
        const loss = movement.type === 'prepared-loss';
        const sign = movement.quantity < 0 ? '−' : movement.quantity > 0 && !loss ? '+' : '';
        return <View key={movement.id} style={[styles.row, index > 0 && styles.rowBorder]}>
          <View style={styles.nameCell}>
            <Text style={styles.name}>{movement.name}</Text>
            <View style={styles.note}>
              <Text style={styles.kind} translate>{MOVEMENT_LABELS[movement.type]}</Text>
              <Text style={styles.time}>{financeDateTime(movement.occurredAt)}</Text>
            </View>
            {loss ? <Text style={[styles.time, styles.noteLine]} translate>Количество уже учтено в списании.</Text> : null}
          </View>
          <Text style={[styles.warehouse, styles.warehouseCell]}>{movement.warehouseName}</Text>
          <Text style={[styles.number, styles.numberCell]}>{sign}{quantity(Math.abs(movement.quantity), movement.unit)}</Text>
          {showCosts ? <Text style={[styles.number, styles.numberCell]}>{financeMoney(loss ? null : movement.lineCost)}</Text> : null}
        </View>;
      })}
      {showCosts ? <View style={[styles.row, styles.rowBorder, styles.foot]}>
        <View style={styles.nameCell}>
          <Text style={styles.name} translate>Итоговая себестоимость</Text>
          {data.totalCost == null ? <Text style={[styles.time, styles.noteLine]} translate>Себестоимость известна не для всех движений</Text> : null}
        </View>
        <Text style={[styles.number, styles.numberCell, styles.total]}>{financeMoney(data.totalCost)}</Text>
      </View> : null}
    </View>
  </ScrollView>;
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, marginTop: spacing.md, overflow: 'hidden' },
  tabCard: { marginTop: 0 },
  tabBody: { borderTopWidth: 0 },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  caret: {},
  caretOpen: { transform: [{ rotate: '90deg' }] },
  summaryText: { fontSize: 14, fontWeight: '600', color: colors.textPrimary },
  body: { borderTopWidth: 1, borderTopColor: colors.border },
  tableScroll: { flexGrow: 1 },
  table: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'flex-start' },
  rowBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  head: { borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: 'rgba(241,245,249,0.5)' },
  foot: { backgroundColor: 'rgba(241,245,249,0.5)' },
  headText: { fontSize: 12, fontWeight: '500', color: colors.textMuted },
  nameCell: { flex: 1, minWidth: 0, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  warehouseCell: { width: 130, paddingHorizontal: spacing.md, paddingVertical: spacing.md },
  numberCell: { width: 130, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, textAlign: 'right' },
  name: { fontSize: 14, lineHeight: 20, fontWeight: '500', color: colors.textPrimary },
  note: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 4, marginTop: 4 },
  noteLine: { marginTop: 4 },
  kind: { fontSize: 12, color: colors.textSecondary },
  time: { fontSize: 12, color: colors.textMuted, fontVariant: ['tabular-nums'] },
  warehouse: { fontSize: 14, lineHeight: 20, color: colors.textSecondary },
  number: { fontSize: 14, lineHeight: 20, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  total: { fontWeight: '500' },
  failed: { gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  empty: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md, fontSize: 14, color: colors.textMuted },
  error: { fontSize: 14, color: colors.danger },
});
