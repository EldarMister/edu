import { useState } from 'react';
import type { Dish, DishVariant } from '@/types';
import { dishUnitPrice, money } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { cartLineAmounts, portionsLeft } from './cart';
import { PickFooter, PickList, PickRow, PickSheet, PickTotal } from './PickSheet';

export type VariantPick = { variant: DishVariant; quantity: number };

type SheetProps = { dish: Dish | null; onClose: () => void; zIndexClass?: string };

/** One size: for a dish of a set and for the replacement of a rejected dish. */
export function VariantPickerSheet({ dish, onAdd, actionLabel, ...sheet }: SheetProps & {
  onAdd: (variant: DishVariant) => void;
  actionLabel?: string;
}) {
  const t = useT();
  return <PickSheet {...sheet} item={dish} title={({ name }) => name} hint={() => t('Выберите размер')} label={t('Выбор варианта')}>
    {(shown) => <OneVariant dish={shown} actionLabel={actionLabel ?? t('Добавить')} onAdd={onAdd} />}
  </PickSheet>;
}

/** Guests often take several sizes at once, or a few of the same one: every size has its own counter. */
export function VariantQuantitySheet({ dish, inCart, onAdd, ...sheet }: SheetProps & {
  /** Portions already in the cart by size id. */
  inCart: Record<string, number>;
  onAdd: (picks: VariantPick[]) => void;
}) {
  const t = useT();
  return <PickSheet {...sheet} item={dish} title={({ name }) => name} hint={() => t('Выберите размер и количество')} label={t('Выбор варианта')}>
    {(shown) => <ManyVariants dish={shown} inCart={inCart} onAdd={onAdd} />}
  </PickSheet>;
}

export const variantPrice = (dish: Dish, variant: DishVariant) => money(dishUnitPrice(variant.price, dish.discountType, dish.discountValue));

function OneVariant({ dish, actionLabel, onAdd }: { dish: Dish; actionLabel: string; onAdd: (variant: DishVariant) => void }) {
  const t = useT();
  const [selected, setSelected] = useState<DishVariant | null>(null);
  return <>
    <PickList>
      {dish.variants.map((variant) => {
        const outOfStock = portionsLeft(dish, variant) === 0;
        return <PickRow key={variant.id} once name={variant.name} price={variantPrice(dish, variant)} count={selected?.id === variant.id ? 1 : 0}
          disabled={outOfStock} note={outOfStock && <span className="font-medium text-red-500">{t('Нет в наличии')}</span>}
          onChange={() => setSelected(variant)} />;
      })}
    </PickList>
    <PickFooter label={actionLabel} disabled={!selected} onConfirm={() => selected && onAdd(selected)} />
  </>;
}

/** How many portions of every size are picked; never more than there is in stock. */
export function useVariantCounts(dish: Dish) {
  const [counts, setCounts] = useState<Record<string, number>>({});
  const picks: VariantPick[] = dish.variants.map((variant) => ({ variant, quantity: counts[variant.id] ?? 0 })).filter(({ quantity }) => quantity > 0);
  const sum = (variant: DishVariant) => cartLineAmounts({ dish, variant, quantity: counts[variant.id] ?? 0 }).final;
  return {
    counts, picks, sum,
    portions: picks.reduce((all, { quantity }) => all + quantity, 0),
    total: picks.reduce((all, { variant }) => all + sum(variant), 0),
    change: (variant: DishVariant, delta: 1 | -1) => {
      const limit = portionsLeft(dish, variant) ?? Infinity;
      setCounts((current) => ({ ...current, [variant.id]: Math.max(0, Math.min(limit, (current[variant.id] ?? 0) + delta)) }));
    },
  };
}

function ManyVariants({ dish, inCart, onAdd }: { dish: Dish; inCart: Record<string, number>; onAdd: (picks: VariantPick[]) => void }) {
  const t = useT();
  const { counts, change, picks, portions, total, sum } = useVariantCounts(dish);

  return <>
    <PickList>
      {dish.variants.map((variant) => {
        const count = counts[variant.id] ?? 0;
        const left = portionsLeft(dish, variant);
        const price = variantPrice(dish, variant);
        const full = left !== undefined && count >= left;
        return <PickRow key={variant.id} name={variant.name} price={price} count={count} full={full} disabled={left === 0}
          detail={count > 1 ? <PickSum count={count} price={price} sum={sum(variant)} /> : price}
          note={left === 0 ? <span className="font-medium text-red-500">{t('Нет в наличии')}</span>
            : full ? <span className="font-medium text-warning">{t('Осталось')}: {left}</span>
              : !count && inCart[variant.id] > 0 && <span className="text-primary">{t('В заказе')}: {inCart[variant.id]}</span>}
          onChange={(delta) => change(variant, delta)} />;
      })}
    </PickList>
    <PickFooter start={<PickTotal value={total} />}
      label={`${t('Добавить')}${portions ? ` · ${portions} ${t('шт.')}` : ''}`} disabled={!portions} onConfirm={() => onAdd(picks)} />
  </>;
}

export function PickSum({ count, price, sum }: { count: number; price: string; sum: number }) {
  return <>{count} × {price} = <span className="font-semibold text-text-primary">{money(sum)}</span></>;
}
