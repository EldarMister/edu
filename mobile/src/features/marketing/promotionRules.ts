// Port of PWA features/admin/pages/marketing/promotions.ts (the rules) and the checks of PromotionEditor/PromotionsPage.
import { financeDay, parseMoney } from '@/features/finance/format';

/** Who may close a check with the discount at payment (not «Кто принимает оплату» of the payment settings). */
export const accessLabels = { waiter: 'Официант', cashier: 'Кассир', both: 'Официант и кассир' };
export type Access = keyof typeof accessLabels;
/** «Кто принимает оплату» from the payment settings: with «register» a waiter takes no payment at all. */
export type PaymentTaker = 'waiter' | 'register';
/**
 * Who applies the discount as things are now: when only the till takes payment, «Официант и кассир» works as the cashier.
 * The saved value is kept, so it works for waiters again once they take payment.
 */
export const effectiveAccess = (access: Access, paymentTaker: PaymentTaker): Access =>
  paymentTaker === 'register' && access === 'both' ? 'cashier' : access;
export const weekdays = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

export interface Rule {
  name: string;
  type: 'percent' | 'fixed';
  value: string;
  access: Access;
  enabled: boolean;
  automatic: boolean;
  birthday: boolean;
  /** In the app of the guests: null — as its kind says, see `guestsSee`. An older server does not send it. */
  guestVisible?: boolean | null;
  /** The check with the promotion is paid in whole soms (up to 50 tyiyn down, above 50 up). */
  roundTotal: boolean;
  startDate: string;
  endDate: string | null;
  startTime: string;
  endTime: string;
  weekdays: number[];
  minAmount: string;
  minQuantity: number;
  categoryIds: string[];
  dishIds: string[];
  excludedCategoryIds: string[];
  excludedDishIds: string[];
}
export type Promotion = Rule & { id: string; cafeId: string; updatedAt: string };
type Category = { id: string; name: string };
export interface Catalog {
  promotions: Promotion[];
  categories: Category[];
  dishes: (Category & { categoryId: string; discountType: 'none' | Rule['type']; discountValue: string; excludeFromDiscounts?: boolean })[];
  menuDiscountAccess: Access;
  paymentTaker: PaymentTaker;
}

export function template(kind?: string, today = financeDay()): Rule {
  const birthday = kind === 'birthday';
  const holiday = kind === 'holiday';
  return {
    name: birthday ? 'День рождения' : holiday ? 'Праздничная скидка' : '',
    type: 'percent', value: holiday ? '10' : '5', access: 'both', enabled: true, automatic: holiday, birthday, roundTotal: false,
    startDate: today, endDate: holiday ? today : null, startTime: '00:00', endTime: '23:59',
    weekdays: [1, 2, 3, 4, 5, 6, 7], minAmount: '0', minQuantity: 1,
    categoryIds: [], dishIds: [], excludedCategoryIds: [], excludedDishIds: [],
  };
}

/** Unless told otherwise, guests learn of the promotions that come to them by themselves. The same rule is in `guestPromotions` of the server. */
export const guestsSee = (rule: Pick<Rule, 'guestVisible' | 'automatic' | 'birthday'>) => rule.guestVisible ?? (rule.automatic || rule.birthday);

/** The editable part of a saved promotion; the server sends the amounts as decimal strings. */
export function fields({ id: _id, cafeId: _cafeId, updatedAt: _updatedAt, ...rule }: Promotion): Rule {
  return { ...rule, value: String(rule.value), minAmount: String(rule.minAmount) };
}

export function discountLabel(type: string, value: string) {
  return '−' + Number(value).toLocaleString('ru-RU') + (type === 'percent' ? '%' : ' с');
}

/** PWA PromotionsPage filter: index 0 is «Все статусы», the rest are the statuses `promotionStatus` returns. */
export const promotionStatuses = ['Все статусы', 'Включена', 'Запланирована', 'Завершена', 'Отключена'];
export function promotionStatus(rule: Pick<Rule, 'enabled' | 'startDate' | 'endDate'>, today = financeDay()) {
  return !rule.enabled ? 4 : rule.startDate > today ? 2 : rule.endDate && rule.endDate < today ? 3 : 1;
}

const date = (day: string) => day.split('-').reverse().join('.');
/** «01.12.2026 – 31.12.2026», one day alone, or the start « · без срока» (`noEnd` is that word translated). */
export function promotionPeriod(rule: Pick<Rule, 'startDate' | 'endDate'>, noEnd = 'без срока') {
  return date(rule.startDate) + (rule.endDate ? rule.startDate === rule.endDate ? '' : ' – ' + date(rule.endDate) : ' · ' + noEnd);
}
/** «Ежедневно», or the chosen weekdays; the caller translates the parts. */
export function promotionDays(rule: Pick<Rule, 'weekdays'>) {
  return rule.weekdays.length === 7 ? ['Ежедневно'] : rule.weekdays.map((day) => weekdays[day - 1]);
}

/** The search and status filter of the list. */
export function visiblePromotions<T extends Promotion>(promotions: T[], search: string, filter: number, today = financeDay()) {
  const needle = search.trim().toLowerCase();
  return promotions.filter((promotion) => promotion.name.toLowerCase().includes(needle)
    && (filter === 0 || promotionStatus(promotion, today) === filter));
}

const time = /^([01]\d|2[0-3]):[0-5]\d$/;

/** PWA PromotionEditor submit checks; the time and date ones stand in for the browser's own checks of its inputs. */
export function promotionError(rule: Rule) {
  const amount = parseMoney(rule.value);
  const min = parseMoney(rule.minAmount || '0');
  if (!rule.name.trim()) return 'Введите название акции';
  if (!amount || amount < 0 || amount > (rule.type === 'percent' ? 100 : 99999999.99)) {
    return rule.type === 'percent' ? 'Укажите скидку от 0,01 до 100%' : 'Укажите положительную сумму скидки';
  }
  if (!rule.startDate || (rule.endDate && rule.endDate < rule.startDate)) return 'Проверьте даты акции';
  if (!rule.weekdays.length) return 'Выберите хотя бы один день недели';
  if (!time.test(rule.startTime) || !time.test(rule.endTime)) return 'Укажите время в формате ЧЧ:ММ';
  if (min == null || min < 0 || min > 99999999.99) return 'Проверьте минимальную сумму чека';
  if (!Number.isInteger(rule.minQuantity) || rule.minQuantity < 1 || rule.minQuantity > 99999) {
    return 'Укажите количество блюд от 1 до 99999';
  }
  return '';
}

/** The request body: the amounts as numbers, as the PWA sends them. */
export function promotionBody(rule: Rule) {
  return { ...rule, value: Number(rule.value.replace(',', '.')), minAmount: Number(rule.minAmount.replace(',', '.')) };
}

/** «ЧЧ:ММ» typed as digits: the colon comes by itself. */
export function typedTime(text: string) {
  const digits = text.replace(/\D/g, '').slice(0, 4);
  return digits.length > 2 ? `${digits.slice(0, 2)}:${digits.slice(2)}` : digits;
}

/**
 * The picker of «На что действует скидка» / «Исключения»: categories, then the dishes; dishes marked «Не участвует в
 * скидках» in their card never take a promotion, so they are not offered.
 */
export function itemOptions(catalog: Pick<Catalog, 'categories' | 'dishes'>, categoryWord = 'Категория') {
  const categories = new Map(catalog.categories.map((category) => [category.id, category.name]));
  return [
    ...catalog.categories.map((category) => ({ value: 'c' + category.id, label: categoryWord + ' · ' + category.name })),
    ...catalog.dishes.filter((dish) => !dish.excludeFromDiscounts)
      .map((dish) => ({ value: 'd' + dish.id, label: dish.name + ' · ' + categories.get(dish.categoryId) })),
  ];
}

type ItemKeys = Pick<Rule, 'categoryIds' | 'dishIds' | 'excludedCategoryIds' | 'excludedDishIds'>;
const itemKeys = (exclude: boolean) => exclude
  ? { category: 'excludedCategoryIds', dish: 'excludedDishIds' } as const
  : { category: 'categoryIds', dish: 'dishIds' } as const;

/** The chosen items of one list (`c<id>` categories, `d<id>` dishes) and every item used in either list. */
export function chosenItems(rule: ItemKeys, exclude: boolean) {
  const keys = itemKeys(exclude);
  const selected = [...rule[keys.category].map((id) => 'c' + id), ...rule[keys.dish].map((id) => 'd' + id)];
  const used = new Set([...rule.categoryIds, ...rule.excludedCategoryIds].map((id) => 'c' + id)
    .concat([...rule.dishIds, ...rule.excludedDishIds].map((id) => 'd' + id)));
  return { selected, used };
}

/** Adds or takes away one item of the list. */
export function toggleItem(rule: ItemKeys, exclude: boolean, value: string): Partial<Rule> {
  const keys = itemKeys(exclude);
  const key = value.startsWith('c') ? keys.category : keys.dish;
  const id = value.slice(1);
  return { [key]: rule[key].includes(id) ? rule[key].filter((item) => item !== id) : [...rule[key], id] };
}
