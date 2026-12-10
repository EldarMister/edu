import { BadRequestException, Controller, Get, Query } from '@nestjs/common';
import { OrderStatus, Prisma, Role } from '@prisma/client';
import { IsISO8601 } from 'class-validator';
import { Roles } from '../common/decorators/roles.decorator';
import { RequirePermission } from '../common/decorators/require-permission.decorator';
import { PrismaService } from '../prisma/prisma.service';
import {
  buildTerminalReport, TERMINAL_REPORT_OPEN_STATUSES, terminalReportOpenSelect, terminalReportOrderSelect,
} from './terminal-report';

export class TerminalReportQueryDto {
  @IsISO8601()
  from!: string;

  @IsISO8601()
  to!: string;
}

/** The longest period one report may cover: a cashier looks at a shift or a few days, not at years. */
const MAX_PERIOD_MS = 93 * 86_400_000;

/**
 * The cashier's report at the terminal: the money of a period by payment method and by waiter. Only for those who
 * see every order and take payments: a waiter with only his own tables has no business with the till.
 */
@Controller('terminal/report')
@Roles(Role.WAITER)
@RequirePermission('actions.viewAllOrders', 'actions.acceptOrderPayments')
export class TerminalReportController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async report(@Query() query: TerminalReportQueryDto) {
    const from = new Date(query.from);
    const to = new Date(query.to);
    if (!(from < to)) throw new BadRequestException('Начало периода должно быть раньше конца');
    if (to.getTime() - from.getTime() > MAX_PERIOD_MS) throw new BadRequestException('Период отчёта не может быть длиннее трёх месяцев');
    return this.prisma.$transaction(async (db) => {
      const orders = await db.order.findMany({
        where: { status: OrderStatus.paid, closedAt: { gte: from, lt: to } },
        select: terminalReportOrderSelect,
      });
      const open = await db.order.findMany({
        where: { status: { in: TERMINAL_REPORT_OPEN_STATUSES } },
        select: terminalReportOpenSelect,
      });
      return { range: { from: from.toISOString(), to: to.toISOString() }, ...buildTerminalReport(orders, open) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
}
