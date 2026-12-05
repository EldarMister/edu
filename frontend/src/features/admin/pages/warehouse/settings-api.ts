import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { WriteoffReason } from './stock-documents-api';
import { financeKey } from '../finance/api';
export interface Supplier {
  id: string;
  number?: number;
  registrationCode?: string | null;
  name: string;
  phone: string | null;
  email: string | null;
  note: string | null;
  isActive: boolean;
  address?: string | null;
  taxId?: string | null;
  purchaseCount?: number;
}
const KEY = ['admin', 'warehouse'] as const;
export function useWarehouseLocationValuation(enabled: boolean) {
  return useQuery({
    enabled,
    queryKey: [...KEY, 'locations', 'valuation'],
    queryFn: async () => (await api.get<{
      warehouseId: string; stockValue: number; unknownCount: number;
      stockValueWithVat?: number | null; stockValueWithoutVat?: number | null;
      knownStockValueWithVat?: number; knownStockValueWithoutVat?: number; inputVatKnown?: boolean;
    }[]>('/admin/warehouse/locations/valuation')).data,
  });
}

export function useSuppliers(enabled = true, includeInactive = false) {
  return useQuery({
    enabled,
    queryKey: includeInactive ? [...KEY, 'suppliers', 'with-archived'] : [...KEY, 'suppliers'],
    queryFn: async () => (await api.get<Supplier[]>('/admin/warehouse/suppliers', {
      params: includeInactive ? { includeInactive: true } : undefined,
    })).data,
  });
}

export function useSupplierSettlements(enabled: boolean) {
  return useQuery({
    enabled,
    queryKey: [...KEY, 'suppliers', 'settlements'],
    queryFn: async () => (await api.get<{
      supplierId: string; purchaseTotal: number; purchaseTotalWithoutTax: number; knownDebt: number; missingSettlementCount: number;
    }[]>('/admin/warehouse/suppliers/settlements')).data,
  });
}
export function useSupplierMutations() {
  const qc = useQueryClient();
  const invalidate = () => qc.invalidateQueries({ queryKey: KEY });
  const save = useMutation({
    mutationFn: async ({
      id,
      ...body
    }: {
      id?: string;
      name: string;
      phone?: string;
      email?: string;
      note?: string;
      address?: string;
      taxId?: string;
      registrationCode?: string;
    }) =>
      (id
        ? await api.patch<Supplier>(`/admin/warehouse/suppliers/${id}`, body)
        : await api.post<Supplier>('/admin/warehouse/suppliers', body)
      ).data,
    onSuccess: invalidate,
  });
  const archive = useMutation({
    mutationFn: (id: string) => api.delete(`/admin/warehouse/suppliers/${id}`),
    onSuccess: invalidate,
  });
  return { save, archive };
}
export interface WarehousePolicy {
  expenseWriteoffReasons?: WriteoffReason[];
  warehouseProductionEnabled: boolean;
  warehouseProcessingEnabled: boolean;
  productionInUse: boolean;
  processingInUse: boolean;
  allowNegativeIngredientStock: boolean;
  warning: string;
  valuationRule: string;
}
export function useWarehousePolicy(enabled = true) {
  return useQuery({
    enabled,
    queryKey: [...KEY, 'policy'],
    queryFn: async () => (await api.get<WarehousePolicy>('/admin/warehouse/policy')).data,
  });
}
export function useUpdateWarehousePolicy() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Partial<Pick<WarehousePolicy, 'allowNegativeIngredientStock' | 'warehouseProductionEnabled' | 'warehouseProcessingEnabled' | 'expenseWriteoffReasons'>>) =>
      api.patch('/admin/warehouse/policy', body),
    onSuccess: async (_, changes) => {
      await qc.invalidateQueries({ queryKey: KEY });
      if (changes.expenseWriteoffReasons) await qc.invalidateQueries({ queryKey: [...financeKey, 'profit-loss'] });
    },
  });
}
