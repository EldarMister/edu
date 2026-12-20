import { OrderStatus, PaymentMethod, PaymentStatus, Prisma } from '@prisma/client';
import { allocateOrderItemCents, amountWithoutDelivery, netItemAmount, netOrderAmount, netPaymentAmount } from '../orders/order-net';

/** Paid checks of the period: what the cashier's report is made of. */
export const terminalReportOrderSelect = {
  source: true, waiterId: true, finalAmount: true, refundedAmount: true, discountAmount: true,
  promotionName: true, promotionAmount: true, serviceChargeAmount: true, deliveryFee: true, paymentMethod: true,
  waiter: { select: { name: true } },
  payments: { select: { method: true, amount: true, status: true, refundedAmount: true } },
  items: {
    where: { status: { notIn: ['cancelled', 'rejected'] } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: {
      prepStation: true, finalPrice: true, discountAmount: true, quantity: true, refundedQuantity: true,
      dishNameSnapshot: true, dishVariantNameSnapshot: true, priceSnapshot: true,
    },
  },
} satisfies Prisma.OrderSelect;

/** Orders still open at the moment of the report: money that is not in the till yet. */
export const terminalReportOpenSelect = {
  waiterId: true, finalAmount: true, status: true, waiter: { select: { name: true } },
} satisfies Prisma.OrderSelect;

/** Dishes cancelled in the period, as the kitchen's history keeps them: one event per cancelled line. */
export const terminalReportCancelSelect = {
  orderItemId: true, createdAt: true, reason: true,
  createdBy: { select: { name: true } },
  order: { select: { orderNumber: true, source: true, waiter: { select: { name: true } }, table: { select: { number: true, name: true } } } },
} satisfies Prisma.KitchenEventSelect;

/** The cancelled line itself: a partial cancellation is a line of its own with the quantity taken off. */
export const terminalReportCancelledItemSelect = {
  id: true, dishNameSnapshot: true, dishVariantNameSnapshot: true, quantity: true, finalPrice: true,
} satisfies Prisma.OrderItemSelect;

export const TERMINAL_REPORT_OPEN_STATUSES: OrderStatus[] = [
  OrderStatus.sent_to_kitchen, OrderStatus.accepted_by_kitchen, OrderStatus.cooking, OrderStatus.ready,
  OrderStatus.picked_up, OrderStatus.served, OrderStatus.waiting_payment, OrderStatus.partially_rejected,
];

type PaidOrder = Prisma.OrderGetPayload<{ select: typeof terminalReportOrderSelect }>;
type OpenOrder = Prisma.OrderGetPayload<{ select: typeof terminalReportOpenSelect }>;
type CancelEvent = Prisma.KitchenEventGetPayload<{ select: typeof terminalReportCancelSelect }>;
type CancelledItem = Prisma.OrderItemGetPayload<{ select: typeof terminalReportCancelledItemSelect }>;
type OrderKind = 'dine_in' | 'delivery' | 'pickup';
type OpenRow = { id: string; name: string; orders: number; amount: number };

const money = (value: number) => Number(new Prisma.Decimal(value).toDecimalPlaces(2));
const orderKind = (source: string): OrderKind => source === 'delivery' || source === 'pickup' ? source : 'dine_in';
/** Orders from the QR menu that no waiter took are one row. */
const waiterKey = (order: { waiterId: string | null; waiter: { name: string } | null }) =>
  ({ id: order.waiterId ?? 'qr', name: order.waiter?.name ?? 'QR-меню' });
const byAmount = (left: { amount: number }, right: { amount: number }) => right.amount - left.amount;

/** What an employee earned from the orders of the period by the percent rates of the payroll. */
export type TerminalReportSalary = { userId: string; name: string; amount: number };

/**
 * The cashier's report for a period: money by payment method, checks by waiter, by kind of order and by station,
 * and what is still open. All sums are net of refunds, as in the statistics.
 */
export function buildTerminalReport(
  orders: PaidOrder[], open: OpenOrder[], salaries: TerminalReportSalary[] = [],
  cancellations: { events: CancelEvent[]; items: CancelledItem[] } = { events: [], items: [] },
) {
  const methods: Record<PaymentMethod, number> = { cash: 0, card: 0, qr: 0, mixed: 0 };
  const waiters = new Map<string, { id: string; name: string; checks: number; amount: number; service: number; salary: number }>();
  const kinds: Record<OrderKind, { checks: number; amount: number }> = {
    dine_in: { checks: 0, amount: 0 }, delivery: { checks: 0, amount: 0 }, pickup: { checks: 0, amount: 0 },
  };
  /** `amount` is what the dishes of a station brought in; `discount` is what their discounts took off it. */
  const stations = new Map<string, { amount: number; discount: number }>();
  /** The promotions of «Скидки и акции» by name: part of the discounts, counted as the discounts are, before refunds. */
  const promotions = new Map<string, { name: string; checks: number; amount: number }>();
  /** «Продажи по товарам»: every dish at its menu price, with what was returned taken off. */
  const products = new Map<string, { name: string; quantity: number; price: number; amount: number }>();
  let revenue = 0, checks = 0, discount = 0, service = 0, refunded = 0, deliveryFee = 0;

  for (const order of orders) {
    const amount = Number(netOrderAmount(order));
    // A fully refunded check stays in the money but is no longer counted as a check.
    const counted = Number(order.refundedAmount ?? 0) > 0 && amount <= 0 ? 0 : 1;
    revenue += amount;
    checks += counted;
    discount += Number(order.discountAmount);
    if (Number(order.promotionAmount ?? 0) > 0) {
      const name = order.promotionName || 'Акция';
      const row = promotions.get(name) ?? { name, checks: 0, amount: 0 };
      row.checks += 1;
      row.amount += Number(order.promotionAmount);
      promotions.set(name, row);
    }
    service += Number(order.serviceChargeAmount ?? 0);
    refunded += Number(order.refundedAmount ?? 0);
    deliveryFee += Number(order.deliveryFee ?? 0);

    // Payment rows, so a mixed payment is split into cash and the rest.
    const payments = order.payments.length ? order.payments.filter(({ status }) => status === PaymentStatus.paid)
      : order.paymentMethod ? [{ method: order.paymentMethod, amount: order.finalAmount, refundedAmount: order.refundedAmount }] : [];
    for (const payment of payments) methods[payment.method] += Number(netPaymentAmount(payment));

    const { id, name } = waiterKey(order);
    const waiter = waiters.get(id) ?? { id, name, checks: 0, amount: 0, service: 0, salary: 0 };
    waiter.checks += counted;
    waiter.amount += amount;
    waiter.service += Number(order.serviceChargeAmount ?? 0);
    waiters.set(id, waiter);

    const kind = kinds[orderKind(order.source)];
    kind.checks += counted;
    kind.amount += amount;

    // The dishes share what was paid for them: the check without delivery and service.
    const payable = Prisma.Decimal.max(0, amountWithoutDelivery(order).sub(order.serviceChargeAmount ?? 0));
    const shares = allocateOrderItemCents(payable, order.items);
    for (const [index, item] of order.items.entries()) {
      const row = stations.get(item.prepStation) ?? { amount: 0, discount: 0 };
      row.amount += Number(netItemAmount(item, shares[index] / 100));
      // A returned portion takes its discount back with it.
      row.discount += Number(netItemAmount(item, item.discountAmount));
      stations.set(item.prepStation, row);

      const sold = item.quantity - (item.refundedQuantity ?? 0);
      if (sold > 0) {
        const name = item.dishVariantNameSnapshot ? `${item.dishNameSnapshot} · ${item.dishVariantNameSnapshot}` : item.dishNameSnapshot;
        const price = Number(item.priceSnapshot);
        const key = `${name}\u0000${price}`;
        const product = products.get(key) ?? { name, quantity: 0, price, amount: 0 };
        product.quantity += sold;
        product.amount += price * sold;
        products.set(key, product);
      }
    }
  }

  // The payroll credits an order to the one who opened it: that employee may have no check of their own here.
  for (const { userId, name, amount } of salaries) {
    if (!amount) continue;
    const waiter = waiters.get(userId) ?? { id: userId, name, checks: 0, amount: 0, service: 0, salary: 0 };
    waiter.salary += amount;
    waiters.set(userId, waiter);
  }

  const openAll = openGroup(open);
  // Before discounts and after them: the second is what the station brought in, so the two differ by the discount.
  const stationRows = [...stations].map(([station, row]) => {
    const amount = money(row.amount), discount = money(row.discount);
    return { station, gross: money(amount + discount), discount, amount };
  }).sort(byAmount);

  return {
    totals: {
      revenue: money(revenue), checks, cash: money(methods.cash), card: money(methods.card), qr: money(methods.qr),
      other: money(methods.mixed), discount: money(discount), service: money(service), refunded: money(refunded),
      deliveryFee: money(deliveryFee), salary: money([...waiters.values()].reduce((sum, row) => sum + row.salary, 0)),
    },
    waiters: [...waiters.values()]
      .map((row) => ({ ...row, amount: money(row.amount), service: money(row.service), salary: money(row.salary) })).sort(byAmount),
    kinds: (Object.keys(kinds) as OrderKind[]).map((kind) => ({ kind, checks: kinds[kind].checks, amount: money(kinds[kind].amount) })),
    stations: stationRows,
    promotions: [...promotions.values()].map((row) => ({ ...row, amount: money(row.amount) })).sort(byAmount),
    products: [...products.values()]
      .map((row) => ({ ...row, price: money(row.price), amount: money(row.amount) }))
      .sort((left, right) => right.quantity - left.quantity || right.amount - left.amount || left.name.localeCompare(right.name, 'ru')),
    open: {
      ...openAll,
      // In work at the kitchen or on the table, and already sent to payment: the check is with the guest.
      working: openGroup(open.filter(({ status }) => status !== OrderStatus.waiting_payment)),
      awaiting: openGroup(open.filter(({ status }) => status === OrderStatus.waiting_payment)),
    },
    cancellations: cancelledRows(cancellations.events, cancellations.items),
  };
}

/** Open orders by waiter, the largest sum first. */
function openGroup(orders: OpenOrder[]) {
  const rows = new Map<string, OpenRow>();
  for (const order of orders) {
    const { id, name } = waiterKey(order);
    const row = rows.get(id) ?? { id, name, orders: 0, amount: 0 };
    row.orders += 1;
    row.amount += Number(order.finalAmount);
    rows.set(id, row);
  }
  const waiters = [...rows.values()].map((row) => ({ ...row, amount: money(row.amount) })).sort(byAmount);
  return { orders: orders.length, amount: money(waiters.reduce((sum, row) => sum + row.amount, 0)), waiters };
}

/** Every cancelled dish of the period in the order it was cancelled, with the check it was on and who took it off. */
function cancelledRows(events: CancelEvent[], items: CancelledItem[]) {
  const lines = new Map(items.map((item) => [item.id, item]));
  const rows = events.flatMap((event) => {
    const item = event.orderItemId ? lines.get(event.orderItemId) : undefined;
    if (!item) return [];
    const { order } = event;
    const kind = orderKind(order.source);
    return [{
      at: event.createdAt.toISOString(),
      orderNumber: order.orderNumber,
      kind,
      table: kind === 'dine_in' ? { number: order.table.number, name: order.table.name } : null,
      waiter: order.waiter?.name ?? 'QR-меню',
      by: event.createdBy.name,
      name: item.dishVariantNameSnapshot ? `${item.dishNameSnapshot} · ${item.dishVariantNameSnapshot}` : item.dishNameSnapshot,
      quantity: item.quantity,
      amount: money(Number(item.finalPrice)),
      reason: event.reason?.trim() ?? '',
    }];
  });
  return {
    quantity: rows.reduce((sum, row) => sum + row.quantity, 0),
    amount: money(rows.reduce((sum, row) => sum + row.amount, 0)),
    rows,
  };
}
