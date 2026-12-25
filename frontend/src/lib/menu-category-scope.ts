export function menuCategoryScope(categories: { id: string; ancestorIds?: string[] }[], selected: string) {
  return new Set([selected, ...categories.filter((category) => category.ancestorIds?.includes(selected)).map(({ id }) => id)]);
}

type MenuCategory = { id: string; name: string; parentId?: string | null };

export function menuCategoryOptions(categories: MenuCategory[], { excludeId, includeMain = false }: {
  excludeId?: string; includeMain?: boolean;
} = {}) {
  const byId = new Map(categories.map((category) => [category.id, category]));
  return categories.flatMap((category) => {
    if (category.id.startsWith('menu-root:')) return includeMain ? [{ value: category.id, label: category.name }] : [];
    const path: string[] = [];
    const visited = new Set<string>();
    let current: MenuCategory | undefined = category;
    while (current && !current.id.startsWith('menu-root:')) {
      if (current.id === excludeId || visited.has(current.id)) return [];
      visited.add(current.id);
      path.unshift(current.name);
      current = current.parentId ? byId.get(current.parentId) : undefined;
    }
    return [{ value: category.id, label: path.join(' / ') }];
  });
}

export interface MenuCategoryRow { id: string; name: string; depth: number; /** The category itself and the shown ones inside it. */ scope: string[] }

/** The categories that hold the `used` entries, with the categories above them: parents first, in the menu's own order. */
export function menuCategoryTree(categories: MenuCategory[], used: Iterable<string>): MenuCategoryRow[] {
  const byId = new Map(categories.map((category) => [category.id, category]));
  const parentOf = (category: MenuCategory) =>
    category.parentId && !category.parentId.startsWith('menu-root:') ? byId.get(category.parentId) : undefined;
  const shown = new Set<string>();
  for (const id of used) {
    for (let current = byId.get(id); current && !shown.has(current.id); current = parentOf(current)) shown.add(current.id);
  }
  const inside = new Map<string | undefined, MenuCategory[]>();
  for (const category of categories) {
    if (!shown.has(category.id)) continue;
    const parent = parentOf(category)?.id;
    inside.set(parent, [...(inside.get(parent) ?? []), category]);
  }
  const rows = (parent: string | undefined, depth: number): MenuCategoryRow[] => (inside.get(parent) ?? []).flatMap((category) => {
    const nested = rows(category.id, depth + 1);
    return [{ id: category.id, name: category.name, depth, scope: [category.id, ...nested.map(({ id }) => id)] }, ...nested];
  });
  return rows(undefined, 0);
}
