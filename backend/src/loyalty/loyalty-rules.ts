import { ConflictException } from '@nestjs/common';
import { LoyaltyGroup, OrderItemStatus, Prisma } from '@prisma/client';
import { allocateCents } from '../orders/order-net';

type Money = Prisma.Decimal;
type Item = { id: string; dishId: string | null; status: OrderItemStatus; discountAmount: Money; finalPrice: Money };
export type LoyaltyOrder = {
  items: Item[]; finalAmount: Money; roundingAmount: Money; roundOrderTotal: boolean; deliveryFee: Money; packagingFee: Money;
};
export type LoyaltyTerms = { program: LoyaltyGroup['program']; percent: Money; balance: Money; maxBonusPercent: number };

const cents = (value: Money) => value.mul(100).round().toNumber();
const som = (value: number) => new Prisma.Decimal(value).div(100);
const isActive = ({ status }: Item) => status !== OrderItemStatus.rejected && status !== OrderItemStatus.cancelled;

/**
 * What the guest's group does to the check, worked out after the promotion.
 *
 * Discount group: the dishes without another discount get cheaper; the sum of the discount is in whole soms, so the
 * till does not ask for tyiyn. Bonus group: up to `maxBonusPercent` of the dishes may be paid with bonuses, and the
 * rest earns the group's percent. Dishes from «Исключения» and dishes marked «Не участвует в скидках» stay out of it all.
 * Bonuses spent are a discount of the cafe: the money, the taxes and the refund are counted from what the guest paid.
 */
export function quoteLoyalty(order: LoyaltyOrder, terms: LoyaltyTerms, isExcluded: (dishId: string) => boolean, spend = 0) {
  const active = order.items.filter(isActive);
  const eligible = active.filter((item) => item.finalPrice.gt(0) && !(item.dishId && isExcluded(item.dishId)))
    .sort((a, b) => a.id.localeCompare(b.id));
  const base = eligible.reduce((sum, item) => sum + cents(item.finalPrice), 0);
  const percent = terms.percent.toNumber();
  let maxSpend = 0, spent = 0, discount = 0, taken = eligible.map(() => 0), earnedLines = eligible.map(() => 0);

  if (terms.program === 'discount') {
    const full = eligible.map((item) => item.discountAmount.gt(0) ? 0 : cents(item.finalPrice));
    const discounted = full.reduce((sum, value) => sum + value, 0);
    discount = Math.min(discounted, Math.round(discounted * percent / 10_000) * 100);
    taken = allocateCents(discount, full);
  } else {
    maxSpend = Math.max(0, Math.min(cents(terms.balance), Math.floor(base * terms.maxBonusPercent / 100)));
    spent = Math.round(spend * 100);
    if (spent < 0 || spent > maxSpend) {
      throw new ConflictException('Столько бонусов списать нельзя. Обновите условия оплаты');
    }
    const weights = eligible.map((item) => cents(item.finalPrice));
    taken = allocateCents(spent, weights);
    const paid = weights.map((value, index) => value - taken[index]);
    earnedLines = allocateCents(Math.floor((base - spent) * percent / 100), paid);
  }

  const reduction = discount + spent;
  let final = order.finalAmount, rounding = order.roundingAmount;
  if (reduction > 0) {
    // As the order's own total is worked out: the dishes, rounded down when the order rounds, plus delivery and packaging.
    const dishes = active.reduce((sum, item) => sum.add(item.finalPrice), new Prisma.Decimal(0)).sub(som(reduction));
    const payable = order.roundOrderTotal ? dishes.floor() : dishes;
    rounding = dishes.sub(payable);
    final = payable.add(order.packagingFee).add(active.length ? order.deliveryFee : 0);
  }
  return {
    discount: som(discount), spent: som(spent), maxSpend: som(maxSpend),
    earned: som(earnedLines.reduce((sum, value) => sum + value, 0)),
    final, rounding,
    /** How much each dish gave, in tyiyn: taken off its price, and bonuses earned and spent on it. */
    lines: eligible.map((item, index) => ({ item, taken: taken[index], earned: earnedLines[index],
      spent: terms.program === 'bonus' ? taken[index] : 0 })),
  };
}

export type LoyaltyQuote = ReturnType<typeof quoteLoyalty>;
/** Stored with the order: { orderItemId: [earned, spent] } in tyiyn. */
export type LoyaltyLines = Record<string, [number, number]>;

const share = (value: number, quantity: number, total: number) =>
  total > 0 ? new Prisma.Decimal(value).mul(quantity).div(total).round().toNumber() : 0;

/** Bonuses of the check that are still in force once some dishes have been returned, in tyiyn. */
export function keptBonuses(stored: Prisma.JsonValue | null | undefined,
  items: readonly { id: string; quantity: number; refundedQuantity: number }[]) {
  const lines = (stored ?? {}) as LoyaltyLines;
  return items.reduce((sum, item) => {
    const [earned, spent] = lines[item.id] ?? [0, 0];
    return {
      earned: sum.earned + earned - share(earned, item.refundedQuantity, item.quantity),
      spent: sum.spent + spent - share(spent, item.refundedQuantity, item.quantity),
    };
  }, { earned: 0, spent: 0 });
}
