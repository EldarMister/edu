import { createContext, memo, useContext } from 'react';
import type { QrDish } from './api';
import { DishCard } from './DishCard';

/** Действия гостя с блюдом. Вне провайдера (предпросмотр в кабинете) — карточки «немые». */
export interface QrCart {
  /** Сколько этого блюда добавил сам гость. */
  quantityOf: (dishId: string) => number;
  isBusy: (dishId: string) => boolean;
  open: (dish: QrDish) => void;
  increase: (dish: QrDish) => void;
  decrease: (dish: QrDish) => void;
  /** Онлайн-меню: блюда только смотрят — без «+» и счётчика на карточке. */
  viewOnly?: boolean;
}

const noop = () => undefined;
const EMPTY_CART: QrCart = { quantityOf: () => 0, isBusy: () => false, open: noop, increase: noop, decrease: noop };

const QrCartContext = createContext<QrCart>(EMPTY_CART);

export const QrCartProvider = QrCartContext.Provider;

export function useQrCart(): QrCart {
  return useContext(QrCartContext);
}

/** Карточка блюда, подключённая к корзине гостя. */
export const CartDishCard = memo(function CartDishCard({ dish, compact = false, tall = false }: { dish: QrDish; compact?: boolean; tall?: boolean }) {
  const cart = useQrCart();
  return (
    <DishCard
      dish={dish}
      compact={compact}
      tall={tall}
      quantity={cart.quantityOf(dish.id)}
      disabled={cart.isBusy(dish.id)}
      viewOnly={cart.viewOnly}
      onOpen={() => cart.open(dish)}
      onIncrease={() => cart.increase(dish)}
      onDecrease={() => cart.decrease(dish)}
    />
  );
});

/** Блюда, которые гость может заказать сам: без сетов и без стоп-листа. */
export function orderableDishes(dishes: QrDish[]): QrDish[] {
  return dishes.filter((dish) => !dish.isSet && dish.isAvailable);
}
