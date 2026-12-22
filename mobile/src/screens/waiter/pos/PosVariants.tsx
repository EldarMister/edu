import React from 'react';
import { StyleSheet } from 'react-native';
import { Text } from '@/components/typography';
import { usePos } from '@/theme/pos';
import type { Dish, DishVariant } from '@/types';
import { dishUnitPrice, money } from '@/utils/format';
import { PosDialog, Tile, TileGrid } from './PosParts';

/** The sizes of a dish on the cash desk: one touch on a size adds it, like a dish tile. */
export function PosVariants({ dish, onClose, onAdd }: { dish: Dish | null; onClose: () => void; onAdd: (variant: DishVariant) => void }) {
  const c = usePos();
  const last = React.useRef(dish);
  if (dish) last.current = dish;
  const shown = dish ?? last.current;
  if (!shown) return null;
  return <PosDialog visible={!!dish} title={shown.name} translate={false} width={672} onClose={onClose}>
    <Text translate style={[styles.group, { color: c.muted }]}>Выберите размер</Text>
    <TileGrid>
      {shown.variants.slice().sort((a, b) => a.sortOrder - b.sortOrder).map((variant) => {
        const outOfStock = !!shown.trackInventory && typeof variant.stock === 'number' && variant.stock <= 0;
        return <Tile key={variant.id} square disabled={outOfStock} minHeight={92} style={styles.tile} onPress={() => onAdd(variant)}>
          {(ink) => <>
            <Text numberOfLines={3} style={[styles.name, { color: ink }]}>{variant.name}</Text>
            <Text translate={outOfStock} style={[styles.sub, { color: ink }]}>{outOfStock ? 'Нет в наличии'
              : money(dishUnitPrice(variant.price, shown.discountType, shown.discountValue))}</Text>
          </>}
        </Tile>;
      })}
    </TileGrid>
  </PosDialog>;
}

const styles = StyleSheet.create({
  group: { fontSize: 14, fontWeight: '500' },
  tile: { flexDirection: 'column', gap: 4, paddingVertical: 8 },
  name: { fontSize: 15, fontWeight: '500', textAlign: 'center' },
  sub: { fontSize: 13, opacity: 0.85, textAlign: 'center' },
});
