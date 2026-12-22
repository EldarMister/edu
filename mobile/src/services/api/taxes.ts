import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { MenuTax, MenuTaxType } from '@/types';

export const TAX_TYPE_LABELS: Record<MenuTaxType, string> = { vat: 'Добавленная стоимость', turnover: 'С оборота' };
const key = ['admin', 'taxes'];
const endpoint = '/admin/settings/taxes';
export const TAX_DIRECTORY_ENDPOINT = endpoint;

/** PWA TaxPages `parseRate`: 0–100 with up to two decimals. */
export function parseTaxRate(value: string) {
  const text = value.trim().replace(',', '.');
  return /^\d+(\.\d{1,2})?$/.test(text) && Number(text) <= 100 ? Number(text) : undefined;
}

export function useTaxDirectory(params: { search?: string; type?: MenuTaxType; rate?: number; sortBy?: 'rate'; sort: 'asc' | 'desc' }, enabled = true) {
  return useQuery({
    queryKey: [...key, 'directory', params],
    queryFn: async () => (await api.get<MenuTax[]>(endpoint, { params })).data,
    enabled,
  });
}

export function useMenuTaxOptions() {
  return useQuery({
    queryKey: [...key, 'menu'],
    queryFn: async () => (await api.get<MenuTax[]>('/admin/menu/taxes')).data,
  });
}

export function useTaxMutations() {
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: key });
  return {
    save: useMutation({
      mutationFn: async ({ id, ...body }: { id?: string; name: string; rate: number; type: MenuTaxType }) => {
        if (id) await api.patch(`${endpoint}/${id}`, body);
        else await api.post(endpoint, body);
      },
      onSuccess: refresh,
    }),
    remove: useMutation({
      mutationFn: async (id: string) => { await api.delete(`${endpoint}/${id}`); },
      onSuccess: refresh,
    }),
  };
}

export const TAX_REPORT_ENDPOINT = '/admin/statistics/taxes';
export const TAX_REPORT_LABELS = {
  fiscal: 'Продажи с фискальным чеком',
  nonFiscal: 'Продажи без фискального чека',
  reversal: 'Все возвраты',
  fiscalReversal: 'Возвраты с чеком ККМ',
  nonFiscalReversal: 'Возвраты без чека ККМ',
} as const;
/** The «без налога» line has no tax, rate or type; a line of kind 'all' covers every operation (PWA taxes-api). */
export type TaxReportRow = Omit<MenuTax, 'id' | 'rate' | 'type'> & {
  taxId: string | null;
  rate: number | string | null;
  type: MenuTaxType | null;
  kind: keyof typeof TAX_REPORT_LABELS | 'all';
  operation?: Exclude<keyof typeof TAX_REPORT_LABELS, 'reversal'> | null;
  salesAmount: string;
  amount: string;
};

export function useTaxReport(params: Record<string, string | undefined>) {
  return useQuery({
    queryKey: ['admin', 'stats', 'taxes', params],
    queryFn: async () => (await api.get<TaxReportRow[]>(TAX_REPORT_ENDPOINT, { params })).data,
  });
}
