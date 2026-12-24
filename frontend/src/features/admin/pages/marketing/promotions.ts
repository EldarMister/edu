import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useNotifications } from '@/store/notifications';
import { financeDay } from '../finance/finance-format';

/** Who may close a check with the discount at payment (not «Кто принимает оплату» of the payment settings). */
export const accessLabels = { waiter: 'Официант', cashier: 'Кассир', both: 'Официант и кассир' };
export type Access = keyof typeof accessLabels;
/**
 * Who applies the discount as things are now: when only the till takes payment, «Официант и кассир» works as the cashier.
 * The saved value is kept, so it works for waiters again once they take payment.
 */
export const effectiveAccess = (access: Access, paymentTaker: 'waiter' | 'register'): Access =>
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
  /** In the app of the guests: null — as its kind says, see `guestsSee`. */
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
  /** «Кто принимает оплату» from the payment settings: with «register» a waiter takes no payment at all. */
  paymentTaker: 'waiter' | 'register';
}

export function template(kind?: string): Rule {
  const birthday = kind === 'birthday';
  const holiday = kind === 'holiday';
  return {
    name: birthday ? 'День рождения' : holiday ? 'Праздничная скидка' : '',
    type: 'percent', value: holiday ? '10' : '5', access: 'both', enabled: true, automatic: holiday, birthday, roundTotal: false,
    startDate: financeDay(), endDate: holiday ? financeDay() : null, startTime: '00:00', endTime: '23:59',
    weekdays: [1, 2, 3, 4, 5, 6, 7], minAmount: '0', minQuantity: 1,
    categoryIds: [], dishIds: [], excludedCategoryIds: [], excludedDishIds: [],
  };
}

/** Unless told otherwise, guests learn of the promotions that come to them by themselves. The same rule is in `guestPromotions` of the server. */
export const guestsSee = (rule: Rule) => rule.guestVisible ?? (rule.automatic || rule.birthday);

export function fields({ id, cafeId, updatedAt, ...rule }: Promotion): Rule { return rule; }

export function discountLabel(type: string, value: string) {
  return '−' + Number(value).toLocaleString('ru-RU') + (type === 'percent' ? '%' : ' с');
}

const url = '/admin/promotions';
const queryKey = ['admin', 'promotions'];
export function usePromotions() {
  return useQuery({ queryKey, queryFn: async () => (await api.get<Catalog>(url)).data });
}

type Change = { rule: Rule; id?: string } | { remove: string } | { access: Access };
export function useChangePromotion() {
  const client = useQueryClient();
  const push = useNotifications(s => s.push);
  return useMutation({
    mutationFn: async (change: Change) => {
      if ('remove' in change) await api.delete(url + '/' + change.remove);
      else if ('access' in change) await api.put(url + '/menu-access', change);
      else {
        const body = { ...change.rule, value: Number(change.rule.value.replace(',', '.')),
          minAmount: Number(change.rule.minAmount.replace(',', '.')) };
        if (change.id) await api.put(url + '/' + change.id, body);
        else await api.post(url, body);
      }
    },
    onSuccess: async (_, change) => {
      await client.invalidateQueries({ queryKey });
      push({ type: 'success', at: new Date().toISOString(),
        message: 'remove' in change ? 'Акция удалена' : 'access' in change ? 'Права сохранены' : 'Акция сохранена' });
    },
  });
}
