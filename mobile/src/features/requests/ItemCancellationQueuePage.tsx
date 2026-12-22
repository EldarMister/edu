import { useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { BottomSheet } from '@/components/BottomSheet';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button } from '@/components/ui';
import { apiError } from '@/lib/api';
import { usePermissions } from '@/hooks/usePermissions';
import { colors, spacing } from '@/theme';
import { displayOrderNumber, timeHM } from '@/utils/format';
import { useDecideItemCancellation, useItemCancellationQueue, type ItemCancellationRequest } from './itemCancellations';
import { RequestQueue, RequestQueueRow } from './RequestQueue';

export function ItemCancellationQueuePage() {
  const queue = useItemCancellationQueue();
  const [review, setReview] = useState<ItemCancellationRequest>();
  return <>
    <RequestQueue pending={queue.isPending} error={queue.error ? apiError(queue.error) : undefined} onRetry={() => void queue.refetch()}
      isEmpty={queue.isSuccess && !queue.data.length} empty="Ожидающих заявок по блюдам нет">
      {queue.data?.map((request, index) => <RequestQueueRow key={request.id} first={index === 0} title={`${request.quantity} × ${request.itemName}`}
        note={<><Text translate>Заказ</Text> {displayOrderNumber(request.order.orderNumber)} · {request.requestedByName} · {timeHM(request.createdAt)}</>}
        reason={request.reason} onReview={() => setReview(request)} />)}
    </RequestQueue>
    {review && <ReviewCancellation key={review.id} request={review} onClose={() => setReview(undefined)} />}
  </>;
}

function ReviewCancellation({ request, onClose }: { request: ItemCancellationRequest; onClose: () => void }) {
  const { width } = useWindowDimensions();
  const { canOwnerOperation } = usePermissions();
  const decision = useDecideItemCancellation(request);
  const status = request.kind === 'status';
  return <BottomSheet visible title={status ? 'Заявка на смену статуса' : 'Заявка на отмену блюда'} presentation={width >= 768 ? 'dialog' : 'bottom'}
    onClose={onClose} dismissible={!decision.isPending} footer={<View style={styles.buttons}>
      <Button title="Отклонить" variant="secondary" disabled={decision.isPending}
        onPress={() => decision.mutate('reject', { onSuccess: onClose })} />
      {(status || canOwnerOperation('cancelItems')) && <Button title={status ? 'Подтвердить' : 'Подтвердить отмену'} variant={status ? 'primary' : 'danger'} disabled={decision.isPending}
        onPress={() => decision.mutate('approve', { onSuccess: onClose })} />}
    </View>}>
    <View style={styles.details}>
      <Text style={styles.heading}><Text translate>Заказ</Text> {displayOrderNumber(request.order.orderNumber)} · {request.quantity} × {request.itemName}</Text>
      <Text style={styles.muted}>{request.reason}</Text>
      {status && <Text style={styles.muted} translate>Заказ оплачен: сумма чека не изменится, поменяется только списание упаковки.</Text>}
      {decision.isError && <Text accessibilityRole="alert" style={styles.error}>{apiError(decision.error)}</Text>}
    </View>
  </BottomSheet>;
}

const styles = StyleSheet.create({
  details: { gap: spacing.sm },
  heading: { color: colors.textPrimary, fontWeight: '600' },
  muted: { color: colors.textMuted },
  error: { color: colors.danger },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: spacing.sm },
});
