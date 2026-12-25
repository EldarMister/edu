import { queryOptions } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { MenuModifierSelection } from '@/types';

export type ModifierOption = { id: string; name: string; price: number; maxQuantity: number; isDefault?: boolean; replacesIngredientId?: string; replacesIngredientName?: string; imageUrl?: string | null };
export type ModifierGroup = { id: string; name: string; selectionMode?: 'single' | 'multiple'; minSelections: number; maxSelections: number | null; options: ModifierOption[] };
type Configuration = { groups: ModifierGroup[]; excludableIngredients: { id: string; name: string }[] };

/** One option of the group at a time: picking another replaces it. */
export function isSingleChoice({ selectionMode, maxSelections }: Pick<ModifierGroup, 'selectionMode' | 'maxSelections'>) {
  return selectionMode === 'single' || maxSelections === 1;
}

/** What is already chosen when a dish is opened for the first time. */
export function defaultSelections(groups: readonly ModifierGroup[]): Record<string, number> {
  const chosen: Record<string, number> = {}, replaced = new Set<string>();
  for (const { id, isDefault, replacesIngredientId } of groups.flatMap(({ options }) => options)) {
    // An ingredient is replaced only once, even when two sets offer their own replacement.
    if (!isDefault || replacesIngredientId && replaced.has(replacesIngredientId)) continue;
    if (replacesIngredientId) replaced.add(replacesIngredientId);
    chosen[id] = 1;
  }
  return chosen;
}

export function dishModifiersQuery(dishId: string, variantId?: string) {
  return queryOptions({ queryKey: ['dish-modifiers', dishId, variantId], staleTime: 0, queryFn: async ({ signal }) =>
    (await api.get<Configuration>(`/dishes/${dishId}/modifiers`, { signal, params: { variantId } })).data });
}

export function currentModifiersForRepeat(data: Configuration, saved: MenuModifierSelection[], excluded: string[]) {
  const quantities = new Map(saved.map((option) => [option.optionId, option.quantity]));
  const options = new Map(data.groups.flatMap((group) => group.options.map((option) => [option.id, option] as const)));
  const missingOption = saved.some((option) => !options.has(option.optionId));
  const missingExclusion = excluded.some((id) => !data.excludableIngredients.some((ingredient) => ingredient.id === id));
  const invalidCount = data.groups.some((group) => {
    const count = group.options.reduce((sum, option) => sum + (quantities.get(option.id) ?? 0), 0);
    return count < group.minSelections || (group.maxSelections != null && count > group.maxSelections)
      || group.options.some((option) => (quantities.get(option.id) ?? 0) > option.maxQuantity);
  });
  return {
    modifierSelections: saved.map((option) => ({ ...option, price: options.get(option.optionId)?.price ?? option.price })),
    repeatUnavailable: missingOption || missingExclusion || invalidCount,
  };
}
