import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { UnitCode } from './warehouseUnits';
import type { WarehouseItemKind } from './warehouse';

export type StockDocumentKind = 'inventory' | 'writeoff' | 'transfer' | 'supplier_return';
export type StockInventoryMode = 'full' | 'partial';
export type StockDocumentReason = 'spoilage' | 'expired' | 'damage' | 'staff_meal' | 'tasting' | 'household' | 'other';
export interface WriteoffReasonOption { id: string; label: string; expense?: boolean; custom?: boolean; archived?: boolean }
export type ExportableStockDocument = 'inventory' | 'transfer';
export type StockDocumentStatus = 'draft' | 'submitted' | 'posted' | 'reversed';

export interface StockDocumentItem {
  ingredientId: string;
  name: string;
  unit: string;
  expected: number | null;
  quantity: number | null;
  difference: number | null;
  value: number | null;
  unitCost?: number | null;
  costKnown?: boolean;
  /** Posted transfer line with and without input VAT (dev servers); null — «Требует сверки». */
  amountWithVat?: number | null;
  amountWithoutVat?: number | null;
}

export interface InventoryContext {
  cutoffAt: string;
  rows: {
    ingredientId: string;
    lastCountAt: string | null;
    openingQuantity: number;
    incomingQuantity: number;
    consumptionQuantity: number;
    writeoffQuantity: number;
    otherQuantity: number;
    lastCountId?: string | null;
    movementCount?: number;
    movements?: { id: string; sourceType: string; sourceId: string | null; createdAt: string;
      actorName: string | null; comment: string | null; change: number; bucket: string }[];
  }[];
}

export interface WriteoffSourceInput {
  sourceLineId: string;
  kind: 'ingredient' | 'dish';
  sourceId: string;
  variantId?: string;
  packageId?: string;
  packageSnapshotLineId?: string;
  quantity: number;
  unit?: UnitCode;
  recipeSignature?: string;
  details?: string;
}

export interface WriteoffSourceLine extends Omit<WriteoffSourceInput, 'unit'> {
  name: string;
  unit: string;
  unitCode: UnitCode;
  recipeSignature: string;
  packageName?: string;
  packageQuantity?: number;
  packageUnit?: UnitCode;
  packageFactor?: number;
  physicalQuantity?: number;
  parts: {
    ingredientId: string;
    name: string;
    quantity: number;
    unit: string;
    unitCode: UnitCode;
    availableQuantity?: number;
    unitCost: number | null;
    total: number | null;
  }[];
  total: number | null;
}

export interface WriteoffOptions {
  ingredients: {
    id: string; name: string; category: string | null; unit: string; unitCode: UnitCode;
    kind: WarehouseItemKind; preparationMode: 'stocked' | 'virtual';
  }[];
  dishes: { id: string; name: string; category: string | null; isWeighted: boolean; unitCode: 'pcs' | 'g' | 'ml';
    variants: { id: string; name: string }[] }[];
}

export interface WriteoffPreview { sourceLines: WriteoffSourceLine[]; total: number | null }
export interface WriteoffFileLine { name: string; unit: string; quantity: number | null; details?: string }

export interface StockDocument {
  id: string;
  warehouseId: string;
  kind: StockDocumentKind;
  mode: StockInventoryMode | null;
  reason: StockDocumentReason | null;
  writeoffReasonId?: string | null;
  reasonLabel?: string | null;
  note: string | null;
  status: StockDocumentStatus;
  revision: number;
  createdAt: string;
  submittedAt: string | null;
  postedAt: string | null;
  reopenedAt?: string | null;
  deletedAt?: string | null;
  reversalBlockedReason?: string | null;
  countedAt: string | null;
  effectiveAt: string | null;
  /** Inventories on dev servers: when the counted period starts (the previous count). */
  periodStartAt?: string | null;
  destinationWarehouseId: string | null;
  sourcePurchaseId: string | null;
  reversedAt: string | null;
  reversedByName: string | null;
  reversalReason: string | null;
  createdByName: string | null;
  submittedByName: string | null;
  postedByName: string | null;
  itemsCount: number;
  productNames?: string[];
  writeoffProducts?: { kind: 'ingredient' | 'dish'; sourceId: string; name: string }[];
  categories?: string[];
  varianceValue: number | null;
  /** Transfer value with and without input VAT (dev servers); null on a posted transfer means «Требует сверки». */
  amountWithVat?: number | null;
  amountWithoutVat?: number | null;
  items?: StockDocumentItem[];
  sourceLines?: WriteoffSourceLine[];
  sourceTotal?: number | null;
  inventoryContext?: InventoryContext;
}

export interface StockDocumentValues {
  reason?: StockDocumentReason | null;
  writeoffReasonId?: string | null;
  note?: string | null;
  items?: { ingredientId: string; quantity: number | null }[];
  sourceLines?: WriteoffSourceInput[];
  finalize?: 'submit' | 'post';
  countedAt?: string | null;
  effectiveAt?: string | null;
  recount?: boolean;
}

export type CreateStockDocumentInput = StockDocumentValues & {
  warehouseId: string;
  kind: StockDocumentKind;
  mode?: StockInventoryMode;
  requestKey?: string;
  destinationWarehouseId?: string;
  sourcePurchaseId?: string;
};

const endpoint = '/admin/warehouse/documents';
const key = ['admin', 'warehouse', 'documents'] as const;
const detailsKey = (id: string) => [...key, 'detail', id] as const;
const inventoryContextKey = (id: string) => [...detailsKey(id), 'inventory-context'] as const;
const path = (id: string) => `${endpoint}/${encodeURIComponent(id)}`;
const reasonsKey = [...key, 'reasons'] as const;

export function useWriteoffReasons(enabled = true, includeArchived = false) {
  return useQuery({ queryKey: includeArchived ? [...reasonsKey, 'with-archived'] : reasonsKey, enabled,
    queryFn: async () => (await api.get<WriteoffReasonOption[]>(`${endpoint}/reasons`, {
      params: includeArchived ? { includeArchived: true } : undefined,
    })).data });
}

export function useSaveWriteoffReason() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...input }: { id?: string; name: string; expense: boolean }) =>
      (id ? await api.patch<WriteoffReasonOption>(`${endpoint}/reasons/${encodeURIComponent(id)}`, input)
        : await api.post<WriteoffReasonOption>(`${endpoint}/reasons`, input)).data,
    onSuccess: (reason) => {
      queryClient.setQueryData<WriteoffReasonOption[]>(reasonsKey, (existing) =>
        [...(existing ?? []).filter(({ id }) => id !== reason.id), reason]);
      void queryClient.invalidateQueries({ queryKey: key });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'finance', 'profit-loss'] });
    },
  });
}

/** Kept for existing callers: creating a reason is a save without an id. */
export function useCreateWriteoffReason() {
  return useSaveWriteoffReason();
}

export function useRemoveWriteoffReason() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`${endpoint}/reasons/${encodeURIComponent(id)}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key }),
  });
}

export function useRemoveWriteoff() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, revision }: { id: string; revision: number }) =>
      api.delete(`${endpoint}/writeoffs/${encodeURIComponent(id)}`, { data: { revision } }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin', 'warehouse'] }),
        queryClient.invalidateQueries({ queryKey: ['admin', 'finance'] }),
      ]);
    },
  });
}

export function useRestoreWriteoff() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, revision }: { id: string; revision: number }) =>
      (await api.post<StockDocument>(`${endpoint}/writeoffs/${encodeURIComponent(id)}/restore`, { revision })).data,
    onSuccess: async (document) => {
      queryClient.setQueryData(detailsKey(document.id), document);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin', 'warehouse'] }),
        queryClient.invalidateQueries({ queryKey: ['admin', 'finance'] }),
      ]);
    },
  });
}

/** Server-generated workbooks, shared through the native share sheet. */
export function stockDocumentWorkbook(id: string, kind: ExportableStockDocument) {
  const transfer = kind === 'transfer';
  return {
    url: `${path(id)}/${transfer ? 'transfer-act.xlsx' : 'inventory.xlsx'}`,
    filename: `${transfer ? 'Акт перемещения' : 'Инвентаризация'} ${id.slice(0, 8)}.xlsx`,
  };
}

export function stockDocumentRegisterWorkbook(kind: 'transfer' | 'writeoff', ids: string[], columns: string[]) {
  return {
    url: `${endpoint}/${kind}-register.xlsx`, body: { ids, columns },
    filename: kind === 'transfer' ? 'Перемещения.xlsx' : 'Списания.xlsx',
  };
}

export function useStockDocuments(kind: StockDocumentKind, warehouseId?: string, search?: string, enabled = true,
  includeDeletedWriteoffs = false) {
  const text = search?.trim();
  const params = { kind, ...(warehouseId ? { warehouseId } : {}), ...(text ? { search: text } : {}),
    ...(includeDeletedWriteoffs ? { includeDeletedWriteoffs: true } : {}) };
  return useQuery({
    queryKey: [...key, 'list', params],
    queryFn: async () => (await api.get<StockDocument[]>(endpoint, { params })).data,
    enabled,
  });
}

export function useStockDocument(id: string, includeInventoryContext = false) {
  return useQuery({
    queryKey: includeInventoryContext ? inventoryContextKey(id) : detailsKey(id),
    queryFn: async () => (await api.get<StockDocument>(path(id), { params: includeInventoryContext
      ? { includeInventoryContext: 'true', includeDeletedWriteoffs: true } : { includeDeletedWriteoffs: true } })).data,
    enabled: !!id,
  });
}

/** One position's movements before the count, fetched when the row is opened. */
export function useInventoryContext(id: string, ingredientId: string, enabled = true) {
  return useQuery({
    queryKey: [...inventoryContextKey(id), ingredientId],
    queryFn: async () => (await api.get<StockDocument>(path(id), {
      params: { includeInventoryContext: 'true', inventoryIngredientId: ingredientId },
    })).data,
    staleTime: 0,
    enabled: enabled && !!id && !!ingredientId,
  });
}

export function useWriteoffOptions(enabled = true, effectiveAt?: string | null) {
  return useQuery({
    queryKey: ['admin', 'warehouse', 'writeoff-options', effectiveAt ?? null],
    queryFn: async () => (await api.get<WriteoffOptions>(`${endpoint}/writeoff-options`, {
      params: effectiveAt ? { effectiveAt } : undefined,
    })).data,
    enabled,
  });
}

export function useWriteoffPreview(warehouseId: string, sourceLines: WriteoffSourceInput[], enabled: boolean,
  refreshVersion = 0, documentId?: string, effectiveAt?: string | null) {
  return useQuery({
    queryKey: ['admin', 'warehouse', 'writeoff-preview', warehouseId, sourceLines, refreshVersion, documentId, effectiveAt ?? null],
    queryFn: async () => (await api.post<WriteoffPreview>(`${endpoint}/writeoff-preview`,
      { warehouseId, sourceLines, documentId, ...(effectiveAt ? { effectiveAt } : {}) })).data,
    enabled: enabled && !!warehouseId,
    retry: false,
    staleTime: Infinity,
  });
}

export function useStockDocumentMutations() {
  const qc = useQueryClient();
  function updateCaches(document: StockDocument) {
    qc.setQueryData(detailsKey(document.id), document);
    void qc.invalidateQueries({ queryKey: [...key, 'list'] });
    if (document.kind === 'inventory') void qc.invalidateQueries({ queryKey: inventoryContextKey(document.id) });
    if (document.status === 'posted' || document.status === 'reversed') {
      void qc.invalidateQueries({ queryKey: ['admin', 'warehouse'] });
    }
  }
  const create = useMutation({
    mutationFn: async (body: CreateStockDocumentInput) => (await api.post<StockDocument>(endpoint, body)).data,
    onSuccess: updateCaches,
  });
  const save = useMutation({
    mutationFn: async ({ id, ...body }: StockDocumentValues & { id: string; revision: number }) =>
      (await api.patch<StockDocument>(path(id), body)).data,
    onSuccess: updateCaches,
  });
  const editPostedWriteoff = useMutation({
    mutationFn: async ({ id, ...body }: StockDocumentValues & { id: string; revision: number; warehouseId: string }) =>
      (await api.patch<StockDocument>(`${endpoint}/writeoffs/${encodeURIComponent(id)}`, body)).data,
    onSuccess: (document: StockDocument) => {
      updateCaches(document);
      void qc.invalidateQueries({ queryKey: ['admin', 'warehouse'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'finance'] });
    },
  });
  const transition = useMutation({
    mutationFn: async ({ id, revision, action, note }: {
      id: string;
      revision: number;
      action: 'submit' | 'approve' | 'reopen' | 'reverse';
      note?: string;
    }) => (await api.post<StockDocument>(`${path(id)}/${action}`, action === 'reverse' ? { revision, note } : { revision })).data,
    onSuccess: updateCaches,
  });
  return { create, save, transition, editPostedWriteoff };
}
