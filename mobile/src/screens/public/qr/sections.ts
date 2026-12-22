// The menu of the guest split into tabs (PWA features/qr/MenuScreen.tsx).
import { dishFromPrice, type QrCategory, type QrDish } from '@/services/api/qr';

export const OFFERS = 'offers';
export interface MenuSection { id: string; name: string; dishes: QrDish[] }

/**
 * Категории с найденными блюдами. «Акции» — первой: все блюда со скидкой; блюда без своей категории — последними, в «Меню».
 */
export function menuSections(categories: QrCategory[], dishes: QrDish[], search: string, t: (text: string) => string): MenuSection[] {
  const query = search.trim().toLowerCase();
  const found = dishes.filter((dish) => !query || dish.name.toLowerCase().includes(query) || (dish.description ?? '').toLowerCase().includes(query));
  const byCategory = new Map<string, QrDish[]>();
  for (const dish of found) {
    const list = byCategory.get(dish.categoryId);
    if (list) list.push(dish);
    else byCategory.set(dish.categoryId, [dish]);
  }
  const result: MenuSection[] = [];
  const offers = found.filter((dish) => dishFromPrice(dish).percent > 0);
  if (offers.length > 0) result.push({ id: OFFERS, name: t('Акции'), dishes: offers });
  for (const category of categories) {
    const list = byCategory.get(category.id);
    if (!list) continue;
    result.push({ id: category.id, name: category.name, dishes: list });
    byCategory.delete(category.id);
  }
  const rest = [...byCategory.values()].flat();
  if (rest.length > 0) result.push({ id: 'other', name: t('Меню'), dishes: rest });
  return result;
}

/** The biggest discount of the menu, for the green «−20% ряд блюд» banner. */
export function offerPercent(dishes: QrDish[]) {
  return dishes.reduce((most, dish) => Math.max(most, dishFromPrice(dish).percent), 0);
}
