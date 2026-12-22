import type { AdminDish } from '@/services/api/admin';

export type { MenuView } from '@/navigation/adminWorkspaceNavigation';
export function menuKind(dish: Pick<AdminDish, 'catalogKind' | 'hasDirectStock' | 'isSet'>): 'goods' | 'recipe' {
  if (dish.isSet) return 'recipe';
  return dish.catalogKind ?? (dish.hasDirectStock ? 'goods' : 'recipe');
}
export function filterMenuDishes(dishes: AdminDish[], view: 'goods' | 'recipes', availability = '') {
  return dishes.filter(dish => menuKind(dish) === (view === 'goods' ? 'goods' : 'recipe') &&
    (!availability || (availability === 'visible' ? dish.isAvailable && dish.isActive : !dish.isAvailable || !dish.isActive)))
    .sort((a, b) => a.name.localeCompare(b.name, 'ru'));
}

/** PWA MenuPage nameInitials: initials of the first words, or the first two letters, for an entry without a photo. */
export function nameInitials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? words.slice(0, 3).map((word) => word[0]).join('') : (words[0] ?? '').slice(0, 2);
  return letters.toLocaleUpperCase('ru-RU');
}
