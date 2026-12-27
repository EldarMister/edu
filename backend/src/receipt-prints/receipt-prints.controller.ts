import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ReceiptPrintType, Role } from '@prisma/client';
import { IsBoolean } from 'class-validator';
import { ReceiptPrintsService } from './receipt-prints.service';
import { Roles } from '../common/decorators/roles.decorator';
import { RequirePermission } from '../common/decorators/require-permission.decorator';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import { assertReceiptPrintOperator } from './receipt-print-access';
import { assertOwnerOperation } from '../common/permissions';

/** «Заявки официантов» в «Устройствах» кассы: печатать сразу здесь или показывать кассиру. */
class AutomaticPrintDto {
  @IsBoolean() enabled!: boolean;
}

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
   * Касса видит список ожидающих заявок.
   * `only=requests` — только заявки официантов, без остальных счетов и чеков.
   */
  @Get()
  @Roles(Role.ADMIN, Role.OWNER, Role.WAITER)
  list(@CurrentUser() user: AuthUser, @Query('only') only?: string) {
    assertOwnerOperation(user, 'printRequests');
    assertReceiptPrintOperator(user);
    return this.service.listPending(user.role === Role.WAITER ? user.id : undefined, only === 'requests');
  }

  /** Опрос кассы и программы печати для Windows: заведение, касса автопечати и свежие заявки официантов. */
  @Get('station')
  @Roles(Role.ADMIN, Role.OWNER, Role.WAITER)
  station(@CurrentUser() user: AuthUser) {
    assertOwnerOperation(user, 'printRequests');
    assertReceiptPrintOperator(user, true);
    return this.service.station(user);
  }

  /** Включить автопечать на кассе этого устройства или выключить её: из окна «Устройства», только владелец. */
  @Post('station')
  @HttpCode(200)
  @Roles(Role.ADMIN, Role.OWNER, Role.WAITER)
  automatic(@CurrentUser() user: AuthUser, @Body() body: AutomaticPrintDto) {
    assertOwnerOperation(user, 'printRequests');
    assertReceiptPrintOperator(user, true);
    return this.service.setAutomatic(user, body.enabled);
  }

  /** Документ принятой заявки для кассы и программы печати; чек при этом пробивается на ККМ (повтор безопасен). */
  @Post(':id/document')
  @HttpCode(200)
  @Roles(Role.ADMIN, Role.OWNER, Role.WAITER)
  document(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    assertOwnerOperation(user, 'printRequests');
    assertReceiptPrintOperator(user, true);
    return this.service.document(user, id);
  }

  /** Касса берёт заявку — чек печатается. */
  @Post(':id/approve')
  @Roles(Role.ADMIN, Role.OWNER, Role.WAITER)
  approve(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    assertOwnerOperation(user, 'printRequests');
    assertReceiptPrintOperator(user, true);
    return this.service.approve(user, id);
  }

  /** Касса взяла заявку, но бумага не вышла: заявка возвращается в очередь. */
  @Post(':id/release')
  @HttpCode(200)
  @Roles(Role.ADMIN, Role.OWNER, Role.WAITER)
  release(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    assertOwnerOperation(user, 'printRequests');
    assertReceiptPrintOperator(user, true);
    return this.service.release(user, id);
  }

  /** Касса подтвердила, что печать действительно завершилась. */
  @Post(':id/printed')
  @Roles(Role.ADMIN, Role.OWNER, Role.WAITER)
  printed(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    assertOwnerOperation(user, 'printRequests');
    assertReceiptPrintOperator(user, true);
    return this.service.markPrinted(user, id);
  }

  /** Кассир отклоняет заявку — чек не печатается. */
  @Post(':id/reject')
  @Roles(Role.ADMIN, Role.OWNER, Role.WAITER)
  reject(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    assertOwnerOperation(user, 'printRequests');
    assertReceiptPrintOperator(user, true);
    return this.service.reject(user, id);
  }
}
