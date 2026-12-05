import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { UnitCode } from './units';
import { downloadWarehouseWorkbook } from './stock-documents-api';
const KEY = ['admin', 'warehouse'] as const;
export interface PackageUnit {
  id: string;
  number?: number;
  name: string;
  unit: UnitCode;
  quantity: number;
  isActive: boolean;
}
export function usePackages() {
  return useQuery({
    queryKey: [...KEY, 'packages'],
    queryFn: async () => (await api.get<PackageUnit[]>('/admin/warehouse/packages')).data,
  });
}
export function usePackageMutations() {
  const qc = useQueryClient();
  const invalidate = () => qc.invalidateQueries({ queryKey: KEY });
  return {
    save: useMutation({
      mutationFn: async ({ id, ...body }: { id?: string; name: string; unit: UnitCode; quantity: number }) =>
        (id
          ? await api.patch(`/admin/warehouse/packages/${id}`, body)
          : await api.post('/admin/warehouse/packages', body)
        ).data,
      onSuccess: invalidate,
    }),
    archive: useMutation({
      mutationFn: (id: string) => api.delete(`/admin/warehouse/packages/${id}`),
      onSuccess: invalidate,
    }),
  };
}
export interface ProcessingRow {
  ingredientId: string;
  warehouseId: string;
  quantity: number;
  unit: UnitCode;
  costSharePercent?: number;
  ingredientName?: string;
  name?: string;
  warehouseName?: string;
  unitCost?: number | null;
  lineCost?: number | null;
}
export interface ProcessingDocument {
  id: string;
  date: string;
  effectiveAt?: string | null;
  note: string | null;
  status: 'draft' | 'posted' | 'reversed';
  revision: number;
  totalCost: number | null;
  inputs: ProcessingRow[];
  outputs: ProcessingRow[];
  createdAt: string;
  postedAt?: string | null;
  reversedAt?: string;
  reversalReason?: string;
  reversalBlockedReason?: string | null;
}
export interface ProcessingBody {
  effectiveAt?: string | null;
  note: string;
  inputs: ProcessingRow[];
  outputs: ProcessingRow[];
}
export async function downloadProcessingRegister(ids: string[], columns: string[]) {
  const response = await api.post<Blob>('/admin/warehouse/processing/register.xlsx', { ids, columns }, { responseType: 'blob' });
  downloadWarehouseWorkbook(response.data, 'Переработки.xlsx');
}

export async function downloadProcessingAct(id: string) {
  const response = await api.get<Blob>(`/admin/warehouse/processing/${encodeURIComponent(id)}/act.xlsx`, { responseType: 'blob' });
  downloadWarehouseWorkbook(response.data, `Акт переработки ${id.slice(0, 8)}.xlsx`);
}

export function useProcessing(params: { warehouseId?: string; search?: string; from?: string; to?: string }) {
  return useQuery({
    queryKey: [...KEY, 'processing', params],
    queryFn: async () =>
      (await api.get<ProcessingDocument[]>('/admin/warehouse/processing', { params })).data,
  });
}
export function useProcessingDocument(id?: string) {
  return useQuery({
    enabled: !!id,
    queryKey: [...KEY, 'processing-document', id],
    queryFn: async () => (await api.get<ProcessingDocument>(`/admin/warehouse/processing/${id}`)).data,
  });
}
export function useProcessingMutations() {
  const qc = useQueryClient();
  const invalidate = () => qc.invalidateQueries({ queryKey: KEY });
  return {
    save: useMutation({
      mutationFn: async ({
        id,
        revision,
        requestKey,
        complete,
        ...body
      }: ProcessingBody & { id?: string; revision?: number; requestKey?: string; complete?: boolean }) => {
        if (!id)
          return (
            await api.post<ProcessingDocument>('/admin/warehouse/processing', {
              ...body,
              requestKey,
              complete,
            })
          ).data;
        return (
          await api.patch<ProcessingDocument>(`/admin/warehouse/processing/${id}`, { ...body, revision, complete })
        ).data;
      },
      onSuccess: invalidate,
    }),
    reverse: useMutation({
      mutationFn: ({ id, ...body }: { id: string; revision: number; note: string }) =>
        api.post(`/admin/warehouse/processing/${id}/reverse`, body),
      onSuccess: invalidate,
    }),
  };
}
