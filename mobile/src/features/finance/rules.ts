import type { EntryKind, FinanceCategory, TransactionKind } from './api';
import { financeDay } from './format';

export const choice = ({ id, name }: { id: string; name: string }) => ({ value: id, label: name, translate: false });

export function acceptsTransaction(category: FinanceCategory, kind: TransactionKind) {
  return kind !== 'transfer' && (category.kind === 'both' || category.kind === kind);
}

/** PWA category-options `categoryAccepts`. */
export function categoryAccepts(category: Pick<FinanceCategory, 'kind'>, kind: EntryKind) {
  return (kind === 'income' || kind === 'expense') && (category.kind === kind || category.kind === 'both');
}

/** System category that receives the card/QR processing fee when a cash shift closes. */
export function isAutomaticFeeCategory(category?: Pick<FinanceCategory, 'systemKey'> | null) {
  return category?.systemKey === 'payment-processing-fees';
}

export function categoryAncestors<T extends Pick<FinanceCategory, 'id' | 'parentId'>>(category: T, byId: Map<string, T>) {
  const ancestors: T[] = [];
  const visited = new Set([category.id]);
  for (let id = category.parentId; id && !visited.has(id);) {
    const parent = byId.get(id);
    if (!parent) break;
    visited.add(id);
    ancestors.push(parent);
    id = parent.parentId;
  }
  return ancestors;
}

export function categoryChoices<T extends Pick<FinanceCategory, 'id' | 'name' | 'parentId'>>(
  categories: T[], accepts: (category: T) => boolean = () => true,
) {
  const byId = new Map(categories.map((category) => [category.id, category]));
  return categories.filter(accepts).map((category) => ({
    ...choice(category),
    label: [...categoryAncestors(category, byId).reverse().map(({ name }) => name), category.name].join(' / '),
  })).sort((a, b) => a.label.localeCompare(b.label, 'ru'));
}

export function compatibleParent(categories: FinanceCategory[], parent: FinanceCategory, childId?: string): boolean {
  const byId = new Map(categories.map((category) => [category.id, category]));
  const seen = new Set<string>();
  for (let ancestor: string | null = parent.id; ancestor; ancestor = byId.get(ancestor)?.parentId ?? null) {
    if (ancestor === childId || seen.has(ancestor)) return false;
    seen.add(ancestor);
  }
  return true;
}

export function transactionDate(date: string, time: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const value = new Date(date + 'T' + time + ':00+06:00');
  return !Number.isNaN(value.getTime()) && financeDay(value) === date ? value : null;
}
