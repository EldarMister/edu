import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { Text } from '@/components/typography';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { PosDialog } from '@/screens/waiter/pos/PosParts';
import { useNotifications } from '@/store/notifications';
import { posLayout, usePos } from '@/theme/pos';
import { dateDM, displayOrderNumber, timeHM } from '@/utils/format';
import { refundDecisionKey, usePendingRefunds, type OrderRefund } from './api';
import { Action, Actions, LoadError, RefundCard, TillRefundReview } from './TillRefund';

/** «Заявки на возврат» of the till (PWA TillRefundQueue): what the waiters asked for and nobody has answered, the oldest first. */
export function TillRefundQueue({ onClose }: { onClose: () => void }) {
  const t = useT();
  const c = usePos();
  const queue = usePendingRefunds(true);
  const [openId, setOpenId] = useState<string>();
  const requests = queue.data ?? [];
  // A request answered elsewhere leaves the list, and its window closes with it.
  const opened = requests.find(({ id }) => id === openId);
  const back = () => setOpenId(undefined);
  const cache = useQueryClient();
  const push = useNotifications((state) => state.push);
  const gone = !!openId && queue.isSuccess && !opened;
  useEffect(() => {
    if (!gone) return;
    setOpenId(undefined);
    // Our own answer reports itself once it is saved.
    if (!cache.isMutating({ mutationKey: refundDecisionKey })) push({ message: t('Заявку уже рассмотрели'), at: new Date().toISOString() });
  }, [gone, cache, push, t]);
  if (opened) return <TillRefundReview key={opened.id} refund={opened} onClose={back} onDone={requests.length > 1 ? back : onClose} />;

  return <PosDialog title="Заявки на возврат" width={672} onClose={onClose} footer={<Actions><Action onPress={onClose}>Закрыть</Action></Actions>}>
    {queue.isPending ? <ActivityIndicator color={c.accent} style={styles.loading} /> : null}
    {queue.error ? <LoadError message={apiError(queue.error)} retry={() => void queue.refetch()} /> : null}
    {queue.isSuccess && !requests.length ? <Text translate style={[styles.empty, { color: c.muted }]}>Ожидающих заявок на возврат нет</Text> : null}
    {requests.length ? <View style={styles.list}>
      {requests.map((refund) => <RefundCard key={refund.id} state={requestPlace(refund, t)} status="pending" amount={refund.amount} onPress={() => setOpenId(refund.id)}
        notes={[
          refund.items.map(({ name, quantity }) => quantity > 1 ? `${name} × ${quantity}` : name).join(', ') || t('Возврат остатка заказа'),
          refund.reason, `${refund.requestedByName} · ${requestTime(refund.createdAt)}`,
        ]} />)}
    </View> : null}
  </PosDialog>;
}

function requestPlace({ orderNumber, source, tableNumber }: OrderRefund, t: (text: string) => string) {
  const place = source === 'delivery' ? t('Доставка') : source === 'pickup' ? t('Самовывоз') : `${t('Стол')} ${tableNumber}`;
  return `${displayOrderNumber(orderNumber)} · ${place}`;
}

/** The time, and the day too once the request has waited past midnight. */
function requestTime(iso: string) {
  return new Date(iso).toDateString() === new Date().toDateString() ? timeHM(iso) : `${dateDM(iso)}, ${timeHM(iso)}`;
}

const styles = StyleSheet.create({
  loading: { marginVertical: 24 },
  empty: { paddingVertical: 24, fontSize: 15, lineHeight: 21, textAlign: 'center' },
  list: { gap: posLayout.joined, borderRadius: posLayout.radius, overflow: 'hidden' },
});
