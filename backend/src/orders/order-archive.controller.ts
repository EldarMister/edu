import { Controller, Get, Query } from '@nestjs/common';
import { Role } from '@prisma/client';
import { CurrentUser, type AuthUser } from '../common/decorators/current-user.decorator';
import { RequirePermission } from '../common/decorators/require-permission.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { OrderArchivePeriodDto, OrderArchiveQueryDto, OrderArchiveService } from './order-archive.service';

/** «Архив чеков» of the till. */
@Controller('order-archive')
@Roles(Role.WAITER)
@RequirePermission('sections.orders')
export class OrderArchiveController {
  constructor(private readonly archive: OrderArchiveService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query() query: OrderArchiveQueryDto) {
    return this.archive.list(user, query);
  }

  @Get('employees')
  employees(@CurrentUser() user: AuthUser, @Query() query: OrderArchivePeriodDto) {
    return this.archive.employees(user, query);
  }
}
