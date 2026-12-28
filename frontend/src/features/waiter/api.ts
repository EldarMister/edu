import { queryOptions, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, networkRetry } from '@/lib/api';
import { startWorkShift } from '@/features/settings/start-work-shift';
import type {
  Category,
  Dish,
  Hall,
  Order,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  Receipt,
  AdministratorCall,
  ReceiptPrintRequest,
  ReceiptPrintType,
  WaiterShift,
} from '@/types';
import type { CartLine } from '@/types';

export interface CabinetRecentOrder {
  id: string;
  orderNumber: string;
  source?: Order['source'];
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
  /** Today's date in Bishkek (YYYY-MM-DD): a refund is asked only for orders of this day. */
  today?: string;
}

export { bishkekDay } from '@/features/refunds/refundDay';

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
export function useWaiterRequests() {
  return useQuery({
    queryKey: ['waiter', 'requests'],
    queryFn: async ({ signal }) => (await api.get<WaiterRequest[]>('/orders/my-requests', { signal })).data,
    refetchInterval: 15_000,
  });
}

export function useWaiterCabinet(period: 'day' | 'week' | 'month' = 'week') {
  return useQuery({
    queryKey: ['waiter', 'cabinet', period],
    queryFn: async () => (await api.get<WaiterCabinetData>(`/orders/cabinet?period=${period}`)).data,
  });
}

export type ArchiveFilter = 'all' | 'cash' | 'card' | 'qr' | 'refunds';

type HistoryOrder = CabinetRecentOrder & {
  closedAt?: string | null;
  items?: Pick<Order['items'][number], 'dishNameSnapshot' | 'dishVariantNameSnapshot'>[];
};

export function useWaiterOrderHistory(filter: ArchiveFilter, { dateFrom, dateTo }: { dateFrom?: string; dateTo?: string }) {
  const period = dateFrom && dateTo ? 'custom' : 'all';
  return useInfiniteQuery({
    queryKey: ['orders', 'waiter-history', filter, dateFrom, dateTo],
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam, signal }) => (await api.get<{
      items: HistoryOrder[];
      nextCursor: string | null;
    }>('/orders/history', { params: { cursor: pageParam, filter, period, dateFrom, dateTo }, signal })).data,
    getNextPageParam: (page) => page.nextCursor,
  });
}

/** A closed order in the list of «Архив чеков». */
export interface ArchiveOrder {
  id: string;
  orderNumber: string;
  source: Order['source'];
  orderSourceNameSnapshot: string | null;
  finalAmount: string;
  refundedAmount: string;
  paymentStatus: PaymentStatus;
  status: OrderStatus;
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
  const whose = person ? { [person.kind + 'Id']: person.id } : {};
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

export function useOrderDetails(id: string | null) {
  return useQuery({
    queryKey: ['orders', 'detail', id],
    queryFn: async () => (await api.get<Order>(`/orders/${id}`)).data,
    enabled: !!id,
  });
}

export function useHalls() {
  return useQuery({
    queryKey: ['halls'],
    queryFn: async () => (await api.get<Hall[]>('/halls')).data,
  });
}

export function usePosOrderSources() {
  return useQuery({
    queryKey: ['order-sources', 'pos'],
    queryFn: async ({ signal }) => (await api.get<{ id: string; name: string; visibleOnPos: boolean }[]>('/order-sources/pos', { signal })).data,
  });
}

export function useCategories(orderSourceId?: string | null, orderId?: string) {
  return useQuery({
    queryKey: orderSourceId ? ['categories', orderSourceId, orderId] : ['categories'],
    queryFn: async ({ signal }) => (await api.get<Category[]>('/categories', {
      params: orderSourceId ? { orderSourceId, orderId } : undefined, signal,
    })).data,
  });
}

export function posDishesQuery(orderSourceId?: string | null, orderId?: string) {
  return queryOptions({
    queryKey: orderSourceId ? ['dishes', orderSourceId, orderId] : ['dishes'],
    queryFn: async ({ signal }) => (await api.get<Dish[]>('/dishes', {
      params: orderSourceId ? { orderSourceId, orderId } : undefined, signal,
    })).data,
  });
}

export function useActiveOrders() {
  return useQuery({
    queryKey: ['orders', 'active'],
    queryFn: async () => (await api.get<Order[]>('/orders/active')).data,
  });
}

export function useCurrentShift(enabled = true) {
  return useQuery({
    queryKey: ['waiter', 'shift', 'current'],
    enabled,
    refetchInterval: (query) => query.state.data ? false : 10_000,
    queryFn: async () => (await api.get<WaiterShift | null>('/waiter/shifts/current')).data,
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
    },
  });
}

export function useCloseTable() {
  return useTableMutation((tableId: string) =>
    api.post(`/tables/${tableId}/close`).then((r) => r.data),
  );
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

export function useStartShift() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => startWorkShift<WaiterShift>('/waiter/shifts/start?awaitApproval=true'),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['waiter', 'shift'] });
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

/** Преобразует линии корзины в позиции заказа (учитывает состав сета). */
function linesToItems(lines: CartLine[]) {
  return lines.map((l) => ({
    ...(l.orderItemId ? { id: l.orderItemId } : {}),
    dishId: l.dish.id,
    variantId: l.variant?.id,
    weightGrams: l.weightGrams,
    modifierSelections: l.modifierSelections?.map(({ optionId, quantity }) => ({ optionId, quantity })),
    excludedIngredientIds: l.excludedIngredientIds,
    quantity: l.quantity,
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

export interface DeliveryDetails {
  type: 'delivery';
}

type OrderDestination = { tableId: string; delivery?: never } | { tableId?: never; delivery: DeliveryDetails };

export function useCreateOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: OrderDestination & {
      orderSourceId?: string;
      comment?: string;
      idempotencyKey: string;
      lines: CartLine[];
    }) => {
      const items = linesToItems(payload.lines);
      const { data } = await api.post<Order>(payload.delivery ? '/orders/delivery' : '/orders', {
        ...(payload.delivery ?? { tableId: payload.tableId }),
        orderSourceId: payload.orderSourceId,
        comment: payload.comment?.trim() || undefined,
        idempotencyKey: payload.idempotencyKey,
        items,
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
      const items = linesToItems(payload.lines);
      const { data } = await api.post<Order>(`/orders/${payload.orderId}/items`, {
        idempotencyKey: payload.idempotencyKey,
        items,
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
      const items = linesToItems(payload.lines);
      const { data } = await api.patch<Order>(`/orders/${payload.orderId}`, {
        reason: payload.reason,
        comment: payload.comment?.trim() ?? '',
        items,
      });
      return data;
    },
    retry: networkRetry,
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['orders'] });
      qc.invalidateQueries({ queryKey: ['halls'] });
    },
  });
}

/** Универсальная мутация перехода статуса заказа официантом. */
function useOrderAction(path: (id: string) => string, updateCachedStatusFrom?: Order['status']) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (orderId: string) => (await api.post<Order>(path(orderId))).data,
    retry: networkRetry,
    onSuccess: (updated) => {
      if (!updateCachedStatusFrom) return;
      qc.setQueryData<Order[]>(['orders', 'active'], (current) => current?.map((order) =>
        order.id === updated.id && order.status === updateCachedStatusFrom ? updated : order,
      ));
    },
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
export const useRepeatTickets = () => useMutation({
  mutationFn: async (orderId: string) => (await api.post<{ count: number }>(`/kitchen-tickets/orders/${orderId}/repeat`)).data,
});
/** Заказ Atlas выдан клиенту (самовывоз): отметка уходит в Atlas, и заказ на кассе закрывается сам. */
export const useAtlasComplete = () => useOrderAction((id) => `/orders/${id}/atlas-complete`);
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
export const useToPayment = () => useOrderAction((id) => `/orders/${id}/to-payment`, 'served');
export const useResolvePartialRejection = () => useOrderAction((id) => `/orders/${id}/resolve-partial-rejection`);
export const useClaimQrOrder = () => useOrderAction((id) => `/orders/${id}/claim-qr`);

export type SplitOrderLine = { itemId: string; quantity: number };
type SplitOrderResult = { sourceOrder: Order; newOrder: Order };

export function useSplitOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ orderId, ...payload }: {
      orderId: string;
      items: SplitOrderLine[];
      expectedUpdatedAt: string;
      idempotencyKey: string;
    }) => (await api.post<SplitOrderResult>(`/orders/${orderId}/split`, payload)).data,
    retry: networkRetry,
    onSuccess: async ({ sourceOrder, newOrder }) => {
      const key = ['orders', 'active'];
      await qc.cancelQueries({ queryKey: key });
      qc.setQueryData<Order[]>(key, (current = []) => [
        ...current.filter((order) => order.id !== sourceOrder.id && order.id !== newOrder.id),
        ...[sourceOrder, newOrder].filter((order) => order.status !== 'paid' && order.status !== 'cancelled'),
      ]);
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['orders'] });
      void qc.invalidateQueries({ queryKey: ['halls'] });
      void qc.invalidateQueries({ queryKey: ['waiter', 'shift'] });
    },
  });
}

/** Перенос выбранных блюд на другой стол: в его заказ или, если стол свободен, в новый. */
export function useMoveOrderItems() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ orderId, ...payload }: {
      orderId: string;
      targetTableId: string;
      items: SplitOrderLine[];
      idempotencyKey: string;
    }) => (await api.post<{ sourceOrder: Order; targetOrder: Order }>(`/orders/${orderId}/move-items`, payload)).data,
    retry: networkRetry,
    onSuccess: async ({ sourceOrder, targetOrder }) => {
      const key = ['orders', 'active'];
      await qc.cancelQueries({ queryKey: key });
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
    mutationFn: async (payload: { orderId: string; itemId: string }) =>
      (await api.post<Order>(`/orders/${payload.orderId}/rejected-items/${payload.itemId}/remove`)).data,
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
    /** Без quantity отменяется вся строка; expectedQuantity — сколько порций видел сотрудник. */
    mutationFn: async ({ orderId, itemId, ...body }: { orderId: string; itemId: string; reason: string; quantity?: number; expectedQuantity?: number }) =>
      (await api.post<Order>(`/orders/${orderId}/items/${itemId}/cancel`, body)).data,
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
    mutationFn: async (payload: { orderId: string; itemId: string; line: CartLine }) => {
      const [item] = linesToItems([payload.line]);
      const { data } = await api.post<Order>(`/orders/${payload.orderId}/rejected-items/${payload.itemId}/replace`, { item });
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

export function useCancelOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { orderId: string; reason?: string }) =>
      (await api.post<Order>(`/orders/${payload.orderId}/cancel`, { reason: payload.reason })).data,
    retry: networkRetry,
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

export function usePay() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      orderId: string;
      method: PaymentMethod;
      expectedAmount: number;
      promotionId?: string;
      birthdayConfirmed?: boolean;
      clientId?: string;
      bonuses?: number;
      cashAmount?: number;
      qrAmount?: number;
      cardAmount?: number;
      splitPayments?: { method: Exclude<PaymentMethod, 'mixed'>; amount: number }[];
    }) => (await api.post<Order>('/payments', payload)).data,
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['orders'] });
      qc.invalidateQueries({ queryKey: ['halls'] });
      qc.invalidateQueries({ queryKey: ['waiter', 'shift'] });
    },
  });
}

export async function fetchReceipt(orderId: string): Promise<Receipt> {
  return (await api.get<Receipt>(`/payments/${orderId}/receipt`)).data;
}

/**
 * Официант создаёт запрос на печать чека (уходит на кассу).
 * Тип `receipt` — обычный чек, `preliminary` — счёт.
 */
export function useCreateReceiptPrintRequest() {
  return useMutation({
    mutationFn: async (vars: string | { orderId: string; type?: ReceiptPrintType }) => {
      const body = typeof vars === 'string' ? { orderId: vars } : vars;
      return (await api.post<ReceiptPrintRequest>('/receipt-prints', body)).data;
    },
    retry: networkRetry,
  });
}
