export type IngredientCategoryIdentity = { id?: string; name: string; number?: number };

export function ingredientCategoryOptions(rows: IngredientCategoryIdentity[]) {
  const counts = new Map<string, number>();
  for (const { name } of rows) counts.set(name, (counts.get(name) ?? 0) + 1);
  return rows.map((row) => ({
    ...row,
    label: (counts.get(row.name) ?? 0) > 1 && row.number != null ? `${row.name} · №${row.number}` : row.name,
    value: row.id ?? row.name,
  })).sort((a, b) => a.name.localeCompare(b.name, 'ru') || (a.number ?? 0) - (b.number ?? 0));
}

// The selector can contain a named ingredient category alongside a goods-only text category of the same name.
export type BalanceCategoryKind = 'id' | 'text' | 'legacy';
export function balanceCategoryKey(kind: BalanceCategoryKind, value: string) {
  return JSON.stringify([kind, value]);
}

export function unpackBalanceCategoryKeys(keys: string[]) {
  const groups: Record<BalanceCategoryKind, string[]> = { id: [], text: [], legacy: [] };
  for (const key of keys) {
    const [kind, value] = JSON.parse(key) as [BalanceCategoryKind, string];
    groups[kind].push(value);
  }
  const pack = (values: string[]) => values.length ? JSON.stringify(values) : '';
  return { categoryId: pack(groups.id), uncataloguedCategory: pack(groups.text), category: pack(groups.legacy) };
}
