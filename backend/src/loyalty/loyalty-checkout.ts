import { ConflictException } from '@nestjs/common';
import { LoyaltyClient, LoyaltyGroup, LoyaltySettings, Prisma } from '@prisma/client';
import type { orderInclude } from '../orders/order.helpers';
import type { RefundOrder, RefundPlan } from '../orders/order-refund-plan';
import { keptBonuses, quoteLoyalty, type LoyaltyLines, type LoyaltyQuote } from './loyalty-rules';
import { connectedLoyalty, excludedDishes, lockClient, moveBonuses, type LoyaltyActor } from './loyalty-store';

type Db = Prisma.TransactionClient;
type Order = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;
type Client = LoyaltyClient & { group: LoyaltyGroup };

/**
 * The guest of the check and how many of their bonuses to spend; without a number — as many as the cafe allows, in whole
 * soms, so the till does not ask for tyiyn. The amounts are worked out by the server.
 */
export type LoyaltySelection = { clientId?: string; bonuses?: number };
export type AppliedLoyalty = { client: Client; settings: LoyaltySettings; quote: LoyaltyQuote };

/**
 * The check with the guest's discount or bonuses, after the promotion; nothing is written.
 * `lock` — at payment: the balance stays as read until the payment is saved. Otherwise it is a preview for the payment
 * screen, and more bonuses than the check allows become as many as it allows.
 */
export async function loyalOrder(db: Db, order: Order, selection: LoyaltySelection, lock: boolean):
  Promise<{ order: Order; loyalty: AppliedLoyalty | null }> {
  if (!selection.clientId) {
    if (selection.bonuses) throw new ConflictException('Выберите клиента, чтобы списать бонусы');
    return { order, loyalty: null };
  }
  if (!order.cafeId) throw new ConflictException('Приложение ordo + не подключено');
  const settings = await connectedLoyalty(db, order.cafeId);
  const client = lock ? await lockClient(db, order.cafeId, selection.clientId)
    : await db.loyaltyClient.findFirst({ where: { id: selection.clientId, cafeId: order.cafeId }, include: { group: true } });
  if (!client || client.archivedAt) throw new ConflictException('Клиент не найден. Выберите его ещё раз');
  const excluded = await excludedDishes(db, order.cafeId, order.items.flatMap(({ dishId }) => dishId ?? []), settings);
  const terms = { program: client.group.program, percent: client.group.percent, balance: client.balance,
    maxBonusPercent: settings.maxBonusPercent };
  const isExcluded = (id: string) => excluded.has(id);
  let wanted = selection.bonuses ?? Infinity;
  if (wanted === Infinity || (!lock && wanted > 0)) {
    const allowed = quoteLoyalty(order, terms, isExcluded).maxSpend;
    wanted = Math.min(wanted, (selection.bonuses === undefined ? allowed.floor() : allowed).toNumber());
  }
  const quote = quoteLoyalty(order, terms, isExcluded, wanted);

  const taken = new Map(quote.lines.map((line) => [line.item.id, new Prisma.Decimal(line.taken).div(100)]));
  const items = order.items.map((item) => {
    const amount = taken.get(item.id);
    return amount?.gt(0) ? { ...item, discountAmount: item.discountAmount.add(amount), finalPrice: item.finalPrice.sub(amount) } : item;
  });
  const lines: LoyaltyLines = Object.fromEntries(quote.lines.filter(({ earned, spent }) => earned || spent)
    .map(({ item, earned, spent }) => [item.id, [earned, spent]]));
  return {
    loyalty: { client, settings, quote },
    order: {
      ...order, items, loyaltyClientId: client.id, loyaltyDiscount: quote.discount, loyaltySpent: quote.spent,
      loyaltyEarned: quote.earned, loyaltyLines: lines, finalAmount: quote.final, roundingAmount: quote.rounding,
      discountAmount: order.discountAmount.add(quote.discount).add(quote.spent),
    },
  };
}

/** After the check is paid: the balance, the sum of purchases and, if the cafe has them, the levels. Returns the percent of a new level. */
export async function settleLoyalty(tx: Db, order: Pick<Order, 'id' | 'finalAmount'>, { client, settings, quote }: AppliedLoyalty,
  actor: LoyaltyActor, paidAt: Date) {
  const balance = await moveBonuses(tx, client, [
    { kind: 'spend', amount: quote.spent.neg(), orderId: order.id, actorName: actor.name },
    { kind: 'earn', amount: quote.earned, orderId: order.id, actorName: actor.name },
  ]);
  const totalPaid = client.totalPaid.add(order.finalAmount);
  const group = await nextGroup(tx, client.group, settings, totalPaid);
  await tx.loyaltyClient.update({ where: { id: client.id }, data: {
    balance, totalPaid, checks: { increment: 1 }, lastVisitAt: paidAt, ...(group && { groupId: group.id }),
  } });
  return group?.percent.toNumber();
}

/**
 * «Переход между группами»: the best group of the same programme whose sum the guest has reached. It only ever gives
 * more: a group chosen by hand with a higher percent stays, and a refund does not take the level back.
 */
export async function nextGroup(db: Db, current: LoyaltyGroup, settings: Pick<LoyaltySettings, 'bonusLevels' | 'discountLevels'>,
  totalPaid: Prisma.Decimal) {
  if (!(current.program === 'bonus' ? settings.bonusLevels : settings.discountLevels)) return null;
  return db.loyaltyGroup.findFirst({
    where: { cafeId: current.cafeId, program: current.program, archivedAt: null, threshold: { lte: totalPaid },
      percent: { gt: current.percent } },
    orderBy: [{ percent: 'desc' }, { createdAt: 'asc' }],
  });
}

/** Dishes went back: the bonuses earned with them are taken off, the bonuses they were paid with are returned. */
export async function reverseLoyalty(tx: Db, order: RefundOrder, plan: Pick<RefundPlan, 'items' | 'amount' | 'fullyRefunded'>,
  actor: LoyaltyActor) {
  if (!order.loyaltyClientId || !order.cafeId) return;
  const client = await lockClient(tx, order.cafeId, order.loyaltyClientId);
  const returned = new Map(plan.items.map(({ itemId, quantity }) => [itemId, quantity]));
  const before = keptBonuses(order.loyaltyLines, order.items);
  const after = keptBonuses(order.loyaltyLines, order.items.map((item) => ({
    ...item, refundedQuantity: item.refundedQuantity + (returned.get(item.id) ?? 0),
  })));
  const tyiyn = (value: number) => new Prisma.Decimal(value).div(100);
  const balance = await moveBonuses(tx, client, [
    { kind: 'refund_spend', amount: tyiyn(before.spent - after.spent), orderId: order.id, actorName: actor.name },
    { kind: 'refund_earn', amount: tyiyn(after.earned - before.earned), orderId: order.id, actorName: actor.name },
  ]);
  await tx.loyaltyClient.update({ where: { id: client.id }, data: {
    balance, totalPaid: Prisma.Decimal.max(0, client.totalPaid.sub(plan.amount)),
    checks: plan.fullyRefunded ? Math.max(0, client.checks - 1) : client.checks,
  } });
}
