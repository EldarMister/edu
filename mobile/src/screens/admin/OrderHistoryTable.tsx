// Port of PWA features/admin/components/OrderHistoryTable.tsx: the order's «История» tab.
import React from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button, Loading } from '@/components/ui';
import { financeDateTime } from '@/features/finance/format';
import { api, apiError } from '@/lib/api';
import { colors, radius, spacing } from '@/theme';

type OrderHistoryEvent = {
  id: string;
  at: string;
  action: string;
  actor: string | null;
  detail?: string | null;
};

export function OrderHistoryTable({ orderId }: { orderId: string }) {
  // PWA: the time column is w-36 (144 px), sm:w-44 (176 px) from 640 px.
  const wide = useWindowDimensions().width >= 640;
  const query = useQuery({
    queryKey: ['admin', 'orders', 'history', orderId],
    queryFn: async ({ signal }) => (await api.get<{ events: OrderHistoryEvent[] }>(
      `/admin/orders/${encodeURIComponent(orderId)}/history`, { signal },
    )).data.events,
  });
  const timeColumn = { width: wide ? 176 : 144 };
  const cell = wide ? styles.cellWide : styles.cell;
  return <View style={styles.box}>
    {query.isPending ? <Loading /> : query.isError ? <View style={styles.error}>
      <Text accessibilityRole="alert" style={styles.errorText}>{apiError(query.error)}</Text>
      <Button title="Повторить загрузку" variant="secondary" size="md" onPress={() => void query.refetch()} />
    </View> : query.data?.length ? <View>
      <View style={styles.head}>
        <Text style={[styles.headCell, cell, timeColumn]} translate>Время</Text>
        <Text style={[styles.headCell, cell, styles.grow]} translate>Действие</Text>
      </View>
      {query.data.map(({ id, at, action, actor, detail }, index) => <View key={id}
        style={[styles.row, index > 0 && styles.rowBorder]}>
        <Text style={[styles.time, cell, timeColumn]}>{financeDateTime(at)}</Text>
        <View style={[cell, styles.grow]}>
          <Text style={styles.text}>
            <Text style={styles.action} translate>{action}</Text>
            {detail ? `  ${detail}` : ''}
          </Text>
          {actor ? <Text style={styles.actor}>{actor}</Text> : null}
        </View>
      </View>)}
    </View> : <Text style={styles.empty} translate>В истории пока нет записей</Text>}
  </View>;
}

const styles = StyleSheet.create({
  box: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, overflow: 'hidden' },
  head: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: 'rgba(241,245,249,0.5)' },
  headCell: { paddingVertical: 10, fontSize: 12, fontWeight: '500', color: colors.textMuted },
  cell: { paddingHorizontal: 12 },
  cellWide: { paddingHorizontal: 16 },
  grow: { flex: 1, minWidth: 0 },
  row: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 12 },
  rowBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  time: { fontSize: 14, lineHeight: 20, color: colors.textSecondary, fontVariant: ['tabular-nums'] },
  text: { fontSize: 14, lineHeight: 20, color: colors.textPrimary },
  action: { fontWeight: '500' },
  actor: { marginTop: 4, fontSize: 12, color: colors.textMuted },
  empty: { paddingHorizontal: spacing.lg, paddingVertical: 20, fontSize: 14, color: colors.textMuted },
  error: { gap: spacing.sm, padding: spacing.lg, alignItems: 'flex-start' },
  errorText: { fontSize: 14, color: colors.danger },
});
