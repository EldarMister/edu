import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { PrepStationEntry } from '@/types';

const stationKey = ['prep-stations'];
const defaultStations: PrepStationEntry[] = [
  { id: 'kitchen', name: 'Кухня', isActive: true, isBuiltIn: true },
  { id: 'bar', name: 'Бар', isActive: true, isBuiltIn: true },
];

export function usePrepStations(enabled = true) {
  const query = useQuery({
    queryKey: stationKey,
    queryFn: async () => (await api.get<PrepStationEntry[]>('/prep-stations')).data,
    staleTime: 60_000,
    enabled,
  });
  return { ...query, stations: query.data ?? defaultStations };
}

export function usePrepStationMutations() {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: stationKey });
  const create = useMutation({
    mutationFn: async (name: string) =>
      (await api.post<PrepStationEntry>('/prep-stations', { name })).data,
    onSuccess: refresh,
  });
  const update = useMutation({
    mutationFn: async ({ id, ...patch }: { id: string; name?: string; isActive?: boolean }) =>
      (await api.patch<PrepStationEntry>(`/prep-stations/${encodeURIComponent(id)}`, patch)).data,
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
