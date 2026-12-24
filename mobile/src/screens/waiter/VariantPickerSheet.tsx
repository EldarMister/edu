import React from 'react';
import { StyleSheet } from 'react-native';
import { Text } from '@/components/typography';
import { useT } from '@/lib/i18n';
import { cartLineAmounts, portionsLeft } from '@/store/cart';
import { colors } from '@/theme';
import type { Dish, DishVariant } from '@/types';
import { dishUnitPrice, money } from '@/utils/format';
import { PickFooter, PickOpening, PickOutOfStock, PickRow, PickSheet, PickTotal, type PickWindow } from './PickSheet';

export type VariantPick = { variant: DishVariant; quantity: number };

type SheetProps = { dish: Dish | null; onClose: () => void };
type OpenProps<Props> = PickWindow & Omit<Props, 'dish'> & { dish: Dish };

type OneVariantProps = SheetProps & { onAdd: (variant: DishVariant) => void; actionLabel?: string };
type ManyVariantsProps = SheetProps & {
  /** Portions already in the cart by size id. */
  inCart: Record<string, number>;
  onAdd: (picks: VariantPick[]) => void;
};

/** PWA VariantPickerSheet, one size: for a dish of a set and for the replacement of a rejected dish. */
export function VariantPickerSheet({ dish, ...props }: OneVariantProps) {
  return <PickOpening item={dish}>{(shown, sheet) => <OneVariant dish={shown} {...sheet} {...props} />}</PickOpening>;
}

/** PWA VariantQuantitySheet: guests often take several sizes at once, or a few of the same one, so every size has its own counter. */
export function VariantQuantitySheet({ dish, ...props }: ManyVariantsProps) {
  return <PickOpening item={dish}>{(shown, sheet) => <ManyVariants dish={shown} {...sheet} {...props} />}</PickOpening>;
}

export const variantPrice = (dish: Dish, variant: DishVariant) => money(dishUnitPrice(variant.price, dish.discountType, dish.discountValue));

function OneVariant({ dish, actionLabel = 'Добавить', onAdd, ...sheet }: OpenProps<OneVariantProps>) {
  const t = useT();
  const [selected, setSelected] = React.useState<DishVariant | null>(null);
  return (
    <PickSheet {...sheet} title={dish.name} hint={t('Выберите размер')} label={t('Выбор варианта')}
      footer={<PickFooter label={t(actionLabel)} disabled={!selected} onConfirm={() => { if (selected) onAdd(selected); }} />}>
      {dish.variants.map((variant) => {
        const outOfStock = portionsLeft(dish, variant) === 0;
        return <PickRow key={variant.id} once name={variant.name} price={variantPrice(dish, variant)} count={selected?.id === variant.id ? 1 : 0}
          disabled={outOfStock} note={outOfStock ? <PickOutOfStock /> : null} onChange={() => setSelected(variant)} />;
      })}
    </PickSheet>
  );
}

/** How many portions of every size are picked; never more than there is in stock. */
export function useVariantCounts(dish: Dish) {
  const [counts, setCounts] = React.useState<Record<string, number>>({});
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

function ManyVariants({ dish, inCart, onAdd, ...sheet }: OpenProps<ManyVariantsProps>) {
  const t = useT();
  const { counts, change, picks, portions, total, sum } = useVariantCounts(dish);
  return (
    <PickSheet {...sheet} title={dish.name} hint={t('Выберите размер и количество')} label={t('Выбор варианта')}
      footer={<PickFooter start={<PickTotal value={total} />} label={`${t('Добавить')}${portions ? ` · ${portions} ${t('шт.')}` : ''}`}
        disabled={!portions} onConfirm={() => onAdd(picks)} />}>
      {dish.variants.map((variant) => {
        const count = counts[variant.id] ?? 0;
        const left = portionsLeft(dish, variant);
        const price = variantPrice(dish, variant);
        const full = left !== undefined && count >= left;
        return <PickRow key={variant.id} name={variant.name} price={price} count={count} full={full} disabled={left === 0}
          detail={count > 1 ? <PickSum count={count} price={price} sum={sum(variant)} /> : price}
          note={left === 0 ? <PickOutOfStock />
            : full ? <Text style={styles.left}>{t('Осталось')}: {left}</Text>
              : !count && inCart[variant.id] > 0 ? <Text style={styles.inCart}>{t('В заказе')}: {inCart[variant.id]}</Text> : null}
          onChange={(delta) => change(variant, delta)} />;
      })}
    </PickSheet>
  );
}

/** «2 × 495 с = 990 с»; `quiet` keeps the colour of the text around it. */
export function PickSum({ count, price, sum, quiet = false }: { count: number; price: string; sum: number; quiet?: boolean }) {
  return <>{count} × {price} = <Text style={[styles.sum, !quiet && styles.sumInk]}>{money(sum)}</Text></>;
}

const styles = StyleSheet.create({
  left: { fontWeight: '500', color: colors.warning },
  inCart: { color: colors.primary },
  sum: { fontWeight: '600' },
  sumInk: { color: colors.textPrimary },
});
