import { OrderItemStatus, PaymentMethod, PaymentStatus, Prisma } from '@prisma/client';
import {
  allocateOrderItemCents, amountWithoutDelivery, netItemAmount, netItemQuantity, netOrderAmount, netPaymentAmount,
} from '../orders/order-net';
import { warehouseDay } from '../warehouse/report-range';

/** Paid checks of the period with everything the detailed staff report is made of. */
export const staffSalesReportOrderSelect = {
  id: true, orderNumber: true, source: true, waiterId: true, createdAt: true, closedAt: true,
  finalAmount: true, refundedAmount: true, discountAmount: true, serviceChargeAmount: true, deliveryFee: true,
  paymentMethod: true,
  waiter: { select: { name: true } },
  table: { select: { number: true } },
  payments: { select: { method: true, amount: true, status: true, refundedAmount: true } },
  items: {
    where: { status: { notIn: [OrderItemStatus.rejected, OrderItemStatus.cancelled] } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: {
      id: true, dishNameSnapshot: true, dishVariantNameSnapshot: true, quantity: true, refundedQuantity: true,
      finalPrice: true, prepStation: true, updatedAt: true,
      dish: { select: { category: { select: { name: true } } } },
    },
  },
} satisfies Prisma.OrderSelect;

/** Orders still open at the moment of the report: money that is not in the till yet. */
export const staffSalesReportOpenSelect = {
  waiterId: true, finalAmount: true, waiter: { select: { name: true } },
} satisfies Prisma.OrderSelect;

type PaidOrder = Prisma.OrderGetPayload<{ select: typeof staffSalesReportOrderSelect }>;
type OpenOrder = Prisma.OrderGetPayload<{ select: typeof staffSalesReportOpenSelect }>;
type OrderKind = 'dine_in' | 'delivery' | 'pickup';
type Methods = Record<PaymentMethod, number>;

/** What an employee earned from the orders of the period by the percent rates of the payroll. */
export type StaffSalesReportSalary = { userId: string; name: string; amount: number };

const money = (value: number) => Number(new Prisma.Decimal(value).toDecimalPlaces(2));
const orderKind = (source: string): OrderKind => source === 'delivery' || source === 'pickup' ? source : 'dine_in';
/** Orders from the QR menu that no waiter took are one row. */
const waiterKey = (order: { waiterId: string | null; waiter: { name: string } | null }) =>
  ({ id: order.waiterId ?? 'qr', name: order.waiter?.name ?? 'QR-меню' });
const byAmount = (left: { amount: number }, right: { amount: number }) => right.amount - left.amount;
const noMethods = (): Methods => ({ cash: 0, card: 0, qr: 0, mixed: 0 });
const average = (total: number, count: number) => count ? total / count : 0;
/** The hour of the day in the cafe's own time (UTC+6), as the business day is counted. */
const cafeHour = (date: Date) => (date.getUTCHours() + 6) % 24;

type Tally = { checks: number; amount: number; dishes: number };
const tally = (): Tally => ({ checks: 0, amount: 0, dishes: 0 });
const tallied = ({ checks, amount, dishes }: Tally) =>
  ({ checks, amount: money(amount), dishes, averageCheck: money(average(amount, checks)) });

/**
 * The detailed report on the staff for a period: the money by payment method as in the cashier's report, every
 * employee with their checks, every check, every sold line, and the same money by day, hour, kind of order and
 * station. All sums are net of refunds, as in the statistics.
 */
export function buildStaffSalesReport(orders: PaidOrder[], open: OpenOrder[], salaries: StaffSalesReportSalary[] = []) {
  const methods = noMethods();
  const waiters = new Map<string, {
    id: string; name: string; checks: number; amount: number; dishes: number; discount: number; service: number;
    refunded: number; methods: Methods; seconds: number; salary: number; openOrders: number; openAmount: number;
  }>();
  const waiterRow = (id: string, name: string) => {
    let row = waiters.get(id);
    if (!row) {
      row = { id, name, checks: 0, amount: 0, dishes: 0, discount: 0, service: 0, refunded: 0, methods: noMethods(),
        seconds: 0, salary: 0, openOrders: 0, openAmount: 0 };
      waiters.set(id, row);
    }
    return row;
  };
  const kinds: Record<OrderKind, Tally> = { dine_in: tally(), delivery: tally(), pickup: tally() };
  const stations = new Map<string, number>();
  const days = new Map<string, Tally>();
  const hours = new Map<number, Tally>();
  let revenue = 0, checks = 0, dishes = 0, discount = 0, service = 0, refunded = 0, deliveryFee = 0;
  let paymentSeconds = 0, servingSeconds = 0, itemsAmount = 0;

  const checkRows = [];
  const itemRows = [];

  for (const order of orders) {
    const amount = Number(netOrderAmount(order));
    // A fully refunded check stays in the money but is no longer counted as a check.
    const counted = Number(order.refundedAmount ?? 0) > 0 && amount <= 0 ? 0 : 1;
    const paidAt = order.closedAt ?? order.createdAt;
    const seconds = Math.max(0, Math.round((paidAt.getTime() - order.createdAt.getTime()) / 1000));
    const servedAt = order.items.length ? new Date(Math.max(...order.items.map((item) => item.updatedAt.getTime()))) : order.createdAt;
    const { id: waiterId, name: waiterName } = waiterKey(order);
    const kind = orderKind(order.source);

    // Payment rows, so a mixed payment is split into cash and the rest.
    const payments = order.payments.length ? order.payments.filter(({ status }) => status === PaymentStatus.paid)
      : order.paymentMethod ? [{ method: order.paymentMethod, amount: order.finalAmount, refundedAmount: order.refundedAmount }] : [];
    const waiter = waiterRow(waiterId, waiterName);
    for (const payment of payments) {
      const paid = Number(netPaymentAmount(payment));
      methods[payment.method] += paid;
      waiter.methods[payment.method] += paid;
    }

    // The lines share the check without delivery, as the list of sold lines always showed them.
    const shares = allocateOrderItemCents(amountWithoutDelivery(order), order.items);
    // The stations share what was paid for the dishes alone, as in the cashier's report.
    const merchandise = Prisma.Decimal.max(0, amountWithoutDelivery(order).sub(order.serviceChargeAmount ?? 0));
    const stationShares = allocateOrderItemCents(merchandise, order.items);
    let orderDishes = 0;
    for (const [index, item] of order.items.entries()) {
      stations.set(item.prepStation, (stations.get(item.prepStation) ?? 0) + Number(netItemAmount(item, stationShares[index] / 100)));
      const quantity = netItemQuantity(item);
      if (quantity <= 0) continue;
      const lineAmount = Number(netItemAmount(item, shares[index] / 100));
      orderDishes += quantity;
      itemsAmount += lineAmount;
      itemRows.push({
        id: item.id,
        orderId: order.id,
        orderedAt: order.createdAt.toISOString(),
        servedAt: servedAt.toISOString(),
        paidAt: paidAt.toISOString(),
        waiterId,
        waiterName,
        orderNumber: order.orderNumber,
        tableNumber: order.table.number,
        dishName: item.dishVariantNameSnapshot ? `${item.dishNameSnapshot} · ${item.dishVariantNameSnapshot}` : item.dishNameSnapshot,
        categoryName: item.dish?.category.name ?? 'Прочее',
        station: item.prepStation,
        quantity,
        unitPrice: lineAmount / quantity,
        amount: lineAmount,
      });
    }

    revenue += amount;
    checks += counted;
    dishes += orderDishes;
    discount += Number(order.discountAmount);
    service += Number(order.serviceChargeAmount ?? 0);
    refunded += Number(order.refundedAmount ?? 0);
    deliveryFee += Number(order.deliveryFee ?? 0);
    if (counted) {
      paymentSeconds += seconds;
      servingSeconds += Math.max(0, Math.round((servedAt.getTime() - order.createdAt.getTime()) / 1000));
      waiter.seconds += seconds;
    }

    waiter.checks += counted;
    waiter.amount += amount;
    waiter.dishes += orderDishes;
    waiter.discount += Number(order.discountAmount);
    waiter.service += Number(order.serviceChargeAmount ?? 0);
    waiter.refunded += Number(order.refundedAmount ?? 0);

    const day = warehouseDay(paidAt);
    const hour = cafeHour(paidAt);
    for (const row of [kinds[kind], days.get(day) ?? days.set(day, tally()).get(day)!, hours.get(hour) ?? hours.set(hour, tally()).get(hour)!]) {
      row.checks += counted;
      row.amount += amount;
      row.dishes += orderDishes;
    }

    checkRows.push({
      id: order.id,
      orderNumber: order.orderNumber,
      waiterId,
      waiterName,
      tableNumber: order.table.number,
      kind,
      openedAt: order.createdAt.toISOString(),
      paidAt: paidAt.toISOString(),
      seconds,
      dishes: orderDishes,
      discount: money(Number(order.discountAmount)),
      service: money(Number(order.serviceChargeAmount ?? 0)),
      deliveryFee: money(Number(order.deliveryFee ?? 0)),
      refunded: money(Number(order.refundedAmount ?? 0)),
      amount: money(amount),
      method: order.paymentMethod,
    });
  }

  // The payroll credits an order to the one who opened it: that employee may have no check of their own here.
  for (const { userId, name, amount } of salaries) {
    if (amount) waiterRow(userId, name).salary += amount;
  }
  for (const order of open) {
    const { id, name } = waiterKey(order);
    const row = waiterRow(id, name);
    row.openOrders += 1;
    row.openAmount += Number(order.finalAmount);
  }

  const waiterRows = [...waiters.values()].map(({ methods: paid, seconds, ...row }) => ({
    ...row,
    amount: money(row.amount),
    share: revenue > 0 ? money(100 * row.amount / revenue) : 0,
    averageCheck: money(average(row.amount, row.checks)),
    discount: money(row.discount),
    service: money(row.service),
    refunded: money(row.refunded),
    cash: money(paid.cash), card: money(paid.card), qr: money(paid.qr), other: money(paid.mixed),
    averagePaymentSeconds: Math.round(average(seconds, row.checks)),
    openAmount: money(row.openAmount),
    salary: money(row.salary),
  })).sort((left, right) => byAmount(left, right) || left.name.localeCompare(right.name, 'ru'));
  const openRows = waiterRows.filter(({ openOrders }) => openOrders > 0)
    .map(({ id, name, openOrders, openAmount }) => ({ id, name, orders: openOrders, amount: openAmount })).sort(byAmount);

  return {
    items: itemRows,
    summary: {
      ordersCount: checks,
      dishesCount: dishes,
      amount: money(itemsAmount),
      averageServingSeconds: Math.round(average(servingSeconds, checks)),
      averagePaymentSeconds: Math.round(average(paymentSeconds, checks)),
    },
    totals: {
      revenue: money(revenue), checks, averageCheck: money(average(revenue, checks)), dishes,
      cash: money(methods.cash), card: money(methods.card), qr: money(methods.qr), other: money(methods.mixed),
      discount: money(discount), service: money(service), refunded: money(refunded), deliveryFee: money(deliveryFee),
      salary: money(waiterRows.reduce((sum, row) => sum + row.salary, 0)),
      averagePaymentSeconds: Math.round(average(paymentSeconds, checks)),
    },
    waiters: waiterRows,
    orders: checkRows,
    kinds: (Object.keys(kinds) as OrderKind[]).map((kind) => ({ kind, ...tallied(kinds[kind]) })),
    stations: [...stations].map(([station, amount]) => ({ station, amount: money(amount) })).sort(byAmount),
    days: [...days].sort(([left], [right]) => left.localeCompare(right)).map(([day, row]) => ({ day, ...tallied(row) })),
    hours: [...hours].sort(([left], [right]) => left - right).map(([hour, row]) => ({ hour, ...tallied(row) })),
    open: { orders: open.length, amount: money(open.reduce((sum, order) => sum + Number(order.finalAmount), 0)), waiters: openRows },
  };
}
