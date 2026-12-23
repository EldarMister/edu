import type { Dish, Menu, MenuCategory } from '../api/types';

/** The dishes that cost less now, gathered in a section of their own before the others. */
export const DISCOUNTED = 'discounted';

export const discountOf = ({ price, oldPrice }: Pick<Dish, 'price' | 'oldPrice'>) => (oldPrice ? Math.round((1 - price / oldPrice) * 100) : 0);

/** The menu as the page shows it: only what fits the search, without empty sections. */
export function menuSections(categories: MenuCategory[], query: string, discounted: string): MenuCategory[] {
  const words = query.trim().toLowerCase();
  const found = categories.map((category) => ({
    ...category,
    dishes: words ? category.dishes.filter(({ name, description }) => `${name}\n${description ?? ''}`.toLowerCase().includes(words)) : category.dishes,
  }));
  const cheaper = found.flatMap(({ dishes }) => dishes.filter((dish) => discountOf(dish) > 0));
  return [{ id: DISCOUNTED, name: discounted, dishes: cheaper }, ...found].filter(({ dishes }) => dishes.length > 0);
}

/** What goes well with a dish: its neighbours in the menu first, then the rest. */
export function alsoLike({ categories }: Pick<Menu, 'categories'>, dish: Dish, count: number): Dish[] {
  const own = categories.find(({ dishes }) => dishes.some(({ id }) => id === dish.id));
  return [own, ...categories.filter((one) => one !== own)].flatMap((one) => one?.dishes ?? []).filter(({ id }) => id !== dish.id).slice(0, count);
}

export type MenuRow = { key: string; section: number; height: number } & ({ title: string } | { dishes: Dish[] });

/** Heights of what a row is made of, in px. */
export interface MenuSizes { title: number; photo: number; words: number; description: number; gap: number }

/**
 * The page row by row, each of a height known beforehand: only what is on the screen is drawn, and the tabs know
 * where every section begins.
 */
export function menuRows(sections: MenuCategory[], sizes: MenuSizes): MenuRow[] {
  return sections.flatMap(({ id, name, dishes }, section) => {
    const rows: MenuRow[] = [{ key: id, section, height: sizes.title, title: name }];
    for (let i = 0; i < dishes.length; i += 2) {
      const pair = dishes.slice(i, i + 2);
      const told = pair.some(({ description }) => description);
      rows.push({ key: `${id}/${pair[0]!.id}`, section, height: sizes.photo + sizes.words + (told ? sizes.description : 0) + sizes.gap, dishes: pair });
    }
    return rows;
  });
}

const SITES = {
  instagram: ['Instagram', 'https://instagram.com/'], facebook: ['Facebook', 'https://facebook.com/'], tiktok: ['TikTok', 'https://www.tiktok.com/@'],
  telegram: ['Telegram', 'https://t.me/'], twitter: ['X (Twitter)', 'https://x.com/'], youtube: ['YouTube', 'https://youtube.com/@'],
} as const;

/** The owner writes a whole address or only the name of the account. The same rule is in the QR menu of EDU POS. */
export function socialLink({ kind, account }: Menu['socials'][number]) {
  const [site, base] = SITES[kind];
  const text = account.trim();
  const whole = /^https?:\/\//i.test(text) ? text : /^[\w-]+(\.[\w-]+)+\//.test(text) ? `https://${text}` : null;
  const name = text.replace(/^@/, '');
  return { site, url: whole ?? base + encodeURIComponent(name), shown: whole ? whole.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '') : `@${name}` };
}
