import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { DiscountAccess, OrderItemStatus, Prisma, Promotion } from '@prisma/client';
import { isPlainWaiter, type PaymentActor } from '../payments/payment-taker';
import { allocateCents } from './order-net';
import type { orderInclude } from './order.helpers';

type Order = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;
type Rule = Pick<Promotion, 'enabled' | 'type' | 'value' | 'roundTotal' | 'startDate' | 'endDate' | 'weekdays' | 'startTime' | 'endTime'
  | 'minAmount' | 'minQuantity' | 'categoryIds' | 'dishIds' | 'excludedCategoryIds' | 'excludedDishIds'>;
type QuotedOrder = Pick<Order, 'finalAmount' | 'roundingAmount' | 'roundOrderTotal' | 'deliveryFee' | 'packagingFee'> & {
  items: Pick<Order['items'][number], 'id' | 'dishId' | 'status' | 'quantity' | 'discountAmount' | 'finalPrice'>[];
};

/** What the employee chose at payment. The client never sends the size of the discount: the server works it out. */
export type PromotionSelection = { promotionId?: string; birthdayConfirmed?: boolean };

export const OFFER_CHANGED = 'Сумма или условия акции изменились. Обновите условия оплаты';
const BISHKEK_OFFSET = 6 * 3_600_000;
const ACCESS_DENIED: Record<Exclude<DiscountAccess, 'both'>, string> = {
  cashier: 'Эту скидку оформляет только кассир',
  waiter: 'Эту скидку оформляет только официант',
};

/**
 * Who may take payment with a discount. A waiter is an employee at the terminal without the till's rights, as for
 * «Кто принимает оплату»; the owner, an administrator and the till's staff are the till.
 */
export function discountAccessError(access: DiscountAccess, actor: PaymentActor) {
  const waiter = isPlainWaiter(actor);
  if (access === 'cashier' && waiter) return ACCESS_DENIED.cashier;
  if (access === 'waiter' && !waiter) return ACCESS_DENIED.waiter;
  return null;
}

/** The rule works at this moment of Bishkek time. A night interval belongs to the day (and weekday) it starts on. */
export function promotionActive(rule: Pick<Rule, 'enabled' | 'startDate' | 'endDate' | 'weekdays' | 'startTime' | 'endTime'>, now: Date) {
  if (!rule.enabled) return false;
  const local = new Date(now.getTime() + BISHKEK_OFFSET);
  const time = local.toISOString().slice(11, 16);
  if (rule.startTime > rule.endTime) {
    if (time < rule.startTime && time > rule.endTime) return false;
    if (time <= rule.endTime) local.setUTCDate(local.getUTCDate() - 1);
  } else if (time < rule.startTime || time > rule.endTime) return false;
  const date = local.toISOString().slice(0, 10);
  return date >= rule.startDate && (!rule.endDate || date <= rule.endDate)
    && rule.weekdays.includes(local.getUTCDay() || 7);
}

const isActive = (item: { status: OrderItemStatus }) =>
  item.status !== OrderItemStatus.rejected && item.status !== OrderItemStatus.cancelled;

/**
 * The check with the promotion, worked out as the order's own totals are: the dishes, rounded down when the order
 * rounds, plus delivery and paid packaging. Lines that already have a discount from the menu, and dishes marked
 * «Не участвует в скидках», do not take part. With «Округлять до целых сом» the check is paid in whole soms (up to 50
 * tyiyn down, above 50 up) and the difference goes into the discount, so it is spread over the lines like the rest.
 * Returns null when the rule does not fit the check or gives the guest nothing.
 */
export function quotePromotion(rule: Rule, order: QuotedOrder, categories: Map<string, string>,
  excluded: ReadonlySet<string> = new Set()) {
  const before = order.finalAmount.add(order.roundingAmount);
  if (before.lt(rule.minAmount)) return null;
  const active = order.items.filter(isActive);
  const whole = !rule.dishIds.length && !rule.categoryIds.length;
  const items = active.filter((item) => {
    if (item.discountAmount.gt(0) || !item.finalPrice.gt(0)) return false;
    const id = item.dishId ?? '';
    if (excluded.has(id)) return false;
    const category = categories.get(id) ?? '';
    return (whole || rule.dishIds.includes(id) || rule.categoryIds.includes(category))
      && !rule.excludedDishIds.includes(id) && !rule.excludedCategoryIds.includes(category);
  }).sort((a, b) => a.id.localeCompare(b.id));
  if (items.reduce((sum, item) => sum + item.quantity, 0) < rule.minQuantity) return null;
  const base = items.reduce((sum, item) => sum.add(item.finalPrice), new Prisma.Decimal(0));
  let discount = Prisma.Decimal.min(base, rule.type === 'percent'
    ? base.mul(rule.value).div(100).toDecimalPlaces(2) : rule.value);
  const total = active.reduce((sum, item) => sum.add(item.finalPrice), new Prisma.Decimal(0));
  const fees = order.packagingFee.add(active.length ? order.deliveryFee : 0);
  if (rule.roundTotal) {
    const exact = total.sub(discount).add(fees);
    const whole = exact.sub(exact.floor()).gt(0.5) ? exact.ceil() : exact.floor();
    const rounded = discount.add(exact.sub(whole));
    // The discount never goes beyond the dishes it is for; then the check is left as it is.
    if (rounded.gt(0) && rounded.lte(base)) discount = rounded;
  }
  const dishes = total.sub(discount);
  const payable = order.roundOrderTotal ? dishes.floor() : dishes;
  const final = payable.add(fees);
  if (discount.lte(0) || final.gte(order.finalAmount)) return null;
  return { items, discount, final, rounding: dishes.sub(payable) };
}

/** The categories of the check's dishes and the dishes that do not take part in discounts. */
async function checkDishes(db: Prisma.TransactionClient, order: Order, rules: Rule[]) {
  if (!rules.length) return { categories: new Map<string, string>(), excluded: new Set<string>() };
  const rows = await db.dish.findMany({
    where: { cafeId: order.cafeId ?? undefined, id: { in: order.items.flatMap((item) => item.dishId ?? []) } },
    select: { id: true, categoryId: true, excludeFromDiscounts: true },
  });
  return {
    categories: new Map(rows.map((row) => [row.id, row.categoryId])),
    excluded: new Set(rows.flatMap((row) => row.excludeFromDiscounts ? [row.id] : [])),
  };
}

/** A check with a dish discount from the menu: «Скидки в меню» says who may take its payment. */
async function menuRestriction(db: Prisma.TransactionClient, order: Order, actor: PaymentActor) {
  if (!order.discountAmount.gt(0)) return null;
  const settings = await db.settings.findFirst({ where: { cafeId: order.cafeId }, select: { menuDiscountAccess: true } });
  return discountAccessError(settings?.menuDiscountAccess ?? DiscountAccess.both, actor);
}

/** Promotions that fit the check now, the best for the guest first, each marked if this employee may not use it. */
export async function checkoutOffers(db: Prisma.TransactionClient, order: Order, actor: PaymentActor, now = new Date()) {
  const blocked = await menuRestriction(db, order, actor);
  const rules = !order.cafeId || blocked ? [] : (await db.promotion.findMany({
    where: { cafeId: order.cafeId, enabled: true }, orderBy: [{ name: 'asc' }, { id: 'asc' }],
  })).filter((rule) => promotionActive(rule, now));
  const dishes = await checkDishes(db, order, rules);
  const offers = rules.flatMap((rule) => {
    const quote = quotePromotion(rule, order, dishes.categories, dishes.excluded);
    return quote ? [{
      id: rule.id, name: rule.name, birthday: rule.birthday, automatic: rule.automatic, type: rule.type,
      value: Number(rule.value), amount: Number(quote.discount), finalAmount: Number(quote.final),
      restricted: discountAccessError(rule.access, actor),
    }] : [];
  }).sort((a, b) => a.finalAmount - b.finalAmount);
  return { baseAmount: Number(order.finalAmount), blocked, offers };
}

/**
 * The check with the chosen promotion; nothing is written. The discount is spread over the lines to the cent, so taxes,
 * refunds and the reports see it per dish.
 */
export async function promotedOrder(tx: Prisma.TransactionClient, order: Order, actor: PaymentActor,
  selection: PromotionSelection, now: Date): Promise<Order> {
  const blocked = await menuRestriction(tx, order, actor);
  if (blocked) throw new ForbiddenException(blocked);
  if (!selection.promotionId) return order;
  const rule = order.cafeId ? await tx.promotion.findFirst({ where: { id: selection.promotionId, cafeId: order.cafeId } }) : null;
  if (!rule || !promotionActive(rule, now)) throw new ConflictException('Акция недоступна. Обновите условия оплаты');
  const denied = discountAccessError(rule.access, actor);
  if (denied) throw new ForbiddenException(denied);
  if (rule.birthday && selection.birthdayConfirmed !== true) throw new BadRequestException('Подтвердите день рождения гостя');
  const dishes = await checkDishes(tx, order, [rule]);
  const quote = quotePromotion(rule, order, dishes.categories, dishes.excluded);
  if (!quote) throw new ConflictException(OFFER_CHANGED);
  const { discount, final, rounding } = quote;
  const portions = allocateCents(discount.mul(100).toNumber(), quote.items.map((item) => item.finalPrice.mul(100).toNumber()));
  const shares = new Map(quote.items.map((item, index) => [item.id, new Prisma.Decimal(portions[index]).div(100)]));
  const items = order.items.map((item) => {
    const share = shares.get(item.id);
    return share?.gt(0) ? { ...item, discountAmount: item.discountAmount.add(share), finalPrice: item.finalPrice.sub(share) } : item;
  });
  return {
    ...order, items, promotionId: rule.id, promotionName: rule.name, promotionAmount: discount,
    discountAmount: order.discountAmount.add(discount), finalAmount: final, roundingAmount: rounding,
  };
}

/** Writes the dishes whose price the promotion or the guest's programme has changed. */
export async function saveItemDiscounts(tx: Prisma.TransactionClient, before: Order, after: Order) {
  const prices = new Map(before.items.map((item) => [item.id, item.finalPrice]));
  for (const item of after.items) {
    if (prices.get(item.id)?.eq(item.finalPrice)) continue;
    await tx.orderItem.update({ where: { id: item.id }, data: { discountAmount: item.discountAmount, finalPrice: item.finalPrice } });
  }
}
