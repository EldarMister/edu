import { OrderStatus, PaymentMethod, PaymentStatus, Prisma } from '@prisma/client';
import { allocateOrderItemCents, amountWithoutDelivery, netItemAmount, netOrderAmount, netPaymentAmount } from '../orders/order-net';

/** Paid checks of the period: what the cashier's report is made of. */
export const terminalReportOrderSelect = {
  source: true, waiterId: true, finalAmount: true, refundedAmount: true, discountAmount: true,
  serviceChargeAmount: true, deliveryFee: true, paymentMethod: true,
  waiter: { select: { name: true } },
  payments: { select: { method: true, amount: true, status: true, refundedAmount: true } },
  items: {
    where: { status: { notIn: ['cancelled', 'rejected'] } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { prepStation: true, finalPrice: true, quantity: true, refundedQuantity: true },
  },
} satisfies Prisma.OrderSelect;

/** Orders still open at the moment of the report: money that is not in the till yet. */
export const terminalReportOpenSelect = {
  waiterId: true, finalAmount: true, waiter: { select: { name: true } },
} satisfies Prisma.OrderSelect;

export const TERMINAL_REPORT_OPEN_STATUSES: OrderStatus[] = [
  OrderStatus.sent_to_kitchen, OrderStatus.accepted_by_kitchen, OrderStatus.cooking, OrderStatus.ready,
  OrderStatus.picked_up, OrderStatus.served, OrderStatus.waiting_payment, OrderStatus.partially_rejected,
];

type PaidOrder = Prisma.OrderGetPayload<{ select: typeof terminalReportOrderSelect }>;
type OpenOrder = Prisma.OrderGetPayload<{ select: typeof terminalReportOpenSelect }>;
type OrderKind = 'dine_in' | 'delivery' | 'pickup';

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
export function buildTerminalReport(orders: PaidOrder[], open: OpenOrder[], salaries: TerminalReportSalary[] = []) {
  const methods: Record<PaymentMethod, number> = { cash: 0, card: 0, qr: 0, mixed: 0 };
  const waiters = new Map<string, { id: string; name: string; checks: number; amount: number; salary: number }>();
  const kinds: Record<OrderKind, { checks: number; amount: number }> = {
    dine_in: { checks: 0, amount: 0 }, delivery: { checks: 0, amount: 0 }, pickup: { checks: 0, amount: 0 },
  };
  const stations = new Map<string, number>();
  let revenue = 0, checks = 0, discount = 0, service = 0, refunded = 0, deliveryFee = 0;

  for (const order of orders) {
    const amount = Number(netOrderAmount(order));
    // A fully refunded check stays in the money but is no longer counted as a check.
    const counted = Number(order.refundedAmount ?? 0) > 0 && amount <= 0 ? 0 : 1;
    revenue += amount;
    checks += counted;
    discount += Number(order.discountAmount);
    service += Number(order.serviceChargeAmount ?? 0);
    refunded += Number(order.refundedAmount ?? 0);
    deliveryFee += Number(order.deliveryFee ?? 0);

    // Payment rows, so a mixed payment is split into cash and the rest.
    const payments = order.payments.length ? order.payments.filter(({ status }) => status === PaymentStatus.paid)
      : order.paymentMethod ? [{ method: order.paymentMethod, amount: order.finalAmount, refundedAmount: order.refundedAmount }] : [];
    for (const payment of payments) methods[payment.method] += Number(netPaymentAmount(payment));

    const { id, name } = waiterKey(order);
    const waiter = waiters.get(id) ?? { id, name, checks: 0, amount: 0, salary: 0 };
    waiter.checks += counted;
    waiter.amount += amount;
    waiters.set(id, waiter);

    const kind = kinds[orderKind(order.source)];
    kind.checks += counted;
    kind.amount += amount;

    // The dishes share what was paid for them: the check without delivery and service.
    const payable = Prisma.Decimal.max(0, amountWithoutDelivery(order).sub(order.serviceChargeAmount ?? 0));
    const shares = allocateOrderItemCents(payable, order.items);
    for (const [index, item] of order.items.entries()) {
      stations.set(item.prepStation, (stations.get(item.prepStation) ?? 0) + Number(netItemAmount(item, shares[index] / 100)));
    }
  }

  // The payroll credits an order to the one who opened it: that employee may have no check of their own here.
  for (const { userId, name, amount } of salaries) {
    if (!amount) continue;
    const waiter = waiters.get(userId) ?? { id: userId, name, checks: 0, amount: 0, salary: 0 };
    waiter.salary += amount;
    waiters.set(userId, waiter);
  }

  const openWaiters = new Map<string, { id: string; name: string; orders: number; amount: number }>();
  for (const order of open) {
    const { id, name } = waiterKey(order);
    const row = openWaiters.get(id) ?? { id, name, orders: 0, amount: 0 };
    row.orders += 1;
    row.amount += Number(order.finalAmount);
    openWaiters.set(id, row);
  }
  const openRows = [...openWaiters.values()].map((row) => ({ ...row, amount: money(row.amount) })).sort(byAmount);

  return {
    totals: {
      revenue: money(revenue), checks, cash: money(methods.cash), card: money(methods.card), qr: money(methods.qr),
      other: money(methods.mixed), discount: money(discount), service: money(service), refunded: money(refunded),
      deliveryFee: money(deliveryFee), salary: money([...waiters.values()].reduce((sum, row) => sum + row.salary, 0)),
    },
    waiters: [...waiters.values()].map((row) => ({ ...row, amount: money(row.amount), salary: money(row.salary) })).sort(byAmount),
    kinds: (Object.keys(kinds) as OrderKind[]).map((kind) => ({ kind, checks: kinds[kind].checks, amount: money(kinds[kind].amount) })),
    stations: [...stations].map(([station, amount]) => ({ station, amount: money(amount) })).sort(byAmount),
    open: { orders: open.length, amount: money(openRows.reduce((sum, row) => sum + row.amount, 0)), waiters: openRows },
  };
}
