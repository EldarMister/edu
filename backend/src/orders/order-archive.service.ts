import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { OrderItemStatus, OrderStatus, PaymentStatus, type Prisma } from '@prisma/client';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Max, Min, ValidateIf } from 'class-validator';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { seesAllOrders } from '../common/workspace-access';
import { PrismaService } from '../prisma/prisma.service';
import { warehouseDateRange } from '../warehouse/report-range';

export const ORDER_HISTORY_FILTERS = ['all', 'cash', 'card', 'qr', 'refunds'] as const;
export type OrderHistoryFilter = (typeof ORDER_HISTORY_FILTERS)[number];

const PAGE_SIZE = 40;
/** An order in work is on the orders board; the archive has the ones that are over. */
const CLOSED = [OrderStatus.paid, OrderStatus.cancelled, OrderStatus.rejected];

export class OrderArchivePeriodDto {
  /** Calendar days of the venue; without them — the whole time. */
  @ValidateIf((dto: OrderArchivePeriodDto) => dto.dateFrom !== undefined || dto.dateTo !== undefined)
  @IsString()
  dateFrom?: string;

  @ValidateIf((dto: OrderArchivePeriodDto) => dto.dateFrom !== undefined || dto.dateTo !== undefined)
  @IsString()
  dateTo?: string;
}

export class OrderArchiveQueryDto extends OrderArchivePeriodDto {
  @IsOptional()
  @IsIn(ORDER_HISTORY_FILTERS)
  filter?: OrderHistoryFilter;

  /** Only the orders this employee served. */
  @IsOptional()
  @IsUUID()
  waiterId?: string;

  /** Only the checks this employee took payment for. */
  @IsOptional()
  @IsUUID()
  cashierId?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  skip?: number;
}

/** The orders of one way of payment, also when the check was paid in several ways, or the ones with a return. */
export function orderHistoryFilter(filter: string): Prisma.OrderWhereInput | null {
  if (filter === 'all') return null;
  if (filter === 'refunds') return { OR: [{ refundedAmount: { gt: 0 } }, { paymentStatus: PaymentStatus.refunded }] };
  if (filter === 'cash' || filter === 'card' || filter === 'qr') {
    return { OR: [
      { paymentMethod: filter },
      { payments: { some: { method: filter, status: { in: [PaymentStatus.paid, PaymentStatus.refunded] } } } },
    ] };
  }
  throw new BadRequestException('Неверный фильтр истории заказов');
}

/** By when the order was over; a rejected one has no such time and goes by when it was opened. */
function archivePeriod({ dateFrom, dateTo }: OrderArchivePeriodDto): Prisma.OrderWhereInput {
  const range = warehouseDateRange(dateFrom, dateTo);
  return {
    status: { in: CLOSED },
    ...(range ? { AND: [{ OR: [{ closedAt: range }, { closedAt: null, createdAt: range }] }] } : {}),
  };
}

const archiveSelect = {
  id: true, orderNumber: true, source: true, orderSourceNameSnapshot: true, finalAmount: true, refundedAmount: true,
  paymentStatus: true, status: true, createdAt: true, closedAt: true,
  table: { select: { number: true, name: true } },
  waiter: { select: { id: true, name: true } },
  items: {
    where: { status: { notIn: [OrderItemStatus.cancelled, OrderItemStatus.rejected] } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: 3,
    select: { dishNameSnapshot: true, dishVariantNameSnapshot: true },
  },
} satisfies Prisma.OrderSelect;

/**
 * «Архив чеков» of the till: closed orders, the latest first. Whoever sees every order has the checks of the whole
 * venue and may pick a waiter or a cashier; a plain waiter has only his own.
 */
@Injectable()
export class OrderArchiveService {
  constructor(private readonly prisma: PrismaService) {}

  async list(actor: AuthUser, query: OrderArchiveQueryDto) {
    const all = seesAllOrders(actor);
    if (!all && ((query.waiterId && query.waiterId !== actor.id) || query.cashierId)) {
      throw new ForbiddenException('Чеки других сотрудников доступны только с правом «Просматривать все заказы»');
    }
    const waiterId = all ? query.waiterId : actor.id;
    const payment = orderHistoryFilter(query.filter ?? 'all');
    const where: Prisma.OrderWhereInput = { AND: [
      archivePeriod(query),
      ...(payment ? [payment] : []),
      ...(waiterId ? [{ waiterId }] : []),
      ...(query.cashierId ? [{ payments: { some: { cashierId: query.cashierId } } }] : []),
    ] };
    const skip = query.skip ?? 0;
    const orders = await this.prisma.order.findMany({
      where,
      orderBy: [{ closedAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }, { id: 'desc' }],
      skip,
      take: PAGE_SIZE + 1,
      select: archiveSelect,
    });
    return {
      items: orders.slice(0, PAGE_SIZE).map((order) => ({
        ...order, finalAmount: String(order.finalAmount), refundedAmount: String(order.refundedAmount),
      })),
      nextSkip: orders.length > PAGE_SIZE ? skip + PAGE_SIZE : null,
    };
  }

  /** Who served the orders of the period and who took the payments: the choice of the archive. */
  async employees(actor: AuthUser, query: OrderArchivePeriodDto) {
    if (!seesAllOrders(actor)) return { waiters: [], cashiers: [] };
    const where = archivePeriod(query);
    const [served, paid] = await Promise.all([
      this.prisma.order.findMany({
        where: { ...where, waiterId: { not: null } },
        distinct: ['waiterId'],
        select: { waiter: { select: { id: true, name: true } } },
      }),
      this.prisma.payment.findMany({
        where: { order: where },
        distinct: ['cashierId'],
        select: { cashier: { select: { id: true, name: true } } },
      }),
    ]);
    const byName = (left: { name: string }, right: { name: string }) => left.name.localeCompare(right.name, 'ru');
    return {
      waiters: served.flatMap(({ waiter }) => waiter ? [waiter] : []).sort(byName),
      cashiers: paid.map(({ cashier }) => cashier).sort(byName),
    };
  }
}
