import { PaymentMethod, Prisma } from '@prisma/client';
import { netItemQuantity, netOrderAmount, netPaymentAmount } from '../../orders/order-net';
import { keptBonuses } from '../loyalty-rules';

export const purchaseSelect = {
  id: true, cafeId: true, closedAt: true, orderNumber: true, finalAmount: true, refundedAmount: true, roundingAmount: true,
  packagingFee: true, deliveryFee: true, loyaltyLines: true,
  fiscalReceiptNumber: true, fiscalSign: true, fiscalQrCode: true, fiscalizedAt: true,
  payments: { where: { status: 'paid' as const }, select: { method: true, amount: true, refundedAmount: true } },
  items: {
    where: { status: { notIn: ['rejected' as const, 'cancelled' as const] } },
    orderBy: [{ createdAt: 'asc' as const }, { id: 'asc' as const }],
    select: { id: true, dishNameSnapshot: true, dishVariantNameSnapshot: true, quantity: true, refundedQuantity: true, priceSnapshot: true },
  },
} satisfies Prisma.OrderSelect;

type Order = Prisma.OrderGetPayload<{ select: typeof purchaseSelect }>;
type Cafe = { id: string; name: string; address: string; logo: string | null; inn: string | null };

const cents = (value: Prisma.Decimal | number) => new Prisma.Decimal(value).mul(100).round().toNumber();

/**
 * A paid check as the guest sees it: what they have kept after returns. `total` is the whole check with the part paid
 * by bonuses, so a check paid half with bonuses does not look half as big.
 */
export function purchaseOf(order: Order, cafe: Cafe) {
  const kept = keptBonuses(order.loyaltyLines, order.items);
  return {
    id: order.id, restaurantId: cafe.id, restaurantName: cafe.name, restaurantLogo: cafe.logo, createdAt: order.closedAt!.toISOString(),
    total: (cents(netOrderAmount(order)) + kept.spent) / 100, earned: kept.earned / 100, spent: kept.spent / 100,
  };
}

function paidBy(order: Order) {
  const methods = new Set(order.payments.filter((payment) => netPaymentAmount(payment).gt(0)).map(({ method }) => method));
  if (!methods.size) return null;
  if (methods.size > 1) return 'mixed' as const;
  const [method] = methods;
  return method === PaymentMethod.cash || method === PaymentMethod.card || method === PaymentMethod.qr ? method : null;
}

export function purchaseDetailsOf(order: Order, cafe: Cafe) {
  const purchase = purchaseOf(order, cafe);
  const lines = order.items.map((item) => ({ item, quantity: netItemQuantity(item) })).filter(({ quantity }) => quantity > 0);
  const items = lines.map(({ item, quantity }) => ({
    name: item.dishVariantNameSnapshot ? `${item.dishNameSnapshot} · ${item.dishVariantNameSnapshot}` : item.dishNameSnapshot,
    quantity, price: Number(item.priceSnapshot),
  }));
  const goods = lines.reduce((sum, { item, quantity }) => sum + cents(item.priceSnapshot.mul(quantity)), 0);
  const returned = order.refundedAmount.gt(0);
  // After a return it is not known which part of the packaging and the rounding went back, so only the difference is shown.
  const packaging = returned ? 0 : cents(order.packagingFee.add(order.deliveryFee));
  const rounding = returned ? 0 : -cents(order.roundingAmount);
  const rest = cents(purchase.total) - goods - packaging - rounding;
  const extras = [
    { kind: 'discount' as const, amount: Math.min(0, rest) },
    { kind: 'packaging' as const, amount: packaging },
    { kind: 'rounding' as const, amount: rounding + Math.max(0, rest) },
  ].filter(({ amount }) => amount !== 0).map((extra) => ({ ...extra, amount: extra.amount / 100 }));
  return {
    ...purchase, restaurantAddress: cafe.address || null, orderNumber: order.orderNumber.replace(/^№\s*/, ''), items, extras, paidBy: paidBy(order),
    receipt: order.fiscalReceiptNumber && order.fiscalizedAt ? {
      number: order.fiscalReceiptNumber, sign: order.fiscalSign, qr: order.fiscalQrCode, inn: cafe.inn, issuedAt: order.fiscalizedAt.toISOString(),
    } : null,
  };
}
