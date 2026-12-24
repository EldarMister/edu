// Port of PWA features/admin/pages/apps/ordo-guest.ts.
import { dishUnitPrice } from '@/services/api/qr';
import type { QrAdminDish, QrMenuContent } from '@/services/api/qrMenu';
import type { OrdoPromotion } from '@/services/api/ordo';
import { resolveApiImage } from '../menuImage';

/**
 * Страница заведения в приложении ordo + глазами гостя — для предпросмотра в кабинете.
 * Правила те же, что у приложения (ветка ordo, `loyalty/src/lib`) и его сервера (`backend/src/loyalty/guest/guest-menu.ts`).
 */
export interface GuestDish {
  id: string;
  name: string;
  description: string;
  photo: string | null;
  /** С вариантами — цена самого дешёвого. */
  price: number;
  oldPrice: number | null;
  /** «за 100 г». */
  per: string;
  variants: { name: string; price: number; oldPrice: number | null }[];
}
export interface GuestSection { id: string; name: string; dishes: GuestDish[] }

export const som = (value: number) => `${value.toLocaleString('ru-RU', { maximumFractionDigits: 2 })} сом`;
export const percentOff = ({ price, oldPrice }: GuestDish) => (oldPrice ? Math.round((1 - price / oldPrice) * 100) : 0);

function guestDish(dish: QrAdminDish): GuestDish | null {
  const priced = (value: string) => {
    const { unit, final } = dishUnitPrice(dish, value);
    return { price: final, oldPrice: final < unit ? unit : null };
  };
  // An older server sends no stock: such a dish is shown, as one whose stock is not kept.
  const inStock = (portions?: number | null) => portions == null || portions > 0;
  const kinds = dish.isWeighted ? [] : dish.variants;
  const variants = kinds.filter((variant) => inStock(variant.stock)).map(({ name, price }) => ({ name, ...priced(price) }));
  if (dish.isSet || !dish.isAvailable || (kinds.length ? !variants.length : !inStock(dish.stock))) return null;
  const { price, oldPrice } = [...variants].sort((a, b) => a.price - b.price)[0] ?? priced(dish.price);
  return {
    id: dish.id, name: dish.name, description: dish.description?.trim() ?? '', photo: resolveApiImage(dish.imageUrl), price, oldPrice, variants,
    per: dish.isWeighted ? `за ${dish.weightedPriceBase} ${dish.weightedMeasure === 'volume' ? 'мл' : 'г'}` : '',
  };
}

/** Разделы страницы: сначала блюда со скидкой, дальше категории в порядке вкладки «Меню». */
export function guestSections(content: QrMenuContent | undefined, search: string): GuestSection[] {
  const words = search.trim().toLowerCase();
  const sections = (content?.categories ?? []).filter((category) => category.qrVisible).map(({ id, name }) => ({
    id, name,
    dishes: content!.dishes.filter((dish) => dish.categoryId === id && dish.qrVisible).flatMap((dish) => guestDish(dish) ?? [])
      .filter((dish) => !words || `${dish.name}\n${dish.description}`.toLowerCase().includes(words)),
  }));
  const cheaper = sections.flatMap(({ dishes }) => dishes.filter((dish) => percentOff(dish) > 0));
  return [{ id: 'discounted', name: 'Со скидкой', dishes: cheaper }, ...sections].filter(({ dishes }) => dishes.length > 0);
}

const WEEKDAYS = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];

/** [1, 2, 3, 5] → «пн–ср, пт». */
function daysOf(weekdays: number[]) {
  const runs: number[][] = [];
  for (const day of weekdays) {
    const run = runs[runs.length - 1];
    if (run && run[run.length - 1] === day - 1) run.push(day);
    else runs.push([day]);
  }
  const name = (day: number) => WEEKDAYS[day - 1];
  return runs.map((run) => (run.length > 2 ? `${name(run[0])}–${name(run[run.length - 1])}` : run.map(name).join(', '))).join(', ');
}

/** «−15%», «−300 сом». */
export const promotionSize = ({ percent, amount }: OrdoPromotion) => `−${percent === null ? som(amount ?? 0) : `${percent.toLocaleString('ru-RU')}%`}`;

/** На что действует акция и когда — по строке. */
export function promotionTerms(promotion: OrdoPromotion): string[] {
  const { only, except, minAmount, minQuantity, birthday, weekdays, hours, until } = promotion;
  const thisYear = new Date().getFullYear();
  const end = until ? new Date(`${until}T00:00:00`) : null;
  const what = [
    only.length ? `На: ${only.join(', ')}` : 'На всё меню',
    except.length ? `кроме: ${except.join(', ')}` : '',
    minAmount > 0 ? `чек от ${som(minAmount)}` : '',
    minQuantity > 1 ? `от ${minQuantity} шт.` : '',
  ];
  const when = [
    birthday ? 'В день рождения' : '',
    daysOf(weekdays),
    hours ? `${hours.from}–${hours.to}` : '',
    // Срок дальше следующего года — всё равно что бессрочно.
    end && end.getFullYear() <= thisYear + 1
      ? `до ${end.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', ...(end.getFullYear() !== thisYear && { year: 'numeric' }) })}` : '',
  ];
  return [what, when].map((parts) => parts.filter(Boolean).join(' · ')).filter(Boolean);
}

const TILE_COLOURS = [
  { light: ['#F6D3E4', '#A81C63'], dark: ['#4A1B34', '#F7B9D8'] },
  { light: ['#FCE0C8', '#9A4708'], dark: ['#4A2A12', '#FBC79C'] },
  { light: ['#D2ECDA', '#17673A'], dark: ['#173A26', '#A9E0BC'] },
  { light: ['#D4E4FC', '#1C4FA3'], dark: ['#1A3158', '#B0CEFB'] },
  { light: ['#E2DAFB', '#5733B8'], dark: ['#33265E', '#CDBFFA'] },
  { light: ['#F8EABD', '#755700'], dark: ['#40330C', '#F0D98B'] },
] as const;

/** PWA /[\p{L}\p{N}]/u: Hermes builds may lack Unicode property escapes, so a letter is what has two cases. */
const isLetterOrDigit = (char: string) => char.toLowerCase() !== char.toUpperCase() || (char >= '0' && char <= '9');

/** Буква и цвета заведения без логотипа. Берутся из названия, поэтому в кабинете и в телефоне одинаковые. */
export function tileOf(name: string, theme: 'light' | 'dark') {
  const letter = ([...name].find(isLetterOrDigit) ?? '').toUpperCase();
  let sum = 0;
  for (const char of name) sum = (sum * 139 + char.codePointAt(0)!) >>> 0;
  const [background, color] = TILE_COLOURS[sum % TILE_COLOURS.length][theme];
  return { letter, background, color };
}

/** Где под парящими кнопками встают вкладки разделов и какой они высоты. */
export const PINNED = 100;
export const TABS = 50;

/** Tops of the page's parts from the start of the page; Infinity — not on the page. */
export interface PageMarks { tabs: number; name: number; who: number; headings: number[] }

/** What the scroll position means: the section in view, whether its tabs are pinned and the name is under the buttons (PWA follow). */
export function pagePosition(marks: PageMarks, scroll: { top: number; height: number; content: number }) {
  const { top, height, content } = scroll;
  const end = top > 0 && top + height >= content - 4;
  const passed = marks.headings.filter((heading) => heading - top <= PINNED + TABS + 24).length - 1;
  return {
    section: end ? marks.headings.length - 1 : Math.max(passed, 0),
    pinned: marks.tabs - top <= PINNED + 0.5,
    named: marks.name - top < PINNED - 40,
    below: marks.who - top < PINNED - 40,
  };
}
