import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

/** Port of PWA pages/statistics-abc-api.ts: the ABC analysis of the products sold in a period. */
export type AbcClass = 'A' | 'B' | 'C';

type AbcMetric = { value: number; share: number; class: AbcClass };
type AbcProfit = { value: number; share: number | null; class: AbcClass | null; partial: boolean };
type AbcOption = { id: string; name: string };

export type AbcRow = {
  id: string;
  dishId: string | null;
  name: string;
  quantity: AbcMetric;
  revenue: AbcMetric;
  profit: AbcProfit | null;
};

export type AbcReport = {
  range: { from: string | null; to: string };
  access: { costs: boolean };
  filters: { waiters: AbcOption[]; categories: AbcOption[] };
  rows: AbcRow[];
};

export type AbcQuery = { from?: string; to?: string; waiterId?: string; categoryId?: string };

export function useStatisticsAbc(params: AbcQuery) {
  return useQuery({
    queryKey: ['admin', 'stats', 'abc', params],
    queryFn: async ({ signal }) => (await api.get<AbcReport>('/admin/statistics/abc', { params, signal })).data,
  });
}
