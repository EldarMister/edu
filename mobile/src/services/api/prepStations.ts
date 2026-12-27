import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { Order, PrepStationEntry } from '@/types';

/** Как станция получает заказы: на планшет, на планшет и бегунком, только бегунком. */
export type StationOrderMode = 'screen' | 'both' | 'tickets';

/** PWA kitchen/stations.ts PreparationStation; a server before the tickets sends neither of the two fields. */
export interface PreparationStation extends PrepStationEntry {
  orderMode?: StationOrderMode;
  /** Когда программа печати в последний раз спрашивала бегунки этой станции. */
  ticketsAskedAt?: string | null;
}

const stationKey = ['prep-stations'];
const defaultStations: PreparationStation[] = [
  { id: 'kitchen', name: 'Кухня', isActive: true, isBuiltIn: true },
  { id: 'bar', name: 'Бар', isActive: true, isBuiltIn: true },
];

export function usePrepStations(enabled = true) {
  const query = useQuery({
    queryKey: stationKey,
    queryFn: async () => (await api.get<PreparationStation[]>('/prep-stations')).data,
    staleTime: 60_000,
    enabled,
  });
  return { ...query, stations: query.data ?? defaultStations };
}

export function usePrepStationMutations() {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: stationKey });
  const create = useMutation({
    mutationFn: async (input: { name: string; orderMode?: StationOrderMode }) =>
      (await api.post<PreparationStation>('/prep-stations', input)).data,
    onSuccess: refresh,
  });
  const update = useMutation({
    mutationFn: async ({ id, ...patch }: { id: string; name?: string; isActive?: boolean; orderMode?: StationOrderMode }) =>
      (await api.patch<PreparationStation>(`/prep-stations/${encodeURIComponent(id)}`, patch)).data,
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: async ({ id, confirmation }: { id: string; confirmation: string }) =>
      (await api.delete<{ ok: true }>(`/prep-stations/${encodeURIComponent(id)}`, { data: { confirmation } })).data,
    onSuccess: () => Promise.all([
      refresh(), qc.invalidateQueries({ queryKey: ['admin', 'warehouse', 'locations'] }),
    ]),
  });
  return { create, update, remove };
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

export function prepStationOptions(stations: PrepStationEntry[], selected?: string) {
  // PWA kitchen/stations.ts routingOptions: archived stations are marked, an unknown selection stays visible.
  const options: { value: string; label: string; translate?: boolean }[] = stations
    .filter((station) => station.isActive || station.id === selected)
    .map((station) => station.isActive
      ? { value: station.id, label: station.name, translate: station.isBuiltIn }
      : { value: station.id, label: `${station.name} (архив)`, translate: false });
  if (selected && selected !== 'none' && !options.some((option) => option.value === selected)) {
    options.push({ value: selected, label: 'Недоступная станция' });
  }
  return [...options, { value: 'none', label: 'Без отправки' }];
}
