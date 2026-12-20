// Port of the API of PWA features/admin/pages/CashRegistersPage.tsx («Персонал → Кассы», owner only).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { cashShiftKey, financeKey } from '@/features/finance/api';

/** A till of the cafe: its own drawer and cash shifts; a device picks the till it is in the till's «Функции». */
export interface CashRegister {
  id: string;
  number: number;
  name: string;
  shiftOpen: boolean;
  accountName: string | null;
}

export const cashRegistersKey = ['admin', 'cash-registers'] as const;
const endpoint = '/admin/cash-registers';

export function useCashRegisters(enabled = true) {
  return useQuery({
    queryKey: cashRegistersKey, enabled,
    queryFn: async () => (await api.get<CashRegister[]>(endpoint)).data,
  });
}

/** A till changed: its list, the cash shifts (their till names) and finance (its drawer account). */
function useRegisterChanges() {
  const client = useQueryClient();
  return () => Promise.all([
    client.invalidateQueries({ queryKey: cashRegistersKey }),
    client.invalidateQueries({ queryKey: cashShiftKey }),
    client.invalidateQueries({ queryKey: financeKey }),
  ]);
}

/** An empty name lets the server number the till («Касса 2»). */
export function useSaveCashRegister(register?: CashRegister) {
  const changed = useRegisterChanges();
  return useMutation({
    mutationFn: async (name: string) => {
      const body = { name: name.trim() || undefined };
      return register ? api.patch(`${endpoint}/${register.id}`, body) : api.post(endpoint, body);
    },
    onSuccess: changed,
  });
}

export function useRemoveCashRegister(register: CashRegister) {
  const changed = useRegisterChanges();
  return useMutation({
    mutationFn: () => api.delete(`${endpoint}/${register.id}`),
    onSuccess: changed,
  });
}
