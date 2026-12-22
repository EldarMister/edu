// Port of the API of PWA features/settings/OrderSourceSettings.tsx and MenuOrderSourceFields.tsx:
// named order sources (aggregators etc.) the cafe manages in «Настройки → Заказы».
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export interface OrderSource {
  id: string;
  name: string;
  visibleOnPos: boolean;
}
export type OrderSourceDetails = Pick<OrderSource, 'name' | 'visibleOnPos'>;

const settingsPath = '/admin/settings/order-sources';
export const orderSourcesKey = ['settings', 'order-sources'] as const;
export const orderSourceCatalogKey = ['admin', 'order-source-catalog'] as const;
export const posOrderSourcesKey = ['order-sources', 'pos'] as const;

/** «Настройки → Заказы»: every source of the cafe (needs sections.settings). */
export function useOrderSources() {
  return useQuery({ queryKey: orderSourcesKey, queryFn: async () => (await api.get<OrderSource[]>(settingsPath)).data });
}

/** The menu editors' list of sources (needs sections.menu); an older server has no such endpoint. */
export function useOrderSourceCatalog(enabled = true) {
  return useQuery({
    queryKey: orderSourceCatalogKey, enabled,
    queryFn: async () => (await api.get<OrderSource[]>('/order-sources/catalog')).data,
  });
}

/** The sources a waiter or a cashier picks for a new order; an older server has no such endpoint (no choice then). */
export function usePosOrderSources(enabled = true) {
  return useQuery({
    queryKey: posOrderSourcesKey, enabled, retry: false,
    queryFn: async ({ signal }) => (await api.get<OrderSource[]>('/order-sources/pos', { signal })).data,
  });
}

export type OrderSourceChange = { id: string; remove: true } | { id?: string; data: Partial<OrderSourceDetails> };

export function useChangeOrderSource() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (action: OrderSourceChange) => {
      if ('remove' in action) return api.delete(`${settingsPath}/${action.id}`);
      return action.id ? api.patch(`${settingsPath}/${action.id}`, action.data) : api.post(settingsPath, action.data);
    },
    onSuccess: () => Promise.all([
      client.invalidateQueries({ queryKey: orderSourcesKey }),
      client.invalidateQueries({ queryKey: orderSourceCatalogKey }),
      client.invalidateQueries({ queryKey: posOrderSourcesKey }),
    ]),
  });
}
