import { BadRequestException, Controller, Get, Query } from '@nestjs/common';
import { KitchenEventType, OrderStatus, Prisma, Role } from '@prisma/client';
import { IsISO8601, IsOptional, IsUUID } from 'class-validator';
import { CurrentUser, type AuthUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { RequirePermission } from '../common/decorators/require-permission.decorator';
import { payrollMonth, payrollReport } from '../finance/payroll';
import { PrismaService } from '../prisma/prisma.service';
import { warehouseDay } from '../warehouse/report-range';
import {
  buildTerminalReport, TERMINAL_REPORT_OPEN_STATUSES, terminalReportCancelledItemSelect, terminalReportCancelSelect,
  terminalReportOpenSelect, terminalReportOrderSelect,
} from './terminal-report';

export class TerminalReportQueryDto {
  @IsISO8601()
  from!: string;

  @IsISO8601()
  to!: string;

  /** Only the checks this cashier took payment for; without it — all checks of the period. */
  @IsOptional()
  @IsUUID()
  cashierId?: string;
}

export class TerminalReportCashiersQueryDto {
  @IsISO8601()
  from!: string;

  @IsISO8601()
  to!: string;
}

/** The longest period one report may cover: a cashier looks at a shift or a few days, not at years. */
const MAX_PERIOD_MS = 93 * 86_400_000;

function period(query: { from: string; to: string }) {
  const from = new Date(query.from);
  const to = new Date(query.to);
  if (!(from < to)) throw new BadRequestException('Начало периода должно быть раньше конца');
  if (to.getTime() - from.getTime() > MAX_PERIOD_MS) throw new BadRequestException('Период отчёта не может быть длиннее трёх месяцев');
  return { from, to };
}

/**
 * The cashier's report at the terminal: the money of a period by payment method and by waiter. Only for those who
 * see every order and take payments: a waiter with only his own tables has no business with the till.
 */
@Controller('terminal/report')
@Roles(Role.WAITER)
@RequirePermission('actions.viewAllOrders', 'actions.acceptOrderPayments')
export class TerminalReportController {
  constructor(private readonly prisma: PrismaService) {}

  /** Who took payments in the period: the choice of «Кассир» on the report form. */
  @Get('cashiers')
  async cashiers(@Query() query: TerminalReportCashiersQueryDto) {
    const { from, to } = period(query);
    const rows = await this.prisma.payment.findMany({
      where: { status: 'paid', order: { status: OrderStatus.paid, closedAt: { gte: from, lt: to } } },
      distinct: ['cashierId'],
      select: { cashier: { select: { id: true, name: true } } },
    });
    return rows.map(({ cashier }) => cashier).sort((left, right) => left.name.localeCompare(right.name, 'ru'));
  }

  @Get()
  async report(@CurrentUser() actor: AuthUser, @Query() query: TerminalReportQueryDto) {
    const { from, to } = period(query);
    const cashier = query.cashierId ? { payments: { some: { cashierId: query.cashierId, status: 'paid' as const } } } : {};
    return this.prisma.$transaction(async (db) => {
      const orders = await db.order.findMany({
        where: { status: OrderStatus.paid, closedAt: { gte: from, lt: to }, ...cashier },
        select: terminalReportOrderSelect,
      });
      const open = await db.order.findMany({
        where: { status: { in: TERMINAL_REPORT_OPEN_STATUSES } },
        select: terminalReportOpenSelect,
      });
      const events = await db.kitchenEvent.findMany({
        where: { type: KitchenEventType.cancel, orderItemId: { not: null }, createdAt: { gte: from, lt: to } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: terminalReportCancelSelect,
      });
      const ids = [...new Set(events.map(({ orderItemId }) => orderItemId!))];
      const items = ids.length
        ? await db.orderItem.findMany({ where: { id: { in: ids } }, select: terminalReportCancelledItemSelect }) : [];
      const salaries = await this.salaries(db, actor, from, to);
      return {
        range: { from: from.toISOString(), to: to.toISOString() },
        ...buildTerminalReport(orders, open, salaries, { events, items }),
      };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }

  /**
   * The percent of their own orders each employee earned in the period, by the same rules and rates as the payroll
   * of the finance section, so the cashier's figure is the one that will be accrued.
   */
  private async salaries(db: Prisma.TransactionClient, actor: AuthUser, from: Date, to: Date) {
    if (!actor.cafeId) return [];
    const month = warehouseDay(new Date(to.getTime() - 1)).slice(0, 7);
    const window = { ...payrollMonth(month), start: from.getTime(), end: to.getTime() };
    const { staff } = await payrollReport(db, actor.cafeId, month, undefined, window);
    return staff.map(({ userId, name, personalCommission }) => ({ userId, name, amount: personalCommission }));
  }
}
