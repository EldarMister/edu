import { useDraftCostPreview, type RecipeCostEstimate, type RecipePreview } from './warehouse/recipe-preview-api';

interface SetCostInput {
  dishId?: string;
  price?: number | null;
  taxId?: string | null;
  taxExempt?: boolean;
  prepStation?: string | null;
  components: { dishId: string; dishVariantId?: string; quantity?: number }[];
}

interface SetCostEstimate extends RecipeCostEstimate {
  costBasis: 'components' | 'stock' | 'recipe';
  stockItem?: RecipePreview['stockItem'];
  components: {
    dishId: string;
    dishName: string;
    variantId: string | null;
    variantName: string | null;
    quantity: number;
    foodCost: number | null;
    foodCostExcludingVat: number | null;
    accountingConfigured: boolean;
  }[];
}

export function useSetCostPreview(input: SetCostInput | null) {
  return useDraftCostPreview<SetCostEstimate>('set-preview', '/admin/sets/preview', input);
}
