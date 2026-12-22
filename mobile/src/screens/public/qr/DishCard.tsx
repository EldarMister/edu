// Port of PWA features/qr/DishCard.tsx and cart.tsx.
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { FastPressable } from '@/components/FastPressable';
import { Text } from '@/components/typography';
import { dishFromPrice, type QrDish } from '@/services/api/qr';
import { IconPlus } from './icons';
import { knobShadow, useQr } from './theme';
import { DiscountBadge, DishPhoto, Stepper, press } from './ui';

/** Действия гостя с блюдом. Функции не меняются между рендерами: карточки перерисовываются только со своим количеством. */
export interface QrCart {
  /** Сколько каждого блюда добавил сам гость. */
  quantities: ReadonlyMap<string, number>;
  busy: ReadonlySet<string>;
  open: (dish: QrDish) => void;
  increase: (dish: QrDish) => void;
  decrease: (dish: QrDish) => void;
  /** Онлайн-меню: блюда только смотрят — без «+» и счётчика на карточке. */
  viewOnly?: boolean;
}
const noop = () => undefined;
const QrCartContext = React.createContext<QrCart>({ quantities: new Map(), busy: new Set(), open: noop, increase: noop, decrease: noop, viewOnly: true });
export const QrCartProvider = QrCartContext.Provider;

interface CardProps {
  dish: QrDish;
  width: number;
  /** Узкая карточка в три колонки: «Вам может понравиться» и «Что-то ещё?», фото вытянутое (1 : 1,14). */
  compact?: boolean;
}

/** Карточка блюда, подключённая к корзине гостя. */
export function CartDishCard({ dish, width, compact = false }: CardProps) {
  const cart = React.useContext(QrCartContext);
  return <DishCard dish={dish} width={width} compact={compact} quantity={cart.quantities.get(dish.id) ?? 0} disabled={cart.busy.has(dish.id)}
    viewOnly={cart.viewOnly} onOpen={cart.open} onIncrease={cart.increase} onDecrease={cart.decrease} />;
}

/** Карточка блюда: фото, поверх него «+» или счётчик, под фото — цена и название. */
const DishCard = React.memo(function DishCard({ dish, width, compact, quantity, disabled, viewOnly = false, onOpen, onIncrease, onDecrease }: CardProps & {
  quantity: number; disabled: boolean; viewOnly?: boolean; onOpen: (dish: QrDish) => void; onIncrease: (dish: QrDish) => void; onDecrease: (dish: QrDish) => void;
}) {
  const { t, from, money, c } = useQr();
  const price = dishFromPrice(dish);
  const sale = price.percent > 0;
  const label = money(price.final);
  const photo = { width, height: compact ? Math.round(width * 1.14) : width };
  return <View style={{ width }}>
    <FastPressable accessibilityRole="button" accessibilityLabel={dish.name} onPress={() => onOpen(dish)} style={press(null)}>
      <View style={[styles.photo, { borderRadius: compact ? 20 : 24, backgroundColor: c.soft }]}>
        <DishPhoto src={dish.imageUrl} name={dish.name} style={photo} />
        <DiscountBadge percent={price.percent} size={compact ? 'small' : 'card'} style={compact ? styles.badgeSmall : styles.badge} />
      </View>
      <View style={styles.body}>
        <View style={compact ? styles.pricesColumn : styles.prices}>
          <Text style={[styles.price, compact && styles.priceSmall, { color: sale ? c.sale : c.ink }]}>{dish.variants.length > 0 ? from(label) : label}</Text>
          {sale ? <Text numberOfLines={1} style={[styles.old, { color: c.dim }]}>{money(price.unit)}</Text> : null}
        </View>
        <Text numberOfLines={2} style={[styles.name, compact && styles.nameSmall, { color: c.ink }]}>{dish.name}</Text>
        {!compact && dish.description ? <Text numberOfLines={1} style={[styles.description, { color: c.dim }]}>{dish.description}</Text> : null}
      </View>
    </FastPressable>
    {/* Кнопки лежат поверх фото отдельно от ссылки на блюдо: нажатия не пересекаются. */}
    {!viewOnly ? <View pointerEvents="box-none" style={[styles.controls, { top: photo.height - 46 }]}>
      {quantity > 0
        ? <Stepper variant="card" style={styles.stepper} value={quantity} name={dish.name} disabled={disabled}
          onChange={(next) => (next > quantity ? onIncrease(dish) : onDecrease(dish))} onRemove={() => onDecrease(dish)} />
        : <FastPressable accessibilityRole="button" accessibilityLabel={`${t('Добавить')}: ${dish.name}`} accessibilityState={{ disabled }} disabled={disabled} hitSlop={5}
          onPress={() => onIncrease(dish)} style={press([styles.plus, knobShadow, { backgroundColor: c.knob }], disabled)}>
          <IconPlus size={24} color={c.ink} />
        </FastPressable>}
    </View> : null}
  </View>;
});

/** Подборка узких карточек. */
export function DishStrip({ dishes, width, gap, columns = 3 }: { dishes: QrDish[]; width: number; gap: { x: number; y: number }; columns?: number }) {
  const card = Math.floor((width - gap.x * (columns - 1)) / columns);
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: gap.x, rowGap: gap.y }}>
    {dishes.map((dish) => <CartDishCard key={dish.id} dish={dish} width={card} compact />)}
  </View>;
}

const styles = StyleSheet.create({
  photo: { overflow: 'hidden' },
  badge: { position: 'absolute', left: 12, top: 12 },
  badgeSmall: { position: 'absolute', left: 9, top: 9 },
  body: { paddingHorizontal: 5, paddingTop: 8 },
  prices: { minHeight: 22, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 4 },
  pricesColumn: { minHeight: 22, alignItems: 'flex-start' },
  price: { fontSize: 15, lineHeight: 22, fontWeight: '700' },
  priceSmall: { fontSize: 14 },
  old: { fontSize: 11, lineHeight: 17, textDecorationLine: 'line-through' },
  name: { marginTop: 1, fontSize: 13, lineHeight: 17 },
  nameSmall: { fontSize: 12, lineHeight: 15 },
  description: { marginTop: 1, fontSize: 12, lineHeight: 16 },
  controls: { position: 'absolute', left: 8, right: 8, height: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end' },
  stepper: { flex: 1 },
  plus: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 19 },
});
