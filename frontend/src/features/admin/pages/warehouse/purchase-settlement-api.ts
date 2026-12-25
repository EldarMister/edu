import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { cashShiftKey, financeKey } from '../finance/api';
import type { PurchasePaymentStatus } from './api';

export const purchasePaymentLabels: Record<PurchasePaymentStatus | 'returned', string> = {
  untracked: 'Требует сверки', unpaid: 'Не оплачена', partly_paid: 'Частично оплачена', paid: 'Оплачена', overpaid: 'Переплата', returned: 'Возвращена',
};

const warehouseKey = ['admin', 'warehouse'] as const;
const base = '/admin/warehouse/purchases';

export function usePurchaseSettlementAccounts(enabled: boolean) {
  return useQuery({
    enabled,
    queryKey: [...warehouseKey, 'purchase-settlement-accounts'],
    queryFn: async () => (await api.get<{ id: string; name: string }[]>(`${base}/settlement/accounts`)).data,
  });
}

export function useReconcilePurchase(purchaseId: string) {
  const query = useQueryClient();
  const url = `${base}/${purchaseId}`;
  async function invalidate() {
    await Promise.all([warehouseKey, financeKey, cashShiftKey].map((queryKey) => query.invalidateQueries({ queryKey })));
  }
  return useMutation({
    mutationFn: (input: { paidAmount: number; reason: string }) => api.post(`${url}/settlement/reconcile`, input),
    onSuccess: invalidate,
  });
}
