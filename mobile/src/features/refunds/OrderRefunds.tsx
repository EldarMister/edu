import { useState } from 'react';
import { StyleSheet } from 'react-native';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button, Loading } from '@/components/ui';
import { apiError } from '@/lib/api';
import { usePermissions } from '@/hooks/usePermissions';
import { useSeesAllOrders } from '@/hooks/useTerminalRoles';
import { useAuth } from '@/store/auth';
import { colors, radius, spacing } from '@/theme';
import { displayOrderNumber, money, timeHM } from '@/utils/format';
import type { Order } from '@/types';
import { usePendingRefunds, useRefundHistory, type OrderRefund } from './api';
import { OrderRefundForm, ReviewOrderRefund } from './RefundDialogs';
import { canRefundOrder, isWaiterRefundDay } from './refundRules';
import { RequestQueue, RequestQueueRow } from '@/features/requests/RequestQueue';

const statusLabels = {
  pending: 'Ожидает подтверждения',
  approved: 'Возврат оформлен',
  rejected: 'Заявка на возврат отклонена',
} as const;

export function TerminalOrderRefunds({ order }: { order: Order }) {
  const userId = useAuth((state) => state.user?.id);
  const { effectiveRole, canSection, canOwnerOperation } = usePermissions();
  // The till's cashier also refunds the bills of other waiters he closed (PWA 1df80f43).
  const seesAllOrders = useSeesAllOrders();
  if (!canOwnerOperation('refunds') || effectiveRole !== 'WAITER' || !canSection('orders') || (order.waiter?.id !== userId && !seesAllOrders) || order.status !== 'paid') return null;
  return <OrderRefunds key={order.id} order={order} mode="request" />;
}

export function OrderRefunds({ order, mode }: { order: Order; mode: 'request' | 'manage' }) {
  const history = useRefundHistory(order.id);
  const [formOpen, setFormOpen] = useState(false);
  const [review, setReview] = useState<OrderRefund>();
  const pending = history.data?.find((refund) => refund.status === 'pending');

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.title} translate>Возвраты</Text>
        {history.isSuccess && !pending && canRefundOrder(order) && (mode === 'manage' || isWaiterRefundDay(order)) ? (
          <Button title={mode === 'request' ? 'Оформить заявку на возврат' : 'Оформить возврат'} size="md" variant="secondary" onPress={() => setFormOpen(true)} />
        ) : null}
        {pending && mode === 'manage' ? (
          <Button title="Рассмотреть заявку" size="md" onPress={() => setReview(pending)} />
        ) : null}
      </View>
      {history.isPending ? <Loading /> : null}
      {history.error ? <RefundLoadError message={apiError(history.error)} retry={() => void history.refetch()} /> : null}
      {history.data?.map((refund) => (
        <View style={styles.entry} key={refund.id}>
          <View style={styles.row}>
            <Text style={[styles.heading, styles.label, refund.status === 'pending' && styles.pending]} translate>{statusLabels[refund.status]}</Text>
            <Text style={styles.heading}>{money(refund.amount)}</Text>
          </View>
          <RefundScope refund={refund} />
          <Text style={styles.body}>{refund.reason}</Text>
          {refund.decidedByName ? <Text style={styles.muted}>{refund.decidedByName}{refund.decidedAt ? ' · ' + timeHM(refund.decidedAt) : ''}</Text> : null}
          {refund.fiscalRefundReference ? (
            <Text style={styles.muted}><Text translate>Номер чека возврата ККМ</Text> · {refund.fiscalRefundReference}</Text>
          ) : null}
        </View>
      ))}
      {formOpen ? <OrderRefundForm order={order} mode={mode} onClose={() => setFormOpen(false)} /> : null}
      {review ? <ReviewOrderRefund key={review.id} refund={review} onClose={() => setReview(undefined)} /> : null}
    </View>
  );
}

export function RefundQueuePage() {
  const pending = usePendingRefunds(true);
  const [review, setReview] = useState<OrderRefund>();
  const requests = pending.data ?? [];
  return <>
    <RequestQueue pending={pending.isPending} error={pending.error ? apiError(pending.error) : undefined} onRetry={() => void pending.refetch()}
      isEmpty={pending.isSuccess && requests.length === 0} empty="Ожидающих заявок на возврат нет">
      {requests.map((refund, index) => <RequestQueueRow key={refund.id} first={index === 0}
        title={<><Text translate>Заказ</Text> {displayOrderNumber(refund.orderNumber)} · {money(refund.amount)}</>}
        note={<>{refund.requestedByName} · <Text translate>{refund.itemId ? 'Возврат позиции' : 'Возврат остатка заказа'}</Text> · {timeHM(refund.createdAt)}</>}
        reason={refund.reason} onReview={() => setReview(refund)} />)}
    </RequestQueue>
    {review ? <ReviewOrderRefund key={review.id} refund={review} onClose={() => setReview(undefined)} /> : null}
  </>;
}

function RefundScope({ refund }: { refund: OrderRefund }) {
  const item = refund.itemId ? refund.items[0] : undefined;
  return (
    <Text style={styles.muted}>
      <Text translate>{refund.itemId ? 'Возврат позиции' : 'Возврат остатка заказа'}</Text>
      {item ? ' · ' + item.quantity + ' × ' + item.name : ''}
    </Text>
  );
}

function RefundLoadError({ message, retry }: { message: string; retry: () => void }) {
  return (
    <View style={styles.stack}>
      <Text accessibilityRole="alert" style={styles.error}>{message}</Text>
      <Button title="Повторить" size="md" variant="secondary" onPress={retry} />
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  title: { fontSize: 15, color: colors.textPrimary, fontWeight: '600' },
  stack: { gap: spacing.md, paddingBottom: spacing.sm },
  card: { gap: spacing.sm, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: spacing.md },
  entry: { gap: spacing.xs, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  label: { flex: 1 },
  heading: { fontSize: 14, color: colors.textPrimary, fontWeight: '500' },
  body: { fontSize: 14, color: colors.textPrimary },
  muted: { fontSize: 14, color: colors.textMuted },
  error: { fontSize: 14, color: colors.danger },
  pending: { color: colors.warning },
});
