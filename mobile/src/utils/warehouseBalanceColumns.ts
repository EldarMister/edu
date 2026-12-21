/** PWA IngredientsTab balance columns, VAT labels, type labels and the category filter keys (dev c815864f). */

export type BalanceColumnSpec = { label: string; width: number; numeric?: boolean; costs?: boolean; optional?: boolean };

export const balanceColumns = {
  name: { label: 'Название', width: 210 },
  warehouse: { label: 'Склад', width: 155, optional: true },
  kind: { label: 'Тип', width: 130 },
  category: { label: 'Категория', width: 130 },
  stock: { label: 'Остатки', width: 125, numeric: true },
  unit: { label: 'Ед. измерения', width: 130, optional: true },
  cost: { label: 'Учётная себестоимость', width: 150, numeric: true, costs: true, optional: true },
  costWithVat: { label: 'Себестоимость с НДС', width: 160, numeric: true, costs: true },
  totalWithVat: { label: 'Сумма с НДС', width: 120, numeric: true, costs: true },
  lastPurchasePrice: { label: 'Себестоимость последней поставки', width: 180, numeric: true, costs: true, optional: true },
  retailValue: { label: 'Сумма по ценам реализации', width: 175, numeric: true, costs: true, optional: true },
  total: { label: 'Учётная сумма', width: 120, numeric: true, costs: true, optional: true },
  limit: { label: 'Лимит', width: 125, numeric: true },
} satisfies Record<string, BalanceColumnSpec>;
export type BalanceColumn = keyof typeof balanceColumns;

const vatColumns = new Set<BalanceColumn>(['costWithVat', 'totalWithVat']);

/** Without VAT the «с НДС» pair repeats the book values: show those as plain «Себестоимость» and «Сумма». */
export function balanceColumnSpec(key: BalanceColumn, vat: boolean): BalanceColumnSpec {
  if (vat) return balanceColumns[key];
  if (key === 'cost') return { ...balanceColumns.cost, label: 'Себестоимость', optional: false };
  if (key === 'total') return { ...balanceColumns.total, label: 'Сумма', optional: false };
  return balanceColumns[key];
}

/** Columns the viewer may pick, the default set, and the visible set from a saved choice. */
export function balanceColumnChoice(saved: string[], costs: boolean, vat: boolean) {
  const options = (Object.keys(balanceColumns) as BalanceColumn[])
    .filter((key) => (costs || !balanceColumnSpec(key, vat).costs) && (vat || !vatColumns.has(key)));
  const defaults = options.filter((key) => !balanceColumnSpec(key, vat).optional);
  // A saved «с НДС» choice maps onto the plain columns when the cafe has no VAT.
  const mapped = vat ? saved : saved.map((key) => key === 'costWithVat' ? 'cost' : key === 'totalWithVat' ? 'total' : key);
  const columns = mapped.length
    ? [options[0], ...mapped.filter((key, index): key is BalanceColumn =>
      key !== options[0] && options.includes(key as BalanceColumn) && mapped.indexOf(key) === index)]
    : defaults;
  return { options, defaults, columns };
}

export function balanceKindLabel(item: { kind?: string | null; isPrepared?: boolean }) {
  return item.kind === 'prepared_dish' ? 'Готовое блюдо' : item.isPrepared ? 'Полуфабрикат'
    : ['goods', 'beverage'].includes(item.kind ?? '') ? 'Товар' : item.kind === 'packaging' ? 'Упаковка'
      : item.kind === 'consumable' ? 'Расходник' : 'Ингредиент';
}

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
  return { categoryIds: groups.id, uncataloguedCategories: groups.text, categories: groups.legacy };
}

/** PWA balanceOptionsForFilter: catalogued categories by id, warehouse-only names by text; older servers send names only. */
export function balanceCategoryFilterOptions(data: {
  categories?: string[]; categoryOptions?: IngredientCategoryIdentity[]; uncataloguedCategories?: string[];
} | undefined, legacySelected: string[]) {
  const records = ingredientCategoryOptions(data?.categoryOptions ?? []);
  if (data?.categoryOptions) return [
    { value: balanceCategoryKey('text', ''), label: 'Без категории' },
    ...records.flatMap((option) => option.id ? [{ value: balanceCategoryKey('id', option.id), label: option.label }] : []),
    ...(data.uncataloguedCategories ?? []).map((name) => ({ value: balanceCategoryKey('text', name),
      label: records.some((option) => option.name === name) ? name + ' · складские позиции' : name })),
    ...legacySelected.map((name) => ({ value: balanceCategoryKey('legacy', name), label: name || 'Без категории' })),
  ];
  return [{ value: balanceCategoryKey('legacy', ''), label: 'Без категории' },
    ...[...new Set([...legacySelected.filter(Boolean), ...(data?.categories ?? [])])].sort((a, b) => a.localeCompare(b, 'ru'))
      .map((name) => ({ value: balanceCategoryKey('legacy', name), label: name }))];
}
