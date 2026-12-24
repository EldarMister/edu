/**
 * Which stock item a product's price is counted from before the form is saved.
 * Mirrors the save in backend menu-entry.service: the cost shown in the form must not vanish until «Сохранить».
 */
type SavedGoods = {
  stockIngredientId?: string | null;
  variants: { id: string; stockIngredientId?: string | null }[];
};
type VariantRow = { key: string; id?: string; name: string; price: string };

/** A product sold as one kind hands its stock item to the first modification; the later ones get items of their own. */
export function stockHeirKey(dish: SavedGoods | null | undefined, variants: VariantRow[]): string | undefined {
  if (!dish?.stockIngredientId || dish.variants.length) return undefined;
  // Rows left empty are dropped on save, so the first filled one is the heir.
  return (variants.find(({ id, name, price }) => id || name.trim() || price.trim()) ?? variants[0])?.key;
}

/** Back to one kind: the product takes the stock item of its modifications when they all share a single one. */
export function returningVariantId(dish: SavedGoods | null | undefined): string | undefined {
  if (!dish || dish.stockIngredientId) return undefined;
  const bound = dish.variants.filter(({ stockIngredientId }) => stockIngredientId);
  return new Set(bound.map(({ stockIngredientId }) => stockIngredientId)).size === 1 ? bound[0].id : undefined;
}
