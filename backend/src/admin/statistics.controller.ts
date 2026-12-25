import { Controller, Get, Query } from '@nestjs/common';
import { Role } from '@prisma/client';
import { StatisticsService } from './statistics.service';
import { Roles } from '../common/decorators/roles.decorator';
import { RequirePermission } from '../common/decorators/require-permission.decorator';
import { AbcQueryDto, StatsQueryDto } from './dto';
import { AuthUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { hasPermission } from '../common/permissions';
import { canViewFinance, financeTenant } from '../finance/finance-access';

/** Cost columns of the sales reports: the owner, or warehouse costs and reports together. */
export function canSeeCosts(user: AuthUser) {
  return user.role === Role.OWNER || [
    'sections.warehouse', 'actions.warehouseCosts', 'actions.warehouseReports',
  ].every((permission) => hasPermission(user.permissions, permission));
}

/** The same access as the P&L report: finance and warehouse costs. */
function canSeeProfitLoss(user: AuthUser) {
  return canViewFinance(user) && (user.role === Role.OWNER
    || hasPermission(user.permissions, 'sections.warehouse') && hasPermission(user.permissions, 'actions.warehouseCosts'));
}

// Статистика — владелец всегда; админ — только если выдано право sections.statistics.
@Controller('admin/statistics')
@Roles(Role.ADMIN, Role.OWNER)
@RequirePermission('sections.statistics')
export class StatisticsController {
  constructor(private readonly statistics: StatisticsService) {}

  @Get()
  dashboard(@Query() query: StatsQueryDto) {
    return this.statistics.dashboard(query);
  }

  @Get('overview')
  overview(@Query() query: StatsQueryDto, @CurrentUser() user: AuthUser) {
    return this.statistics.overview(query, { costs: canSeeCosts(user), profitLoss: canSeeProfitLoss(user) }, user.cafeId ?? null);
  }

  @Get('expenses')
  expenses(@Query() query: StatsQueryDto, @CurrentUser() user: AuthUser) {
    return this.statistics.expenses(query, financeTenant(user, false), canSeeProfitLoss(user));
  }

  @Get('reports')
  reports(@Query() query: StatsQueryDto, @CurrentUser() user: AuthUser) {
    return this.statistics.reports(query, canSeeCosts(user));
  }

  @Get('abc')
  abc(@Query() query: AbcQueryDto, @CurrentUser() user: AuthUser) {
    return this.statistics.abc(query, canSeeCosts(user), user.cafeId ?? null);
  }
}
