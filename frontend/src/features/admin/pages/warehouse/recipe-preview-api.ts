import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { RecipeMetadata, RecipeRowInput } from './api';
import type { UnitCode } from './units';

export interface RecipePreviewInput {
  dishId?: string;
  categoryId?: string;
  prepStation?: string | null;
  variantId?: string;
  ownRecipe?: boolean;
  price?: number;
  taxId?: string | null;
  taxExempt?: boolean;
  producedStockIngredientId?: string | null;
  weightedPriceBase?: number;
  inputPortions?: number;
  batchPortions?: number;
  metadata?: Pick<RecipeMetadata, 'outputQuantity' | 'outputUnit'>;
  items: (Omit<RecipeRowInput, 'netAmount'> & { ingredientId: string; netAmount?: number | null })[];
}

export interface RecipeCostEstimate {
  accountingConfigured: boolean;
  foodCost: number | null;
  foodCostExcludingVat?: number | null;
  /** Sum of the priced items when some have no cost yet (foodCost stays null). */
  partialFoodCost?: number | null;
  missingCosts: string[];
  price: number | null;
  taxAmount: number | null;
  foodCostPercent: number | null;
  markupPercent: number | null;
  marginPercent: number | null;
  marginAmount: number | null;
}

export interface RecipePreview extends RecipeCostEstimate {
  items: {
    ingredientId: string;
    name: string;
    warehouseName: string | null;
    amount: number;
    stockWriteoffAmount?: number;
    roundPieceWriteoff?: boolean;
    netAmount: number | null;
    measuredNetWeightGrams?: number | null;
    pieceWeightGrams?: number | null;
    pieceVolumeMl?: number | null;
    netWeightGrams?: number | null;
    amountUnit: UnitCode;
    avgCost: number | null;
    lineCost: number | null;
    lineCostExcludingVat?: number | null;
    lineCostForScaling?: number | null;
    knownLineCost?: number | null;
  }[];
  batch?: {
    items: { ingredientId: string; stockWriteoffAmount: number; lineCost: number | null; lineCostExcludingVat?: number | null; lineCostForScaling?: number | null }[];
    compositionCost: number | null;
    compositionPartialCost?: number | null;
  };
  stockItem: { id: string; name: string; unit: UnitCode; amount: number; warehouseName: string; kind: string } | null;
  output: { amount: number; unit: UnitCode } | null;
  compositionOutput?: { amount: number; unit: UnitCode } | null;
  /** Poster-style output (1 ml = 1 g) while liquids have no measured weight. */
  approximateOutput?: { amount: number; unit: UnitCode } | null;
  compositionFoodCost: number | null;
  compositionPartialCost?: number | null;
  compositionCostForScaling: number | null;
  compositionMissingCosts: string[];
  ingredientCost: number | null;
  packagingCost: number | null;
  productionMissingCosts?: string[];
}

export function useRecipePreview(input: RecipePreviewInput | null) {
  return { input, ...useDraftCostPreview<RecipePreview>('recipe-preview', '/admin/warehouse/recipe-preview', input) };
}

export function useDraftCostPreview<T>(key: 'recipe-preview' | 'set-preview', endpoint: string, input: object | null) {
  const payload = input ? JSON.stringify(input) : null;
  const [readyPayload, setReadyPayload] = useState(payload);
  useEffect(() => {
    const timeout = window.setTimeout(() => setReadyPayload(payload), 250);
    return () => window.clearTimeout(timeout);
  }, [payload]);

  const ready = !!payload && readyPayload === payload;
  const query = useQuery({
    queryKey: ['admin', 'warehouse', key, readyPayload],
    enabled: ready,
    retry: false,
    queryFn: async ({ signal }) => (await api.post<T>(
      endpoint, readyPayload, { signal, headers: { 'Content-Type': 'application/json' } },
    )).data,
  });

  return {
    data: ready ? query.data : undefined,
    pending: !!payload && (!ready || query.isPending),
    error: ready ? query.error : null,
    retry: query.refetch,
  };
}
