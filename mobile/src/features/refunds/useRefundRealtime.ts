import { useQueryClient } from '@tanstack/react-query';
import { useT } from '@/lib/i18n';
import { useSocketEvent } from '@/services/socket';
import { useNotifications } from '@/store/notifications';
import { displayOrderNumber } from '@/utils/format';
import { invalidateRefunds, useCanManageOrderRefunds, type RefundEvent } from './api';
import { REQUEST_TOAST_MS, requestToastMessage } from '@/features/requests/requestToast';

/** The server tells only the tills that decide requests: their list stays fresh, a new request is announced. */
export function useTillRefundQueueUpdates(announce: boolean) {
  const cache = useQueryClient();
  const push = useNotifications((state) => state.push);
  const t = useT();
  useSocketEvent<RefundEvent>('order:refund_queue', (event) => {
    void invalidateRefunds(cache, event.status);
    if (announce && event.status === 'pending') {
      push({ message: requestToastMessage(t('Новая заявка на возврат'), event, t), at: new Date().toISOString(), durationMs: REQUEST_TOAST_MS });
    }
  }, [announce, cache, push, t]);
}

export function useRefundRealtime(workspace: 'admin' | 'terminal' | null) {
  const cache = useQueryClient();
  const push = useNotifications((state) => state.push);
  const t = useT();
  // PWA: о новой заявке узнаёт только тот, кто может её рассмотреть.
  const canManage = useCanManageOrderRefunds();

  useSocketEvent<RefundEvent>('order:refund_updated', (event) => {
    if (!workspace) return;
    void invalidateRefunds(cache, event.status);
    const notice = workspace === 'admin'
      ? event.status === 'pending' && canManage ? 'Новая заявка на возврат' : null
      : event.status === 'approved' ? 'Возврат оформлен'
        : event.status === 'rejected' ? 'Заявка на возврат отклонена' : null;
    if (notice && event.status === 'pending') {
      push({ message: requestToastMessage(t(notice), event, t), orderId: event.orderId, at: new Date().toISOString(), durationMs: REQUEST_TOAST_MS });
    } else if (notice) {
      push({ message: t(notice) + ' · ' + displayOrderNumber(event.orderNumber), at: new Date().toISOString() });
    }
  }, [workspace, cache, push, t, canManage]);
}
