import { Body, Controller, ForbiddenException, Get, HttpCode, Module, Post } from '@nestjs/common';
import { Role } from '@prisma/client';
import { AuthModule } from '../auth/auth.module';
import { CashShiftsModule } from '../cash-shifts/cash-shifts.module';
import { CurrentUser, type AuthUser } from '../common/decorators/current-user.decorator';
import { RequirePermission } from '../common/decorators/require-permission.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { DishesModule } from '../dishes/dishes.module';
import { OrdersModule } from '../orders/orders.module';
import { PaymentsModule } from '../payments/payments.module';
import { SettingsModule } from '../settings/settings.module';
import { OfflineCashShiftDto, OfflineOrderDto } from './till-offline.dto';
import { TillOfflineService } from './till-offline.service';

/** Only for the till: the employee must have come into its workspace. */
@Controller('till-offline')
@Roles(Role.WAITER)
@RequirePermission('sections.orders')
export class TillOfflineController {
  constructor(private readonly offline: TillOfflineService) {}

  @Get('supplies')
  supplies(@CurrentUser() user: AuthUser) {
    return this.offline.supplies(this.atTill(user));
  }

  @Post('orders')
  @HttpCode(200)
  order(@CurrentUser() user: AuthUser, @Body() dto: OfflineOrderDto) {
    return this.offline.order(this.atTill(user), dto);
  }

  @Post('cash-shift')
  @HttpCode(200)
  openCashShift(@CurrentUser() user: AuthUser, @Body() dto: OfflineCashShiftDto) {
    return this.offline.openCashShift(this.atTill(user), dto);
  }

  private atTill(user: AuthUser) {
    if (user.workspace !== 'terminal' || !user.cafeId) throw new ForbiddenException('Откройте кассу');
    return user;
  }
}

@Module({
  imports: [AuthModule, OrdersModule, PaymentsModule, CashShiftsModule, DishesModule, SettingsModule],
  controllers: [TillOfflineController],
  providers: [TillOfflineService],
})
export class TillOfflineModule {}
