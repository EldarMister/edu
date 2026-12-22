import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { PreparationRecipe, PreparationRecipeInput } from './warehouse';
import type { UnitCode } from './warehouseUnits';

const warehouseKey = ['admin', 'warehouse'] as const;
const productionKey = [...warehouseKey, 'production'] as const;
const path = '/admin/warehouse/preparation';

export interface ProductionBatch {
  id: string;
  warehouseId: string;
  ingredientName: string;
  plannedQuantity: number;
  actualQuantity: number;
  yieldDifference: number;
  unit: UnitCode;
  totalCost: number | null;
  producedAt: string;
  expiresAt: string | null;
  batchNumber: string | null;
  reversedAt?: string | null;
  reverseReason?: string | null;
  /** Detail endpoint only: why the batch can no longer be reversed. */
  reversalBlockedReason?: string;
  warehouseName?: string | null;
  actorName?: string | null;
  comment?: string | null;
  items: {
    actual?: {
      ingredientId: string;
      name: string;
      quantity: number;
      unit: UnitCode;
      cost: string | null;
    }[];
  } | null;
}

export interface ProduceInput {
  id: string;
  warehouseId: string;
  quantity: number;
  plannedQuantity: number;
  unit: UnitCode;
  requestKey: string;
  batchNumber?: string;
  comment?: string;
  expiresAt?: string;
  items?: { ingredientId: string; quantity: number; unit: UnitCode }[];
}

type PreparationCardInput = PreparationRecipeInput & {
  id?: string;
  expectedUpdatedAt?: string;
  kind?: PreparationRecipe['kind'];
  name: string;
  unit: UnitCode;
  category: string | null;
  mode: 'virtual' | 'stocked';
  instructions: string;
  requestKey: string;
};

export function useSavePreparationCard() {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: PreparationCardInput) => (
      id ? api.put<PreparationRecipe>(path + '/' + encodeURIComponent(id) + '/card', body)
        : api.post<PreparationRecipe>(path + '/card', body)
    ).then(({ data }) => data),
    onSuccess: () => cache.invalidateQueries({ queryKey: warehouseKey }),
  });
}

export type ProductionJournalRow = ProductionBatch & { warehouseName?: string | null; actorName?: string | null; comment?: string | null };

/** PWA downloadProductionRegister: the workbook of the filtered journal with the chosen columns. */
export function productionRegisterUrl(filters: { warehouseId?: string; search?: string; from?: string; to?: string; status?: string; sort: 'asc' | 'desc' },
  columns: string[]) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
  params.set('columns', columns.join(','));
  return path + '/journal/export.xlsx?' + params;
}

/** PWA ProductionList: one server page of the journal with period, status and date order. */
export function useProductionJournalPage(params: { warehouseId?: string; search?: string; from?: string; to?: string;
  status?: string; sort: 'asc' | 'desc'; page: number; pageSize: number }, enabled = true) {
  return useQuery({
    queryKey: [...productionKey, 'journal', params],
    enabled,
    queryFn: () => api.get<{ rows: ProductionJournalRow[]; totalRows: number; page: number }>(path + '/journal', { params })
      .then(({ data }) => data),
  });
}

export function useProductionJournal(warehouseId?: string, enabled = true) {
  return useQuery({
    queryKey: [...productionKey, 'journal', warehouseId],
    enabled,
    queryFn: () => api.get<ProductionBatch[]>(path + '/batches', { params: { warehouseId } }).then(({ data }) => data),
  });
}

export function useProductionBatch(id: string) {
  return useQuery({
    queryKey: [...productionKey, 'batch', id],
    queryFn: () => api.get<ProductionBatch>(path + '/batches/' + encodeURIComponent(id)).then(({ data }) => data),
  });
}

export function useProductionHistory(id: string) {
  return useQuery({
    queryKey: [...productionKey, 'history', id],
    queryFn: () => api.get<ProductionBatch[]>(path + '/' + encodeURIComponent(id) + '/batches').then(({ data }) => data),
  });
}

export function useProductionMutations() {
  const cache = useQueryClient();
  function invalidate(batch: ProductionBatch) {
    cache.setQueryData([...productionKey, 'batch', batch.id], batch);
    return cache.invalidateQueries({ queryKey: warehouseKey });
  }
  const produce = useMutation({
    mutationFn: ({ id, ...body }: ProduceInput) =>
      api.post<{ batchId: string; totalCost: number | null }>(path + '/' + encodeURIComponent(id) + '/batches', body).then(({ data }) => data),
    onSuccess: () => cache.invalidateQueries({ queryKey: warehouseKey }),
  });
  const reverse = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      api.post<ProductionBatch>(path + '/batches/' + encodeURIComponent(id) + '/reverse', { reason }).then(({ data }) => data),
    onSuccess: invalidate,
  });
  return { produce, reverse };
}
