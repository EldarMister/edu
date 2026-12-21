import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { AdminDish } from './admin';
import type { MenuRecipe, RecipeMetadata } from './menuWorkspace';
import type { ModifierDraft } from '@/screens/admin/MenuModifierFields';
import type { RecipeRowInput } from '@/screens/admin/menuRecipeDraft';

export type { RecipeMetadata as MenuRecipeMetadata } from './menuWorkspace';

/** GET /admin/menu/entries/:id — the dish, its tech card and modifiers in one versioned document. */
export interface MenuEntry {
  dish: AdminDish;
  recipe: MenuRecipe;
  modifiers?: ModifierDraft;
}

type RecipeItemInput = Omit<RecipeRowInput, 'netAmount'> & { ingredientId: string; netAmount?: number | null };

export interface MenuEntryInput {
  catalogKind: 'goods' | 'recipe';
  requestKey: string;
  expectedVersion?: number;
  dish: Record<string, unknown> & {
    name: string; categoryId: string; price: number; prepStation: string | null;
    variants: { id?: string; clientKey: string; name: string; price: number; unit: string;
      sourcePrices?: { sourceId: string; price: number | null }[];
      ownRecipe?: { items: RecipeItemInput[]; metadata: RecipeMetadata } | null }[];
  };
  recipe?: {
    items: RecipeItemInput[];
    metadata: RecipeMetadata;
    inputPortions?: number;
    producedStockIngredientId?: string | null;
  };
  modifiers?: ModifierDraft;
}

export function useMenuEntry(id?: string) {
  return useQuery({
    queryKey: ['admin', 'menu-entry', id], enabled: !!id, gcTime: 15 * 60_000,
    queryFn: async () => (await api.get<MenuEntry>(`/admin/menu/entries/${encodeURIComponent(id!)}`)).data,
  });
}

export function useSaveMenuEntry() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...body }: MenuEntryInput & { id?: string }) =>
      (await (id ? api.put(`/admin/menu/entries/${encodeURIComponent(id)}`, body) : api.post('/admin/menu/entries', body))).data,
    onSuccess: async () => {
      await Promise.all([['admin'], ['dishes'], ['categories'], ['menu']].map(queryKey => qc.invalidateQueries({ queryKey })));
    },
  });
}
