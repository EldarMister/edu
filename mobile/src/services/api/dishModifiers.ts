import { queryOptions } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { CartLine, DishModifierSelection } from '@/types';

export type ModifierOption = {
  id: string; name: string; price: number; maxQuantity: number;
  /** «Выбран сразу»: already chosen when the dish is opened for the first time. */
  isDefault?: boolean;
  replacesIngredientId?: string; replacesIngredientName?: string; imageUrl?: string | null;
};
export type ModifierGroup = {
  id: string; name: string; selectionMode?: 'single' | 'multiple'; minSelections: number; maxSelections: number | null; options: ModifierOption[];
};
export type ModifierConfig = { groups: ModifierGroup[]; excludableIngredients: { id: string; name: string }[] };

/** PWA isSingleChoice: one option of the group at a time, picking another replaces it. */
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

/** The additions and removable ingredients of a dish; they depend on its size (PWA dishModifiersQuery). */
export function dishModifiersQuery(dishId: string, variantId?: string) {
  return queryOptions({
    queryKey: ['dishes', dishId, 'modifiers', variantId],
    staleTime: 0,
    queryFn: async ({ signal }) => (await api.get<ModifierConfig>(`/dishes/${dishId}/modifiers`, { signal, params: { variantId } })).data,
  });
}

/**
 * PWA currentModifiersForRepeat: the additions an ordered dish was saved with, at today's prices, and whether the
 * same dish can still be ordered once more (an addition is gone, a required one appeared or the limits changed).
 */
export function currentModifiersForRepeat(
  config: ModifierConfig, saved: DishModifierSelection[], excluded: string[],
): Pick<CartLine, 'modifierSelections' | 'repeatUnavailable'> {
  const quantities = new Map(saved.map((option) => [option.optionId, option.quantity]));
  const options = new Map(config.groups.flatMap((group) => group.options.map((option) => [option.id, option] as const)));
  const missingOption = saved.some((option) => !options.has(option.optionId));
  const missingExclusion = excluded.some((id) => !config.excludableIngredients.some((ingredient) => ingredient.id === id));
  const invalidCount = config.groups.some((group) => {
    const count = group.options.reduce((sum, option) => sum + (quantities.get(option.id) ?? 0), 0);
    return count < group.minSelections || (group.maxSelections != null && count > group.maxSelections)
      || group.options.some((option) => (quantities.get(option.id) ?? 0) > option.maxQuantity);
  });
  return {
    modifierSelections: saved.map((option) => ({ ...option, price: options.get(option.optionId)?.price ?? option.price })),
    repeatUnavailable: missingOption || missingExclusion || invalidCount,
  };
}
