import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useSocketEvent } from '@/lib/socket';
import { useAuth } from '@/store/auth';
import type { Order } from '@/types';

/** Как станция получает заказы: на планшет, на планшет и бегунком, только бегунком. */
export type StationOrderMode = 'screen' | 'both' | 'tickets';

export interface PreparationStation {
  id: string;
  name: string;
  isActive: boolean;
  isBuiltIn: boolean;
  orderMode?: StationOrderMode;
  /** Когда программа печати в последний раз спрашивала бегунки этой станции. */
  ticketsAskedAt?: string | null;
}

const defaults: PreparationStation[] = [
  { id: 'kitchen', name: 'Кухня', isActive: true, isBuiltIn: true },
  { id: 'bar', name: 'Бар', isActive: true, isBuiltIn: true },
];

export function usePreparationStations(enabled = true) {
  const userId = useAuth((state) => state.user?.id);
  return useQuery({
    queryKey: ['prep-stations', userId],
    queryFn: async () => (await api.get<PreparationStation[]>('/prep-stations')).data,
    placeholderData: defaults,
    staleTime: 30_000,
    enabled: enabled && !!userId,
  });
}

export function usePreparationStationUpdates() {
  const qc = useQueryClient();
  useSocketEvent('settings:updated', () => {
    void qc.invalidateQueries({ queryKey: ['prep-stations'] });
  }, [qc]);
}

const PENDING = ['new', 'accepted', 'cooking'];
const IN_KITCHEN = ['sent_to_kitchen', 'accepted_by_kitchen', 'cooking', 'partially_rejected'];

/**
 * Блюда цехов, где заказы получают только бегунком: готовность там никто не отмечает, поэтому подать их можно сразу.
 * Те же правила проверяет сервер (`ticketDishes` в order-policy.ts).
 */
export function ticketDishes(order: Pick<Order, 'items' | 'status' | 'source'>, stations: PreparationStation[] = []) {
  const byTicket = new Set(stations.filter((station) => station.orderMode === 'tickets').map((station) => station.id));
  const pending = order.items.filter((item) => PENDING.includes(item.status));
  const dishes = IN_KITCHEN.includes(order.status) ? pending.filter((item) => byTicket.has(item.prepStation ?? '')) : [];
  const only = dishes.length > 0 && dishes.length === pending.length;
  // На вынос отдают, когда готово всё; за столом блюда подают по мере готовности.
  return { any: dishes.length > 0, servable: order.source === 'delivery' || order.source === 'pickup' ? only : dishes.length > 0 };
}

/** В заказе есть блюда, которые печатаются бегунком. */
export function hasTickets(order: Pick<Order, 'items'>, stations: PreparationStation[] = []) {
  const printed = new Set(stations.filter((station) => (station.orderMode ?? 'screen') !== 'screen').map((station) => station.id));
  return order.items.some((item) => !['cancelled', 'rejected'].includes(item.status) && printed.has(item.prepStation ?? ''));
}

export function useSavePreparationStation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...patch }: { id?: string; name?: string; isActive?: boolean; orderMode?: StationOrderMode }) =>
      (await (id ? api.patch<PreparationStation>(`/prep-stations/${id}`, patch) : api.post<PreparationStation>('/prep-stations', patch))).data,
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['prep-stations'] });
    },
  });
}

export function useRemovePreparationStation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, confirmation }: { id: string; confirmation: string }) =>
      (await api.delete<{ ok: true }>(`/prep-stations/${encodeURIComponent(id)}`, { data: { confirmation } })).data,
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['prep-stations'] }),
        qc.invalidateQueries({ queryKey: ['admin', 'warehouse', 'locations'] }),
      ]);
    },
  });
}

export function routingOptions(stations: PreparationStation[], selected?: string | null) {
  const options = stations.filter((station) => station.isActive || station.id === selected).map((station) => ({
    value: station.id,
    label: station.isActive ? station.name : `${station.name} (архив)`,
  }));
  if (selected && selected !== 'none' && !options.some((option) => option.value === selected)) {
    options.push({ value: selected, label: 'Недоступная станция' });
  }
  return [...options, { value: 'none', label: 'Без отправки' }];
}
