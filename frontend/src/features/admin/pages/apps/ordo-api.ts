import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { loyaltyKey } from '../marketing/loyalty-api';

export interface OrdoStatus { connected: boolean; connectedAt: string | null }

/** Карточка заведения в приложении гостя: пустое поле берётся из общих настроек. */
export interface OrdoCafeInput {
  displayName: string | null;
  address: string | null;
  lat: number | null;
  lng: number | null;
  /** data URL; не передан — логотип не менялся, null — убрать свой. */
  logoData?: string | null;
  /** Шапка — так же. */
  coverData?: string | null;
}

export interface OrdoCabinet {
  cafe: Omit<OrdoCafeInput, 'logoData' | 'coverData'> & { hasLogo: boolean };
  /** Что гость видит сейчас. */
  shown: { id: string; name: string; address: string; lat: number | null; lng: number | null } | null;
  /** data URL логотипа, который видит гость. */
  logo: string | null;
  /** Фотография вверху страницы заведения. */
  cover: string | null;
  group: { name: string; program: 'bonus' | 'discount'; percent: number };
  totals: { clients: number; fromApp: number; balance: number; earned: number; spent: number };
}

const BASE = '/admin/loyalty/app';
const statusKey = [...loyaltyKey, 'app', 'status'] as const;
const cabinetKey = [...loyaltyKey, 'app', 'cabinet'] as const;

export function useOrdoStatus(enabled = true) {
  return useQuery({ queryKey: statusKey, enabled, queryFn: async () => (await api.get<OrdoStatus>(BASE + '/status')).data });
}

export function useOrdoCabinet(enabled = true) {
  return useQuery({ queryKey: cabinetKey, enabled, queryFn: async () => (await api.get<OrdoCabinet>(BASE)).data });
}

/** Подключение открывает разделы «Маркетинга», поэтому всё о клиентах перечитывается. */
export function useOrdoMutations() {
  const client = useQueryClient();
  const onSuccess = (data: OrdoStatus) => {
    client.setQueryData(statusKey, data);
    void client.invalidateQueries({ queryKey: loyaltyKey });
  };
  return {
    connect: useMutation({ mutationFn: async () => (await api.post<OrdoStatus>(BASE + '/connect')).data, onSuccess }),
    disconnect: useMutation({ mutationFn: async () => (await api.post<OrdoStatus>(BASE + '/disconnect')).data, onSuccess }),
    saveCafe: useMutation({
      mutationFn: async (input: OrdoCafeInput) => (await api.put<OrdoCabinet>(BASE + '/cafe', input)).data,
      onSuccess: (data: OrdoCabinet) => client.setQueryData(cabinetKey, data),
    }),
  };
}
