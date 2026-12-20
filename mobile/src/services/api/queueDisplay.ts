// Port of PWA features/admin/pages/apps/queue-api.ts: the «Табло заказов» app of the «Приложения» section.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { WEB_URL } from '@/config/env';

export type QueueDisplayMode = 'table' | 'number';

export interface QueueDisplayStatus {
  connected: boolean;
  mode: QueueDisplayMode;
  /** Короткий код ссылки для монитора: /q/<code>. Сохраняется и после отключения. */
  code: string | null;
}

const BASE = '/admin/queue-display';
const statusKey = ['admin', 'queue-display', 'status'] as const;

/** Ссылка табло для монитора или ТВ в зале. */
export function queueDisplayLink(code: string | null | undefined) {
  return code ? `${WEB_URL}/q/${code}` : null;
}

export function useQueueDisplayStatus(enabled = true) {
  return useQuery({
    queryKey: statusKey,
    enabled,
    queryFn: async () => (await api.get<QueueDisplayStatus>(`${BASE}/status`)).data,
  });
}

/** Подключить и отключить табло, сменить режим. Настройки кафе перечитываются: флаг табло живёт в них. */
export function useQueueDisplayMutations() {
  const qc = useQueryClient();
  const onSuccess = (data: QueueDisplayStatus) => {
    qc.setQueryData(statusKey, data);
    void qc.invalidateQueries({ queryKey: ['settings'] });
  };
  return {
    connect: useMutation({
      mutationFn: async () => (await api.post<QueueDisplayStatus>(`${BASE}/connect`)).data,
      onSuccess,
    }),
    disconnect: useMutation({
      mutationFn: async () => (await api.post<QueueDisplayStatus>(`${BASE}/disconnect`)).data,
      onSuccess,
    }),
    setMode: useMutation({
      mutationFn: async (mode: QueueDisplayMode) => (await api.patch<QueueDisplayStatus>(BASE, { mode })).data,
      onSuccess,
    }),
  };
}
