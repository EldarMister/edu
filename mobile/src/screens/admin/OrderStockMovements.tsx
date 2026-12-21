import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { Button, Loading } from '@/components/ui';
import { financeDateTime, financeMoney } from '@/features/finance/format';
import { usePermissions } from '@/hooks/usePermissions';
import { api, apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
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
  const t = useT();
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
      {query.isPending ? <Loading /> : query.isError ? <View style={{ gap: spacing.sm, paddingTop: spacing.md }}>
        <Text style={styles.error} accessibilityRole="alert">{apiError(query.error)}</Text>
        <Button title="Повторить загрузку" variant="secondary" size="md" onPress={() => void query.refetch()} />
      </View> : data?.rows.length ? <>
        {data.rows.map((movement, index) => {
          const loss = movement.type === 'prepared-loss';
          const sign = movement.quantity < 0 ? '−' : movement.quantity > 0 && !loss ? '+' : '';
          return <View key={movement.id} style={[styles.row, index > 0 && styles.rowBorder]}>
            <View style={styles.line}>
              <Text style={styles.name}>{movement.name}</Text>
              <Text style={styles.time}>{financeDateTime(movement.occurredAt)}</Text>
            </View>
            <View style={styles.line}>
              <Text style={styles.kind}>{t(MOVEMENT_LABELS[movement.type])} · {movement.warehouseName}</Text>
              <Text style={styles.amount}>{sign}{quantity(Math.abs(movement.quantity), movement.unit)}</Text>
            </View>
            {loss ? <Text style={styles.time} translate>Количество уже учтено в списании.</Text> : showCosts ? <View style={styles.line}>
              <Text style={styles.cost} translate>Себестоимость</Text>
              <Text style={[styles.cost, styles.costValue]}>{movement.lineCost == null ? '—' : financeMoney(movement.lineCost)}</Text>
            </View> : null}
          </View>;
        })}
        {showCosts ? <View style={[styles.line, styles.total]}>
          <Text style={styles.totalText} translate>Итого по движениям</Text>
          <Text style={styles.totalText} translate={data.totalCost == null}>
            {data.totalCost == null ? 'Себестоимость известна не для всех движений' : financeMoney(data.totalCost)}
          </Text>
        </View> : null}
      </> : <Text style={styles.empty} translate>По этому чеку нет складских движений.</Text>}
    </View> : null}
  </View>;
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, marginTop: spacing.md },
  tabCard: { marginTop: 0, overflow: 'hidden' },
  tabBody: { borderTopWidth: 0 },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  caret: {},
  caretOpen: { transform: [{ rotate: '90deg' }] },
  summaryText: { fontSize: 14, fontWeight: '600', color: colors.textPrimary },
  body: { borderTopWidth: 1, borderTopColor: colors.border, paddingHorizontal: spacing.md, paddingBottom: spacing.md },
  row: { gap: 6, paddingVertical: spacing.md },
  rowBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  line: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', columnGap: 12, rowGap: 4 },
  name: { flexShrink: 1, fontSize: 14, fontWeight: '500', color: colors.textPrimary },
  time: { fontSize: 12, color: colors.textMuted },
  kind: { flexShrink: 1, fontSize: 14, color: colors.textSecondary },
  amount: { fontSize: 14, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  cost: { fontSize: 12, color: colors.textSecondary },
  costValue: { fontWeight: '500', fontVariant: ['tabular-nums'] },
  total: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.md },
  totalText: { fontSize: 14, fontWeight: '500', color: colors.textPrimary },
  empty: { paddingTop: spacing.md, fontSize: 14, color: colors.textMuted },
  error: { fontSize: 14, color: colors.danger },
});
