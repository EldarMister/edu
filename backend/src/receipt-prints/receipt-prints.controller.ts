import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ReceiptPrintType, Role } from '@prisma/client';
import { ReceiptPrintsService } from './receipt-prints.service';
import { Roles } from '../common/decorators/roles.decorator';
import { RequirePermission } from '../common/decorators/require-permission.decorator';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import { assertReceiptPrintOperator } from './receipt-print-access';
import { assertOwnerOperation } from '../common/permissions';

@Controller('receipt-prints')
export class ReceiptPrintsController {
  constructor(private readonly service: ReceiptPrintsService) {}

  /** Официант создаёт запрос на печать чека (обычного или предварительного). */
  @Post()
  @Roles(Role.WAITER)
  @RequirePermission('actions.requestReceiptPrints')
  create(
    @CurrentUser() user: AuthUser,
    @Body() body: { orderId: string; type?: ReceiptPrintType },
  ) {
    return this.service.create(user, body.orderId, body.type);
  }

  /**
   * Администратор видит список ожидающих заявок.
   * `only=requests` — только заявки официантов, без остальных счетов и чеков.
   */
  @Get()
  @Roles(Role.ADMIN, Role.OWNER, Role.WAITER)
  list(@CurrentUser() user: AuthUser, @Query('only') only?: string) {
    assertOwnerOperation(user, 'printRequests');
    assertReceiptPrintOperator(user);
    return this.service.listPending(user.role === Role.WAITER ? user.id : undefined, only === 'requests');
  }

  /** Опрос программы печати для Windows: заведение, касса автопечати и свежие заявки официантов. */
  @Get('station')
  @Roles(Role.ADMIN, Role.OWNER, Role.WAITER)
  station(@CurrentUser() user: AuthUser) {
    assertOwnerOperation(user, 'printRequests');
    assertReceiptPrintOperator(user, true);
    return this.service.station(user);
  }

  /** Документ принятой заявки для программы печати; чек при этом пробивается на ККМ (повтор безопасен). */
  @Post(':id/document')
  @HttpCode(200)
  @Roles(Role.ADMIN, Role.OWNER, Role.WAITER)
  document(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    assertOwnerOperation(user, 'printRequests');
    assertReceiptPrintOperator(user, true);
    return this.service.document(user, id);
  }

  /** Администратор принимает заявку — чек печатается. */
  @Post(':id/approve')
  @Roles(Role.ADMIN, Role.OWNER, Role.WAITER)
  approve(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    assertOwnerOperation(user, 'printRequests');
    assertReceiptPrintOperator(user, true);
    return this.service.approve(user, id);
  }

  /** Администраторское устройство подтвердило, что печать действительно завершилась. */
  @Post(':id/printed')
  @Roles(Role.ADMIN, Role.OWNER, Role.WAITER)
  printed(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    assertOwnerOperation(user, 'printRequests');
    assertReceiptPrintOperator(user, true);
    return this.service.markPrinted(user, id);
  }

  /** Администратор отклоняет заявку — чек не печатается. */
  @Post(':id/reject')
  @Roles(Role.ADMIN, Role.OWNER, Role.WAITER)
  reject(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    assertOwnerOperation(user, 'printRequests');
    assertReceiptPrintOperator(user, true);
    return this.service.reject(user, id);
  }
}
