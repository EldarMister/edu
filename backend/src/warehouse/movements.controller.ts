import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { Role } from '@prisma/client';
import { MovementsService } from './movements.service';
import { OrderSaleReturnService } from './order-sale-return';
import { Roles } from '../common/decorators/roles.decorator';
import { RequirePermission } from '../common/decorators/require-permission.decorator';
import { AuthUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { EventsGateway } from '../realtime/events.gateway';
import { SERVER_EVENTS } from '../realtime/events';
import { MovementsQueryDto, ReturnSaleMovementDto } from './dto';

@Controller('admin/warehouse/movements')
@Roles(Role.ADMIN, Role.OWNER)
@RequirePermission('sections.warehouse')
export class MovementsController {
  constructor(
    private readonly movements: MovementsService,
    private readonly saleReturns: OrderSaleReturnService,
    private readonly events: EventsGateway,
  ) {}

  @Get('summary')
  summary(@Query() query: MovementsQueryDto) {
    return this.movements.summary(query);
  }

  @Get()
  findAll(@Query() query: MovementsQueryDto) {
    return this.movements.findAll(query);
  }

  /** Вернуть на склад автоматически списанное по заказу, если на деле его не потратили. */
  @Post(':id/return')
  @RequirePermission('actions.warehouseApprove')
  async returnSale(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: ReturnSaleMovementDto) {
    const result = await this.saleReturns.returnSale(user, id, dto.quantity, dto.reason);
    this.events.emitToCafeAdmins(user.cafeId, SERVER_EVENTS.WAREHOUSE_UPDATED, {});
    return result;
  }
}
