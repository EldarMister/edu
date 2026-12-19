import { Controller, ForbiddenException, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { Role } from '@prisma/client';
import { CurrentUser, type AuthUser } from '../common/decorators/current-user.decorator';
import { RequirePermission } from '../common/decorators/require-permission.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { assertAdminSectionAccess } from '../common/admin-section-access';
import { OrdersService } from '../orders/orders.service';
import { AtlasService } from './atlas.service';

/**
 * Касса и заказ Atlas: доставку курьером Atlas ведёт Atlas. С кассы можно отметить, что заказ самовывоза выдан
 * клиенту или свой курьер кафе его доставил, — отметка уходит в Atlas, — и принять у курьера наличные за заказ
 * с оплатой курьеру (выкуп).
 */
@Controller('orders')
@RequirePermission('sections.orders')
export class AtlasTillController {
  constructor(private readonly atlas: AtlasService, private readonly orders: OrdersService) {}

  @Post(':id/atlas-complete')
  @Roles(Role.WAITER)
  async complete(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    if (!user.cafeId) throw new ForbiddenException('Заведение не выбрано');
    await this.orders.findByIdForActor(id, user);
    await this.atlas.completeFromTill(user.cafeId, id);
    return this.orders.findByIdForActor(id, user);
  }

  /** Курьер забирает заказ с оплатой курьеру и отдаёт кассиру наличные: деньги — в ящик этой кассы. */
  @Post(':id/atlas-courier-paid')
  @Roles(Role.WAITER, Role.ADMIN, Role.OWNER)
  courierPaid(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    if (user.role === Role.WAITER && !user.permissions.actions.acceptOrderPayments) {
      throw new ForbiddenException('Для вашей должности отключён приём оплаты');
    }
    assertAdminSectionAccess(user, 'orders', true);
    return this.orders.courierPaid(id, user);
  }
}
