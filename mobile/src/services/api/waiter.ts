import { queryOptions, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, networkRetry } from '@/lib/api';
import { startWorkShift } from './startWorkShift';
import type {
  Category,
  AdministratorCall,
  CartLine,
  Dish,
  Hall,
  Order,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  Receipt,
  ReceiptPrintRequest,
  ReceiptPrintType,
  WaiterShift,
} from '@/types';

export interface CabinetRecentOrder {
  id: string;
  orderNumber: string;
  source?: Order['source'];
  /** The order source's name (a newer server only). */
  orderSourceNameSnapshot?: string | null;
  tableNumber: number;
  finalAmount: string;
  refundedAmount?: string;
  paymentStatus?: PaymentStatus;
  status: OrderStatus;
  createdAt: string;
}

export interface WaiterCabinetData {
  stats: { completed: number; cancelled: number; revenue: string };
  recentOrders: CabinetRecentOrder[];
  /** The waiter's latest paid orders: only these may print the receipt again. */
  reprintableOrderIds?: string[];
}

export type WaiterRequestKind = 'receipt' | 'preliminary' | 'refund' | 'cancellation' | 'status';
export type WaiterRequestStatus = 'pending' | 'approved' | 'rejected' | 'printed' | 'closed';
export interface WaiterRequest {
  id: string;
  kind: WaiterRequestKind;
  status: WaiterRequestStatus;
  orderId: string;
  orderNumber: string;
  source: string;
  tableNumber: number | null;
  amount: string | null;
  itemName: string | null;
  quantity: number | null;
  reason: string | null;
  createdAt: string;
  decidedAt: string | null;
}

/** «Заявки» of the profile: receipt prints, refunds and item cancellations of the last 30 days. */
export function useWaiterRequests(enabled = true) {
  return useQuery({
    queryKey: ['waiter', 'requests'],
    queryFn: async ({ signal }) => (await api.get<WaiterRequest[]>('/orders/my-requests', { signal })).data,
    enabled,
    refetchInterval: enabled ? 15_000 : false,
  });
}

export function useWaiterCabinet(period: 'day' | 'week' | 'month' = 'week', enabled = true) {
  return useQuery({
    queryKey: ['waiter', 'cabinet', period],
    queryFn: async () => (await api.get<WaiterCabinetData>(`/orders/cabinet?period=${period}`)).data,
    enabled,
  });
}

export type ArchiveFilter = 'all' | 'cash' | 'card' | 'qr' | 'refunds';

/** The waiter's own orders of all time, newest first (the profile's «История заказов»). */
export function useWaiterOrderHistory(enabled = true) {
  return useInfiniteQuery({
    queryKey: ['orders', 'waiter-history'],
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam, signal }) => (await api.get<{
      items: CabinetRecentOrder[];
      nextCursor: string | null;
    }>('/orders/history', { params: { cursor: pageParam ?? undefined, filter: 'all', period: 'all' }, signal })).data,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    enabled,
  });
}

/** A line of «Архив чеков»: a paid or cancelled order. */
export interface ArchiveOrder {
  id: string;
  orderNumber: string;
  source: Order['source'];
  orderSourceNameSnapshot: string | null;
  finalAmount: string;
  refundedAmount: string;
  paymentStatus: Order['paymentStatus'];
  status: Order['status'];
  createdAt: string;
  closedAt: string | null;
  table: { number: number; name: string | null };
  waiter: { id: string; name: string } | null;
  /** The first dishes only, for the line of the list. */
  items: Pick<Order['items'][number], 'dishNameSnapshot' | 'dishVariantNameSnapshot'>[];
}
/** Whose checks the archive shows: the ones a waiter served, or the ones a cashier took payment for. */
export interface ArchivePerson { kind: 'waiter' | 'cashier'; id: string; name: string }
type ArchivePeriod = { dateFrom?: string; dateTo?: string };

export function useOrderArchive(filter: ArchiveFilter, { dateFrom, dateTo }: ArchivePeriod, person: ArchivePerson | null) {
  const whose = person ? { [`${person.kind}Id`]: person.id } : {};
  return useInfiniteQuery({
    queryKey: ['orders', 'archive', filter, dateFrom, dateTo, person?.kind, person?.id],
    initialPageParam: 0,
    queryFn: async ({ pageParam, signal }) => (await api.get<{ items: ArchiveOrder[]; nextSkip: number | null }>('/order-archive', {
      params: { filter, dateFrom, dateTo, ...whose, skip: pageParam }, signal,
    })).data,
    getNextPageParam: (page) => page.nextSkip,
  });
}

/** The employees with closed checks in the period; the server gives them only to whoever sees every order. */
export function useArchiveEmployees({ dateFrom, dateTo }: ArchivePeriod, enabled: boolean) {
  return useQuery({
    queryKey: ['orders', 'archive-employees', dateFrom, dateTo],
    enabled,
    queryFn: async ({ signal }) => (await api.get<Record<'waiters' | 'cashiers', { id: string; name: string }[]>>('/order-archive/employees', {
      params: { dateFrom, dateTo }, signal,
    })).data,
  });
}

export function useHalls() {
  return useQuery({
    queryKey: ['halls'],
    queryFn: async () => (await api.get<Hall[]>('/halls')).data,
  });
}

/** Меню источника заказа: свои цены и видимость (PWA useCategories / posDishesQuery). Без источника — общее меню. */
export function useCategories(orderSourceId?: string | null, orderId?: string) {
  return useQuery({
    queryKey: orderSourceId ? ['categories', orderSourceId, orderId] : ['categories'],
    queryFn: async ({ signal }) => (await api.get<Category[]>('/categories', {
      params: orderSourceId ? { orderSourceId, orderId } : undefined, signal,
    })).data,
    staleTime: 5 * 60_000,
  });
}

export function posDishesQuery(orderSourceId?: string | null, orderId?: string) {
  return queryOptions({
    queryKey: orderSourceId ? ['dishes', orderSourceId, orderId] : ['dishes'],
    queryFn: async ({ signal }) => (await api.get<Dish[]>('/dishes', {
      params: orderSourceId ? { orderSourceId, orderId } : undefined, signal,
    })).data,
    staleTime: 5 * 60_000,
  });
}

export function useDishes(orderSourceId?: string | null, orderId?: string) {
  return useQuery(posDishesQuery(orderSourceId, orderId));
}

export function useActiveOrders() {
  return useQuery({
    queryKey: ['orders', 'active'],
    queryFn: async () => (await api.get<Order[]>('/orders/active')).data,
  });
}

export function useOrderDetails(id: string | null, enabled = true) {
  return useQuery({
    queryKey: ['orders', 'detail', id],
    queryFn: async () => (await api.get<Order>(`/orders/${id}`)).data,
    enabled: enabled && !!id,
  });
}

export function useCurrentShift(enabled = true) {
  return useQuery({
    queryKey: ['waiter', 'shift', 'current'],
    refetchInterval: (query) => query.state.data ? false : 10_000,
    queryFn: async () => (await api.get<WaiterShift | null>('/waiter/shifts/current')).data,
    enabled,
  });
}

export function useStartShift() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => startWorkShift<WaiterShift>('/waiter/shifts/start?awaitApproval=true'),
    onSuccess: async (data) => {
      // Сразу отражаем активную смену, чтобы оверлей старта закрылся детерминированно.
      if (data) qc.setQueryData(['waiter', 'shift', 'current'], data);
      await Promise.all([qc.invalidateQueries({ queryKey: ['waiter', 'shift'] }),
        qc.invalidateQueries({ queryKey: ['staff', 'shift-start-request'] })]);
    },
  });
}

export function useEndShift() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => (await api.post<WaiterShift>('/waiter/shifts/end')).data,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['waiter', 'shift'] });
      qc.invalidateQueries({ queryKey: ['orders'] });
    },
  });
}

// ---------- Действия со столом ----------

export interface AvailableWaiter {
  id: string;
  name: string;
}

export function useAvailableWaiters(enabled: boolean) {
  return useQuery({
    queryKey: ['tables', 'available-waiters'],
    queryFn: async () => (await api.get<AvailableWaiter[]>('/tables/available-waiters')).data,
    enabled,
  });
}

function useTableMutation<TVars, TData>(fn: (vars: TVars) => Promise<TData>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    retry: networkRetry,
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['orders'] });
      qc.invalidateQueries({ queryKey: ['halls'] });
      qc.invalidateQueries({ queryKey: ['waiter', 'shift'] });
    },
  });
}

export function useCloseTable() {
  return useTableMutation((tableId: string) => api.post(`/tables/${tableId}/close`).then((r) => r.data));
}

export function useMoveTable() {
  return useTableMutation((vars: { tableId: string; targetTableId: string }) =>
    api.post<Order>(`/tables/${vars.tableId}/move`, { targetTableId: vars.targetTableId }).then((r) => r.data),
  );
}

export function useTransferTable() {
  return useTableMutation((vars: { tableId: string; waiterId: string }) =>
    api.post<Order>(`/tables/${vars.tableId}/transfer`, { waiterId: vars.waiterId }).then((r) => r.data),
  );
}

/** Линии корзины → позиции заказа (учитывает состав сета). */
function linesToItems(lines: CartLine[]) {
  return lines.map((l) => ({
    ...(l.orderItemId ? { id: l.orderItemId } : {}),
    dishId: l.dish.id,
    variantId: l.variant?.id,
    weightGrams: l.weightGrams,
    quantity: l.quantity,
    modifierSelections: l.modifierSelections?.map(({ optionId, quantity }) => ({ optionId, quantity })),
    excludedIngredientIds: l.excludedIngredientIds,
    comment: l.comment?.trim() || undefined,
    takeaway: l.takeaway || undefined,
    guestNumber: l.guestNumber,
    setComponents: l.set
      ? l.set.components.map((c) => ({
          originalDishId: c.originalDishId,
          originalVariantId: c.originalVariantId,
          finalDishId: c.action === 'replaced' ? c.finalDishId : undefined,
          finalVariantId: c.action === 'replaced' ? c.finalVariantId : undefined,
          action: c.action,
        }))
      : undefined,
  }));
}

export type DeliveryDetails = { type: 'delivery' };

export function useCreateOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: ({ tableId: string } | { delivery: DeliveryDetails }) & {
      orderSourceId?: string;
      comment?: string;
      idempotencyKey: string;
      lines: CartLine[];
    }) => {
      const delivery = 'delivery' in payload;
      const destination = delivery ? payload.delivery : { tableId: payload.tableId };
      const { data } = await api.post<Order>(delivery ? '/orders/delivery' : '/orders', {
        ...destination,
        orderSourceId: payload.orderSourceId,
        comment: payload.comment?.trim() || undefined,
        idempotencyKey: payload.idempotencyKey,
        items: linesToItems(payload.lines),
      });
      return data;
    },
    retry: networkRetry,
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['orders'] });
      qc.invalidateQueries({ queryKey: ['halls'] });
      qc.invalidateQueries({ queryKey: ['waiter', 'shift'] });
    },
  });
}

export function useAddItems() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { orderId: string; idempotencyKey: string; lines: CartLine[] }) => {
      const { data } = await api.post<Order>(`/orders/${payload.orderId}/items`, {
        idempotencyKey: payload.idempotencyKey,
        items: linesToItems(payload.lines),
      });
      return data;
    },
    retry: networkRetry,
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['orders'] });
      qc.invalidateQueries({ queryKey: ['halls'] });
      qc.invalidateQueries({ queryKey: ['waiter', 'shift'] });
    },
  });
}

export function useEditOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { orderId: string; comment?: string; reason?: string; lines: CartLine[] }) => {
      const { data } = await api.patch<Order>(`/orders/${payload.orderId}`, {
        reason: payload.reason,
        comment: payload.comment?.trim() ?? '',
        items: linesToItems(payload.lines),
      });
      return data;
    },
    retry: networkRetry,
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['orders'] });
      qc.invalidateQueries({ queryKey: ['halls'] });
      qc.invalidateQueries({ queryKey: ['waiter', 'shift'] });
    },
  });
}

/** Универсальная мутация перехода статуса заказа официантом. */
function useOrderAction(path: (id: string) => string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (orderId: string) => (await api.post<Order>(path(orderId))).data,
    retry: networkRetry,
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['orders'] });
      qc.invalidateQueries({ queryKey: ['halls'] });
      qc.invalidateQueries({ queryKey: ['waiter', 'shift'] });
    },
  });
}

export const usePickedUp = () => useOrderAction((id) => `/orders/${id}/picked-up`);
export const useServed = () => useOrderAction((id) => `/orders/${id}/served`);
/** Кухня без планшета готовность не отмечает: заказ на вынос отмечает готовым касса. */
export const useTicketsReady = () => useOrderAction((id) => `/orders/${id}/tickets-ready`);
/** Ещё раз напечатать бегунок: первый потеряли или он не вышел. */
export const useRepeatTickets = () => useMutation({
  mutationFn: async (orderId: string) => (await api.post<{ count: number }>(`/kitchen-tickets/orders/${orderId}/repeat`)).data,
});
/** Заказ Atlas выдан клиенту (самовывоз): отметка уходит в Atlas, и заказ на кассе закрывается сам. */
export const useAtlasComplete = () => useOrderAction((id) => `/orders/${id}/atlas-complete`);
/** Заказ Atlas с оплатой курьеру: деньги не прошли вместе с выдачей по коду, кассир принимает их отдельно. */
export const useAtlasCourierPaid = () => useOrderAction((id) => `/orders/${id}/atlas-courier-paid`);

export type AtlasHandoverResult = {
  order: { number: string; paymentMethod: 'CASH' | 'CARD' | 'ONLINE'; kitchen: { orderNumber: string; status: Order['status'] } | null };
  tillOrderId: string | null;
  /** Наличные, которые курьер отдал за выкуп; null — заказ оплачен в Atlas или деньги не приняты. */
  cash: number | null;
  /** Заказ ушёл курьеру, но деньги не приняты: их примут кнопкой «Курьер оплатил». */
  paymentError: string | null;
};

/** Курьер Atlas назвал код выдачи: заказ уходит ему, а наличные за выкуп — в ящик этой кассы. Без повторов: код проверяет Atlas. */
export function useAtlasHandover() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (code: string) => (await api.post<AtlasHandoverResult>('/orders/atlas-handover', { code })).data,
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['orders'] });
      qc.invalidateQueries({ queryKey: ['halls'] });
    },
  });
}
export type AtlasHandover = ReturnType<typeof useAtlasHandover>;
export const useToPayment = () => useOrderAction((id) => `/orders/${id}/to-payment`);
export const useResolvePartialRejection = () =>
  useOrderAction((id) => `/orders/${id}/resolve-partial-rejection`);
export const useClaimQrOrder = () => useOrderAction((id) => `/orders/${id}/claim-qr`);

/** Перенос выбранных блюд на другой стол: в его заказ или, если стол свободен, в новый (PWA useMoveOrderItems). */
export function useMoveOrderItems() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ orderId, ...payload }: {
      orderId: string;
      targetTableId: string;
      items: { itemId: string; quantity: number }[];
      idempotencyKey: string;
    }) => (await api.post<{ sourceOrder: Order; targetOrder: Order }>(`/orders/${orderId}/move-items`, payload)).data,
    retry: networkRetry,
    onSuccess: async ({ sourceOrder, targetOrder }) => {
      const key = ['orders', 'active'];
      await qc.cancelQueries({ queryKey: key });
      for (const order of [sourceOrder, targetOrder]) qc.setQueryData(['orders', 'detail', order.id], order);
      qc.setQueryData<Order[]>(key, (current = []) => [
        ...current.filter((order) => order.id !== sourceOrder.id && order.id !== targetOrder.id),
        ...[sourceOrder, targetOrder].filter((order) => order.status !== 'paid' && order.status !== 'cancelled'),
      ]);
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['orders'] });
      void qc.invalidateQueries({ queryKey: ['halls'] });
    },
  });
}

export function useRemoveRejectedItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: { orderId: string; itemId: string }) =>
      (await api.post<Order>(`/orders/${p.orderId}/rejected-items/${p.itemId}/remove`)).data,
    retry: networkRetry,
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['orders'] });
      qc.invalidateQueries({ queryKey: ['halls'] });
      qc.invalidateQueries({ queryKey: ['waiter', 'shift'] });
    },
  });
}

export function useCancelReadyItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: { orderId: string; itemId: string; reason: string }) =>
      (await api.post<Order>(`/orders/${p.orderId}/items/${p.itemId}/cancel`, { reason: p.reason })).data,
    retry: networkRetry,
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['orders'] });
      qc.invalidateQueries({ queryKey: ['halls'] });
      qc.invalidateQueries({ queryKey: ['waiter', 'shift'] });
    },
  });
}

export type PackagingChoice = { ingredientId: string; quantity: number };
export type ItemServicePatch = { takeaway?: boolean; packed?: boolean; packaging?: PackagingChoice[] };
export type ItemPackaging = { options: { id: string; name: string; unit: string }[]; selected: PackagingChoice[] };

/** Упаковки кафе и предзаполнение для «Упаковать» одного или нескольких блюд (прежний выбор или техкарты). */
export function useItemsPackaging(orderId: string | undefined, itemIds: string[]) {
  const ids = itemIds.join(',');
  return useQuery({
    queryKey: ['orders', orderId, 'items-packaging', ids],
    queryFn: async () => (await api.get<ItemPackaging>(`/orders/${orderId}/items-packaging`, { params: { itemIds: ids } })).data,
    enabled: !!orderId && !!ids,
    staleTime: 0,
  });
}

/** Последний закрытый заказ официанта (оплачен сегодня): упаковать, заявка на смену статуса или возврат. */
export function useLastClosedOrder(enabled = true) {
  return useQuery({
    queryKey: ['orders', 'last-closed'],
    queryFn: async () => (await api.get<Order | ''>('/orders/last-closed')).data || null,
    enabled,
  });
}

function storeUpdatedOrder(qc: ReturnType<typeof useQueryClient>, updated: Order) {
  qc.setQueryData<Order[]>(['orders', 'active'], (orders) => orders?.map((order) => order.id === updated.id ? updated : order));
  qc.setQueryData<Order | null>(['orders', 'last-closed'], (order) => order?.id === updated.id ? updated : order);
  qc.setQueryData<Order>(['orders', 'detail', updated.id], (order) => order ? updated : order);
}

/** «С собой / В заведении» и «Упаковать» для одного или нескольких блюд. Не требует права на отмену блюд. */
export function useUpdateItemsService() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ orderId, ...patch }: { orderId: string; itemIds: string[] } & ItemServicePatch) =>
      (await api.patch<Order>(`/orders/${orderId}/items-service`, patch)).data,
    retry: networkRetry,
    onSuccess: (updated) => storeUpdatedOrder(qc, updated),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['orders'] });
    },
  });
}

/** После оплаты смена «с собой / в заведении» — заявкой администратору. */
export function useRequestItemStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ orderId, itemIds, takeaway }: { orderId: string; itemIds: string[]; takeaway: boolean }) => {
      await api.post(`/orders/${orderId}/item-status-requests`, { itemIds, takeaway });
    },
    retry: networkRetry,
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['item-cancellations'] });
      qc.invalidateQueries({ queryKey: ['waiter'] });
    },
  });
}

export function useReplaceRejectedItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: { orderId: string; itemId: string; line: CartLine }) => {
      const [item] = linesToItems([p.line]);
      return (await api.post<Order>(`/orders/${p.orderId}/rejected-items/${p.itemId}/replace`, { item })).data;
    },
    retry: networkRetry,
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['orders'] });
      qc.invalidateQueries({ queryKey: ['halls'] });
      qc.invalidateQueries({ queryKey: ['waiter', 'shift'] });
    },
  });
}

export function useCancelOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: { orderId: string; reason?: string }) =>
      (await api.post<Order>(`/orders/${p.orderId}/cancel`, { reason: p.reason })).data,
    retry: networkRetry,
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['orders'] });
      qc.invalidateQueries({ queryKey: ['halls'] });
      qc.invalidateQueries({ queryKey: ['waiter', 'shift'] });
    },
  });
}

export function usePay() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: {
      orderId: string;
      method: PaymentMethod;
      expectedAmount: number;
      /** Акция, выбранная при оплате («Скидки и акции»); сервер применяет её сам и сверяет expectedAmount. */
      promotionId?: string;
      birthdayConfirmed?: boolean;
      /** Гость ordo + и списанные бонусы, как их посчитал сервер. */
      clientId?: string;
      bonuses?: number;
      cashAmount?: number;
      qrAmount?: number;
      cardAmount?: number;
      splitPayments?: { method: Exclude<PaymentMethod, 'mixed'>; amount: number }[];
    }) => (await api.post<Order>('/payments', p)).data,
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['orders'] });
      qc.invalidateQueries({ queryKey: ['halls'] });
      qc.invalidateQueries({ queryKey: ['waiter', 'shift'] });
    },
  });
}

export function useCallAdministrator() {
  return useMutation({
    mutationFn: async (orderId: string) =>
      (await api.post<AdministratorCall>(`/orders/${orderId}/call-administrator`)).data,
    retry: networkRetry,
  });
}

export async function fetchReceipt(orderId: string): Promise<Receipt> {
  return (await api.get<Receipt>(`/payments/${orderId}/receipt`)).data;
}

/** Официант создаёт запрос на печать чека/счёта (уходит на кассу). */
export function useCreateReceiptPrintRequest() {
  return useMutation({
    mutationFn: async (vars: string | { orderId: string; type?: ReceiptPrintType }) => {
      const body = typeof vars === 'string' ? { orderId: vars } : vars;
      return (await api.post<ReceiptPrintRequest>('/receipt-prints', body)).data;
    },
    retry: networkRetry,
  });
}

const printRequestsKey = ['terminal', 'receipt-prints'] as const;

/** What the till may print: the waiters' requests first, then the other bills and receipts. */
export function useReceiptPrintRequests(enabled = true) {
  return useQuery({
    queryKey: printRequestsKey,
    enabled,
    queryFn: async () => (await api.get<ReceiptPrintRequest[]>('/receipt-prints')).data,
    refetchInterval: 60_000,
  });
}

export function useReceiptPrintActions() {
  const cache = useQueryClient();
  const onSettled = () => cache.invalidateQueries({ queryKey: printRequestsKey });
  const send = (action: 'approve' | 'printed' | 'reject') => async (id: string) =>
    (await api.post<ReceiptPrintRequest>(`/receipt-prints/${id}/${action}`)).data;
  return {
    approve: useMutation({ mutationFn: send('approve'), onSettled }),
    printed: useMutation({ mutationFn: send('printed'), onSettled }),
    reject: useMutation({ mutationFn: send('reject'), onSettled }),
  };
}
