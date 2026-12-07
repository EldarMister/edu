import { useQueries, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { balanceQuantity } from './warehouse/balance-format';
import { normalizeUnitLabel } from './warehouse/units';

export interface MenuCostRow {
  dishId: string;
  dishName: string;
  categoryId: string;
  categoryName: string;
  isSet: boolean;
  catalogKind: 'goods' | 'recipe';
  variantId: string | null;
  variantName: string | null;
  price: number;
  foodCost: number | null;
  foodCostExcludingVat?: number | null;
  /** Sum of the priced items when some have no cost yet (foodCost stays null). */
  partialFoodCost?: number | null;
  foodCostPercent: number | null;
  profit?: number | null;
  markupPercent: number | null;
  marginAmount: number | null;
  marginPercent: number | null;
  missingCosts: string[];
  costKnown: boolean;
  accountingConfigured?: boolean;
  output: { amount: number; unit: string } | null;
  /** Output counted like Poster (1 ml = 1 g) while liquids have no measured weight yet. */
  approximateOutput?: { amount: number; unit: string } | null;
}

export function useMenuCosts(params: {
  search?: string; categoryId?: string; offset?: number; limit?: number; dishIds?: string;
}, enabled: boolean) {
  return useQuery({
    queryKey: ['admin', 'warehouse', 'recipe-costs', params],
    enabled,
    queryFn: async ({ signal }) => (await api.get<{ rows: MenuCostRow[]; total: number; offset: number; limit: number }>(
      '/admin/warehouse/recipe-costs', { params, signal },
    )).data,
  });
}

/** Costs of the given dishes, loaded 30 at a time (the endpoint limit), so the whole list can be sorted by them. */
export function useMenuCostRows(dishIds: string[], enabled: boolean) {
  const chunks: string[] = [];
  for (let index = 0; index < dishIds.length; index += 30) chunks.push(dishIds.slice(index, index + 30).join(','));
  return useQueries({
    queries: chunks.map((ids) => {
      const params = { dishIds: ids, limit: 30 };
      return {
        queryKey: ['admin', 'warehouse', 'recipe-costs', params], enabled: enabled && !!ids,
        queryFn: async ({ signal }: { signal: AbortSignal }) => (await api.get<{ rows: MenuCostRow[] }>('/admin/warehouse/recipe-costs', { params, signal })).data,
      };
    }),
    combine: (results) => ({
      rows: results.flatMap((result) => result.data?.rows ?? []),
      isPending: !results.length || results.some((result) => result.isPending),
      isError: results.some((result) => result.isError),
      error: results.find((result) => result.error)?.error ?? null,
      isFetching: results.some((result) => result.isFetching),
      refetch: () => Promise.all(results.map((result) => result.refetch())),
    }),
  });
}

const percent = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
export const costPercent = (value: number) => percent.format(value) + '%';

export function menuOutputLabel(output: MenuCostRow['output'], approximate = false) {
  return output ? (approximate ? '≈ ' : '') + balanceQuantity(output.amount, normalizeUnitLabel(output.unit)) : '—';
}
