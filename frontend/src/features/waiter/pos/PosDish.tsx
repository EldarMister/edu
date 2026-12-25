import { useMemo } from 'react';
import type { Category, Dish } from '@/types';
import { dishUnitPrice, minDishUnitPrice, money } from '@/lib/format';
import { useT } from '@/lib/i18n';

const TONES = ['blue', 'green', 'orange', 'navy', 'plum', 'teal'] as const;
export type PosTone = (typeof TONES)[number];

/** Every category has a colour of its own; its dishes wear it. */
export function usePosTones(categories: Category[]) {
  return useMemo(() => new Map<string, PosTone>(categories.map(({ id }, index) => [id, TONES[index % TONES.length]])), [categories]);
}

/** A dish of the menu as a tile: its name, its price or why it cannot be sold, and how many are in the order. */
export function PosDishTile({ dish, tone, count = 0, disabled = false, onClick }: {
  dish: Dish;
  tone?: PosTone;
  count?: number;
  disabled?: boolean;
  onClick: () => void;
}) {
  const t = useT();
  const hasVariants = dish.variants.length > 0;
  const price = hasVariants ? minDishUnitPrice(dish) : dishUnitPrice(dish.price, dish.discountType, dish.discountValue);
  const outOfStock = dish.trackInventory && (hasVariants
    ? dish.variants.every((variant) => typeof variant.stock === 'number' && variant.stock <= 0)
    : typeof dish.stock === 'number' && dish.stock <= 0);
  return (
    <button type="button" className="pos-tile pos-cell" data-tone={tone} data-marked={count > 0 ? '' : undefined}
      disabled={disabled || !dish.isAvailable || outOfStock} onClick={onClick}>
      {count > 0 && <span className="pos-cell-count">{count}</span>}
      <span className="pos-cell-name">{dish.name}</span>
      <span className="pos-cell-sub">
        {!dish.isAvailable ? t('Недоступно') : outOfStock ? t('Нет в наличии') : hasVariants ? `${t('от')} ${money(price)}` : money(price)}
      </span>
    </button>
  );
}

export function PosCategoryTile({ name, active, disabled, onClick }: { name: string; active: boolean; disabled?: boolean; onClick: () => void }) {
  return <button type="button" aria-pressed={active} className={`pos-tile pos-cell${active ? ' pos-tile--accent' : ''}`} disabled={disabled} onClick={onClick}>
    <span className="pos-cell-name">{name}</span>
  </button>;
}
