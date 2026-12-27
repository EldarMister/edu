import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from '@/components/typography';
import { useT } from '@/lib/i18n';
import { POS_DISH_TONES, usePos } from '@/theme/pos';
import type { Category, Dish } from '@/types';
import { dishUnitPrice, minDishUnitPrice, money } from '@/utils/format';
import { dishOutOfStock } from './posModel';
import { Tile, tileText } from './PosParts';

/** Every category has a colour of its own; its dishes wear it (PWA pos/PosDish). */
export function usePosTones(categories: readonly Pick<Category, 'id'>[]) {
  return React.useMemo(() => new Map<string, string>(categories.map(({ id }, index) => [id, POS_DISH_TONES[index % POS_DISH_TONES.length]])), [categories]);
}

/** A dish of the menu as a tile: its name, its price or why it cannot be sold, and how many are in the order. */
export function PosDishTile({ dish, tone = POS_DISH_TONES[0], count = 0, disabled = false, onPress }: {
  dish: Dish; tone?: string; count?: number; disabled?: boolean; onPress: () => void;
}) {
  const t = useT();
  const c = usePos();
  const hasVariants = dish.variants.length > 0;
  const price = hasVariants ? minDishUnitPrice(dish) : dishUnitPrice(dish.price, dish.discountType, dish.discountValue);
  const outOfStock = dishOutOfStock(dish);
  const off = disabled || !dish.isAvailable || outOfStock;
  return <Tile square minHeight={0} fill={tone} disabled={off} onPress={onPress} style={[styles.cell, off && styles.cellOff]}>
    {(ink) => <>
      {count > 0 ? <View pointerEvents="none" style={[styles.countCorner, { borderTopColor: c.inkFill }]} /> : null}
      {count > 0 ? <Text style={[styles.count, { color: c.inkOn }]}>{count}</Text> : null}
      <Text numberOfLines={3} style={[tileText(ink), styles.cellName]}>{dish.name}</Text>
      <Text numberOfLines={1} style={styles.cellSub}>
        {!dish.isAvailable ? t('Недоступно') : outOfStock ? t('Нет в наличии') : hasVariants ? `${t('от')} ${money(price)}` : money(price)}
      </Text>
    </>}
  </Tile>;
}

export function PosCategoryTile({ name, active, disabled, translate = false, onPress }: {
  name: string; active: boolean; disabled?: boolean; translate?: boolean; onPress: () => void;
}) {
  return <Tile square minHeight={0} lines={3} translate={translate} kind={active ? 'accent' : 'plain'} pressed={active} disabled={disabled}
    onPress={onPress} style={styles.cell} textStyle={styles.cellName}>{name}</Tile>;
}

const styles = StyleSheet.create({
  cell: { flex: 1, flexDirection: 'column', gap: 4, paddingVertical: 6, paddingHorizontal: 8, overflow: 'hidden' },
  cellOff: { opacity: 0.45 },
  cellName: { flexShrink: 1, lineHeight: 18 },
  cellSub: { fontSize: 14, color: 'rgba(255, 255, 255, 0.72)' },
  countCorner: { position: 'absolute', top: 0, right: 0, width: 0, height: 0, borderTopWidth: 26, borderLeftWidth: 26, borderLeftColor: 'transparent' },
  count: { position: 'absolute', top: 0, right: 2, fontSize: 11, lineHeight: 14, fontWeight: '700' },
});
