import type { Purchase } from '../api/types';

/** Cashback that came or went with a purchase; `amount` is negative when it was spent. */
export interface CashbackLine {
  id: string;
  purchase: Purchase;
  amount: number;
}

/** A purchase can both spend cashback and earn it: those are two lines. */
export function cashbackLines(purchases: Purchase[]): CashbackLine[] {
  return purchases.flatMap((purchase) => [
    ...(purchase.earned ? [{ id: `${purchase.id}+`, purchase, amount: purchase.earned }] : []),
    ...(purchase.spent ? [{ id: `${purchase.id}-`, purchase, amount: -purchase.spent }] : []),
  ]);
}

/** Purchases in one restaurant; without it — in all of them. */
export const at = (purchases: Purchase[], restaurantId?: string) =>
  (restaurantId ? purchases.filter((p) => p.restaurantId === restaurantId) : purchases);

export function totals(purchases: Purchase[]) {
  const sum = (key: 'total' | 'earned' | 'spent') => purchases.reduce((all, p) => all + p[key], 0);
  return { total: sum('total'), earned: sum('earned'), spent: sum('spent') };
}

/** Neighbours with the same title go together. */
export function group<Item>(items: Item[], titleOf: (item: Item) => string): { title: string; items: Item[] }[] {
  const groups: { title: string; items: Item[] }[] = [];
  for (const item of items) {
    const title = titleOf(item);
    const last = groups[groups.length - 1];
    if (last?.title === title) last.items.push(item);
    else groups.push({ title, items: [item] });
  }
  return groups;
}
