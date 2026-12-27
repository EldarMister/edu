import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Modal } from '@/components/Modal';
import { Spinner } from '@/components/Spinner';
import { apiError } from '@/lib/api';
import { dateDM, displayOrderNumber, money, timeHM } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { useNotifications } from '@/store/notifications';
import { refundDecisionKey, usePendingRefunds, type OrderRefund } from './api';
import { TillRefundReview } from './TillRefund';

/** «Заявки на возврат» of the till: what the waiters asked for and nobody has answered, the oldest first. */
export function TillRefundQueue({ onClose }: { onClose: () => void }) {
  const t = useT();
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
  if (opened) return <TillRefundReview refund={opened} onClose={back} onDone={requests.length > 1 ? back : onClose} />;

  return <Modal open kind="screen" title={t('Заявки на возврат')} onClose={onClose} panelClassName="receipt-modal max-w-2xl"
    footer={<div className="pos-refund-actions"><button type="button" className="pos-tile" onClick={onClose}>{t('Закрыть')}</button></div>}>
    {queue.isPending && <Spinner className="mx-auto my-6 h-6 w-6" />}
    {queue.error && <div className="space-y-2">
      <p role="alert" className="text-danger">{apiError(queue.error)}</p>
      <button type="button" className="pos-tile" onClick={() => void queue.refetch()}>{t('Повторить')}</button>
    </div>}
    {queue.isSuccess && !requests.length && <p className="py-6 text-center text-text-muted">{t('Ожидающих заявок на возврат нет')}</p>}
    {!!requests.length && <div className="pos-refund-list">
      {requests.map((refund) => <button key={refund.id} type="button" onClick={() => setOpenId(refund.id)}>
        <span className="pos-refund-state">{requestPlace(refund, t)}</span>
        <strong>{money(refund.amount)}</strong>
        <span className="pos-refund-note">{refund.items.map(({ name, quantity }) => quantity > 1 ? `${name} × ${quantity}` : name).join(', ')
          || t('Возврат остатка заказа')}</span>
        <span className="pos-refund-note">{refund.reason}</span>
        <span className="pos-refund-note">{refund.requestedByName} · {requestTime(refund.createdAt)}</span>
      </button>)}
    </div>}
  </Modal>;
}

function requestPlace({ orderNumber, source, tableNumber }: OrderRefund, t: (text: string) => string) {
  const place = source === 'delivery' ? t('Доставка') : source === 'pickup' ? t('Самовывоз') : `${t('Стол')} ${tableNumber}`;
  return `${displayOrderNumber(orderNumber)} · ${place}`;
}

/** The time, and the day too once the request has waited past midnight. */
function requestTime(iso: string) {
  return new Date(iso).toDateString() === new Date().toDateString() ? timeHM(iso) : `${dateDM(iso)}, ${timeHM(iso)}`;
}
