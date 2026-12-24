import { Body, Controller, ForbiddenException, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { Role } from '@prisma/client';
import { PaymentsService } from './payments.service';
import { PayDto, PaymentQuoteDto } from './dto/pay.dto';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import { assertAdminSectionAccess } from '../common/admin-section-access';

@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  /** Whoever may take payment for the order may also see its promotions. */
  private assertPaymentAccess(user: AuthUser) {
    if (user.role === Role.WAITER && !user.permissions.actions.acceptOrderPayments) {
      throw new ForbiddenException('Для вашей должности отключён приём оплаты');
    }
    assertAdminSectionAccess(user, 'orders', true);
    assertAdminSectionAccess(user, 'checks', true);
  }

  /** Promotions that fit the check now, for the payment screen. */
  @Get(':orderId/promotions')
  @Roles(Role.WAITER, Role.ADMIN, Role.OWNER)
  promotions(@CurrentUser() user: AuthUser, @Param('orderId') orderId: string) {
    this.assertPaymentAccess(user);
    return this.payments.promotions(user, orderId);
  }

  /** The amount with the chosen promotion and the guest's discount or bonuses. Nothing is saved. */
  @Post(':orderId/quote')
  @HttpCode(200)
  @Roles(Role.WAITER, Role.ADMIN, Role.OWNER)
  quote(@CurrentUser() user: AuthUser, @Param('orderId') orderId: string, @Body() dto: PaymentQuoteDto) {
    this.assertPaymentAccess(user);
    return this.payments.quote(user, orderId, dto);
  }

  @Post()
  @Roles(Role.WAITER, Role.ADMIN, Role.OWNER)
  pay(@CurrentUser() user: AuthUser, @Body() dto: PayDto) {
    this.assertPaymentAccess(user);
    return this.payments.pay(user, dto.orderId, dto.method, dto.cashAmount, dto.qrAmount, dto.splitPayments, dto.cardAmount, dto.expectedAmount,
      { promotionId: dto.promotionId, birthdayConfirmed: dto.birthdayConfirmed, clientId: dto.clientId, bonuses: dto.bonuses });
  }

  @Get(':orderId/receipt')
  @Roles(Role.WAITER, Role.ADMIN, Role.OWNER)
  receipt(@CurrentUser() user: AuthUser, @Param('orderId') orderId: string, @Query('print') print?: string, @Query('requestId') requestId?: string) {
    assertAdminSectionAccess(user, 'checks', print === 'true');
    return this.payments.receipt(user, orderId, print === 'true' ? { requestId } : undefined);
  }
}
