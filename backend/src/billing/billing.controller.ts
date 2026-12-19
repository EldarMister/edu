import { Body, Controller, ForbiddenException, Get, Patch } from '@nestjs/common';
import { Role } from '@prisma/client';
import { CurrentUser, type AuthUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { UpdateBillingPayerDto } from './billing.dto';
import { BillingService } from './billing.service';

/** «Настройки → Оплата подписки» у владельца кафе: только просмотр счетов и свои реквизиты плательщика. */
@Controller('billing')
@Roles(Role.OWNER)
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  private cafe(user: AuthUser) {
    if (!user.cafeId) throw new ForbiddenException('Заведение не назначено');
    return user.cafeId;
  }

  @Get('overview')
  overview(@CurrentUser() user: AuthUser) {
    return this.billing.overview(this.cafe(user));
  }

  @Get('invoices')
  invoices(@CurrentUser() user: AuthUser) {
    return this.billing.invoices(this.cafe(user));
  }

  @Patch('payer')
  updatePayer(@CurrentUser() user: AuthUser, @Body() dto: UpdateBillingPayerDto) {
    return this.billing.updatePayer(this.cafe(user), dto);
  }
}
