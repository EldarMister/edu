import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, networkRetry } from '@/lib/api';
import { displayOrderNumber } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { useSocketEvent } from '@/lib/socket';
import { useNotifications } from '@/store/notifications';
import { REQUEST_TOAST_MS, requestToastMessage, type RequestOrigin } from './request-toast';

type CancellationStatus = 'pending' | 'approved' | 'rejected' | 'closed';
export type ItemCancellationRequest = {
  id: string;
  orderId: string;
  itemId: string;
  itemName: string;
  quantity: number;
  reason: string;
  /** cancel — отмена блюда; status — смена «с собой / в заведении» после оплаты. */
  kind?: 'cancel' | 'status';
  requestedByName: string;
  createdAt: string;
  order: { orderNumber: string };
};

const key = ['item-cancellations'] as const;
const queuePath = '/orders/item-cancellation-requests';
const orderPath = (id: string) => '/orders/' + encodeURIComponent(id);

export function useItemCancellationQueue(enabled = true) {
  return useQuery({
    queryKey: [...key, 'queue'],
    enabled,
    queryFn: async ({ signal }) => (await api.get<ItemCancellationRequest[]>(queuePath, { signal })).data,
    refetchInterval: 30_000,
  });
}

export function usePendingItemCancellations(orderId?: string) {
  return useQuery({
    queryKey: [...key, 'pending', orderId],
    queryFn: async ({ signal }) => (await api.get<{ itemId: string; kind?: 'cancel' | 'status' }[]>(orderPath(orderId!) + '/item-cancellation-requests', { signal })).data,
    enabled: !!orderId,
  });
}

export function useRequestItemCancellation() {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: async ({ orderId, itemId, ...body }: { orderId: string; itemId: string; reason: string; quantity?: number; expectedQuantity?: number }) => {
      await api.post(orderPath(orderId) + '/items/' + encodeURIComponent(itemId) + '/cancellation-request', body);
    },
    retry: networkRetry,
    onSuccess: () => cache.invalidateQueries({ queryKey: key }),
  });
}

export function useDecideItemCancellation(request: ItemCancellationRequest) {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: async (decision: 'approve' | 'reject') => {
      await api.post(orderPath(request.orderId) + '/item-cancellation-requests/' + encodeURIComponent(request.id) + '/' + decision);
    },
    retry: networkRetry,
    onSuccess: () => cache.invalidateQueries({ queryKey: key }),
  });
}

export function useItemCancellationUpdates(workspace: 'admin' | 'terminal', enabled = true) {
  const cache = useQueryClient();
  const push = useNotifications((state) => state.push);
  const t = useT();
  useSocketEvent<RequestOrigin & { orderId?: string; status: CancellationStatus; kind?: 'cancel' | 'status' }>('order:item_cancellation_updated', (event) => {
    if (!enabled) return;
    void cache.invalidateQueries({ queryKey: key });
    void cache.invalidateQueries({ queryKey: ['waiter', 'requests'] });
    // Закрытые без решения (оплата, возврат) — только обновить списки.
    if (event.status === 'closed') return;
    if ((workspace === 'admin') !== (event.status === 'pending')) return;
    const status = event.kind === 'status';
    const message = event.status === 'pending' ? t(status ? 'Новая заявка на смену статуса' : 'Новая заявка на отмену блюда')
      : event.status === 'approved' ? t(status ? 'Смена статуса подтверждена' : 'Блюдо отменено')
        : t(status ? 'Заявка на смену статуса отклонена' : 'Заявка на отмену блюда отклонена');
    if (event.status === 'pending') {
      push({
        message: requestToastMessage(message, event, t), orderId: event.orderId, orderNumber: event.orderNumber,
        at: new Date().toISOString(), durationMs: REQUEST_TOAST_MS,
      });
      return;
    }
    push({ message: message + ' · ' + displayOrderNumber(event.orderNumber), at: new Date().toISOString() });
  }, [enabled, workspace, cache, push, t]);
}
