import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { InvoicePreview } from '@/utils/warehouseInvoiceImport';
import type { Ingredient } from './warehouse';
import type { AccountType } from '@/features/finance/api';

export type PurchasePaymentStatus = 'untracked' | 'unpaid' | 'partly_paid' | 'paid' | 'overpaid';

export const purchasePaymentLabels: Record<PurchasePaymentStatus, string> = {
  untracked: 'Требует сверки', unpaid: 'Не оплачена', partly_paid: 'Частично оплачена', paid: 'Оплачена', overpaid: 'Переплата',
};

const warehouseKey = ['admin', 'warehouse'] as const;
const financeKey = ['admin', 'finance'] as const;
const cashShiftKey = ['cash-shifts'] as const;
const purchases = '/admin/warehouse/purchases';

export function usePurchaseSettlementAccounts(enabled: boolean) {
  return useQuery({
    enabled,
    queryKey: [...warehouseKey, 'purchase-settlement-accounts'],
    queryFn: async () => (await api.get<{ id: string; name: string; type: AccountType }[]>(`${purchases}/settlement/accounts`)).data,
  });
}

export function usePurchaseSettlementMutations(purchaseId: string) {
  const query = useQueryClient();
  const url = `${purchases}/${encodeURIComponent(purchaseId)}`;
  async function invalidate() {
    await Promise.all([warehouseKey, financeKey, cashShiftKey].map((queryKey) => query.invalidateQueries({ queryKey })));
  }
  const pay = useMutation({
    mutationFn: (input: { requestKey: string; payments: { accountId: string; amount: number; occurredAt?: string; note?: string }[] }) =>
      api.post<{ paymentIds: string[] }>(`${url}/payments`, input).then(({ data }) => data),
    onSuccess: invalidate,
  });
  const reconcile = useMutation({
    mutationFn: (input: { paidAmount: number; reason: string }) =>
      api.post<{ reconciledAt: string }>(`${url}/settlement/reconcile`, input).then(({ data }) => data),
    onSuccess: invalidate,
  });
  const reverse = useMutation({
    mutationFn: ({ paymentId, reason }: { paymentId: string; reason: string }) =>
      api.post<{ id: string; reversedAt: string }>(`${url}/payments/${encodeURIComponent(paymentId)}/reverse`, { reason })
        .then(({ data }) => data),
    onSuccess: invalidate,
  });
  return { pay, reconcile, reverse };
}

export function usePurchaseTaxOptions(enabled: boolean) {
  return useQuery({
    enabled,
    queryKey: [...warehouseKey, 'purchase-tax-options'],
    queryFn: async () => (await api.get<{ id: string; name: string; rate: string }[]>(`${purchases}/tax-options`)).data,
  });
}

/** Sends one PDF/table or up to two photos of an invoice for recognition. */
export async function previewPurchaseInvoice(files: { uri: string; name: string; mimeType?: string | null }[], signal?: AbortSignal, supplierId?: string) {
  const body = new FormData();
  files.forEach((file) => body.append('files', { uri: file.uri, name: file.name, type: file.mimeType || 'application/octet-stream' } as unknown as Blob));
  return (await api.post<InvoicePreview>(`${purchases}/import/preview`, body, {
    signal, params: supplierId ? { supplierId } : undefined, timeout: 125_000, headers: { 'Content-Type': 'multipart/form-data' },
  })).data;
}

export function useSupplierSettlements(enabled: boolean) {
  return useQuery({
    enabled,
    queryKey: [...warehouseKey, 'suppliers', 'settlements'],
    queryFn: async () => (await api.get<{
      supplierId: string; purchaseTotal: number; purchaseTotalWithoutTax?: number | null; knownDebt: number; missingSettlementCount: number;
    }[]>('/admin/warehouse/suppliers/settlements')).data,
  });
}

export function useWarehouseLocationValuation(enabled: boolean) {
  return useQuery({
    enabled,
    queryKey: [...warehouseKey, 'locations', 'valuation'],
    queryFn: async () => (await api.get<{ warehouseId: string; stockValue: number; unknownCount: number;
      stockValueWithVat?: number | null; stockValueWithoutVat?: number | null;
      knownStockValueWithVat?: number; knownStockValueWithoutVat?: number; inputVatKnown?: boolean }[]>(
      '/admin/warehouse/locations/valuation')).data,
  });
}

export type BalanceRow = Ingredient & { stockValue?: number | null; lastPurchasePrice?: number | null; retailValue?: number | null;
  /** VAT-inclusive cost and value (dev servers); null means «Требует сверки». */
  avgCostWithVat?: number | null; stockValueWithVat?: number | null; categoryId?: string | null };
export interface BalanceRows {
  rows: BalanceRow[];
  totalRows: number;
  page: number;
  pageSize: number;
  categories: string[];
  /** Catalogued categories by id and warehouse-only category names (dev servers). */
  categoryOptions?: { id?: string; name: string; number?: number }[];
  uncataloguedCategories?: string[];
  stockValue: number | null;
  stockValueWithVat?: number | null;
  incompleteStockValue: boolean;
  /** Counts by stock state for the statistics overview; older servers leave it out. */
  summary?: { positions: number; low: number; empty: number; enough: number; stockValue: number | null; incompleteStockValue: boolean };
}

/** PWA useBalances: one server page of balances for one or several warehouses. */
export function useBalances(params: URLSearchParams, enabled = true) {
  const query = params.toString();
  return useQuery({
    queryKey: [...warehouseKey, 'balances', query],
    enabled,
    queryFn: async () => (await api.get<BalanceRows>(`/admin/warehouse/ingredients/balances?${query}`)).data,
  });
}
