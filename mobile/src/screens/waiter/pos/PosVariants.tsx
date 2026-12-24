import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from '@/components/typography';
import { useT } from '@/lib/i18n';
import { portionsLeft } from '@/store/cart';
import { usePos } from '@/theme/pos';
import type { Dish, DishVariant } from '@/types';
import { PickOpening, type PickWindow } from '../PickSheet';
import { PickSum, useVariantCounts, variantPrice, type VariantPick } from '../VariantPickerSheet';
import { PosDialog, TileGrid } from './PosParts';
import { PosPickFooter, PosPickTile } from './PosPick';

type WindowProps = { dish: Dish | null; onClose: () => void };
type OpenProps<Props> = PickWindow & Omit<Props, 'dish'> & { dish: Dish };
type ManyProps = WindowProps & { onAdd: (picks: VariantPick[]) => void };
type OneProps = WindowProps & { onPick: (variant: DishVariant) => void };

/** PWA PosVariants: the sizes of a dish on the cash desk, several of them and several portions of each go to the check at once. */
export function PosVariants({ dish, ...props }: ManyProps) {
  return <PickOpening item={dish}>{(shown, sheet) => <ManyVariants dish={shown} {...sheet} {...props} />}</PickOpening>;
}

/** PWA PosOneVariant: one touch on a size takes it, for the replacement of a rejected dish. */
export function PosOneVariant({ dish, ...props }: OneProps) {
  return <PickOpening item={dish}>{(shown, sheet) => <OneVariant dish={shown} {...sheet} {...props} />}</PickOpening>;
}

function ManyVariants({ dish, onAdd, ...sheet }: OpenProps<ManyProps>) {
  const t = useT();
  const { counts, change, picks, portions, total, sum } = useVariantCounts(dish);
  return (
    <PosDialog {...sheet} title={dish.name} translate={false} width={672}
      footer={<PosPickFooter total={total} disabled={!portions} onCancel={sheet.onClose} onConfirm={() => onAdd(picks)}
        label={`${t('Добавить')}${portions ? ` · ${portions} ${t('шт.')}` : ''}`} />}>
      <Sizes title="Выберите размер и количество">
        {dish.variants.map((variant) => {
          const count = counts[variant.id] ?? 0;
          const left = portionsLeft(dish, variant);
          const price = variantPrice(dish, variant);
          const full = left !== undefined && count >= left;
          return <PosPickTile key={variant.id} name={variant.name} count={count} full={full} disabled={left === 0}
            note={left === 0 ? t('Нет в наличии') : full ? `${t('Осталось')}: ${left}`
              : count > 1 ? <PickSum quiet count={count} price={price} sum={sum(variant)} /> : price}
            onChange={(delta) => change(variant, delta)} />;
        })}
      </Sizes>
    </PosDialog>
  );
}

function OneVariant({ dish, onPick, ...sheet }: OpenProps<OneProps>) {
  const t = useT();
  return (
    <PosDialog {...sheet} title={dish.name} translate={false} width={672}>
      <Sizes title="Выберите размер">
        {dish.variants.map((variant) => {
          const outOfStock = portionsLeft(dish, variant) === 0;
          return <PosPickTile key={variant.id} once name={variant.name} count={0} disabled={outOfStock}
            note={outOfStock ? t('Нет в наличии') : variantPrice(dish, variant)} onChange={() => onPick(variant)} />;
        })}
      </Sizes>
    </PosDialog>
  );
}

function Sizes({ title, children }: { title: string; children: React.ReactNode }) {
  const c = usePos();
  return <View style={styles.sizes}>
    <Text translate accessibilityRole="header" style={[styles.title, { color: c.muted }]}>{title}</Text>
    <TileGrid>{children}</TileGrid>
  </View>;
}

const styles = StyleSheet.create({
  // PWA space-y-2 py-2.
  sizes: { gap: 8, paddingVertical: 8 },
  title: { fontSize: 14, fontWeight: '500' },
});
