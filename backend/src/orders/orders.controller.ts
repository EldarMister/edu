import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { Role } from '@prisma/client';
import { OrdersService } from './orders.service';
import { CreateOrderDto, CreateTerminalDeliveryDto, UpdateOrderFulfillmentDto } from './dto/create-order.dto';
import { AddItemsDto } from './dto/add-items.dto';
import { EditOrderDto } from './dto/edit-order.dto';
import { CancelOrderDto } from './dto/cancel-order.dto';
import { CancelOrderItemDto } from './dto/cancel-order-item.dto';
import { RequestItemStatusDto, UpdateOrderItemServiceDto, UpdateOrderItemsServiceDto, UpdateOrderPackagingDto } from './dto/update-order-item-service.dto';
import { ReplaceRejectedItemDto } from './dto/resolve-rejected-item.dto';
import { SplitOrderDto } from './dto/split-order.dto';
import { MoveOrderItemsDto } from './dto/move-items.dto';
import { Roles } from '../common/decorators/roles.decorator';
import { RequirePermission } from '../common/decorators/require-permission.decorator';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import { SettingsService } from '../settings/settings.service';

@Controller('orders')
@RequirePermission('sections.orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService, private readonly settings: SettingsService) {}

  @Post()
  @Roles(Role.WAITER)
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateOrderDto) {
    return this.orders.create(user, dto);
  }

  @Post('delivery')
  @Roles(Role.WAITER)
  @RequirePermission('actions.createDeliveryOrders')
  createDelivery(@CurrentUser() user: AuthUser, @Body() dto: CreateTerminalDeliveryDto) {
    return this.orders.createTerminalDelivery(user, dto);
  }

  @Get('active')
  @Roles(Role.WAITER)
  active(@CurrentUser() user: AuthUser) {
    return this.orders.findActiveForWaiter(user);
  }

  @Get('last-closed')
  @Roles(Role.WAITER)
  lastClosed(@CurrentUser() user: AuthUser) {
    return this.orders.lastClosedForWaiter(user.id);
  }

  @Get('cabinet')
  @Roles(Role.WAITER)
  cabinet(@CurrentUser() user: AuthUser, @Query('period') period?: 'day' | 'week' | 'month') {
    return this.orders.waiterCabinet(user.id, period);
  }

  @Get('history')
  @Roles(Role.WAITER)
  history(
    @CurrentUser() user: AuthUser,
    @Query('cursor') cursor?: string,
    @Query('filter') filter?: string,
    @Query('period') period?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    return this.orders.waiterOrderHistory(user.id, cursor, filter, period, dateFrom, dateTo);
  }

  @Get('my-requests')
  @Roles(Role.WAITER)
  myRequests(@CurrentUser() user: AuthUser) {
    return this.orders.waiterRequests(user.id);
  }

  @Get('item-cancellation-requests')
  @Roles(Role.ADMIN, Role.OWNER)
  pendingItemCancellations(@CurrentUser() user: AuthUser) {
    return this.orders.pendingItemCancellations(user);
  }

  @Get(':id/item-cancellation-requests')
  @Roles(Role.WAITER)
  waiterItemCancellations(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.orders.waiterItemCancellations(id, user);
  }

  @Get(':id')
  @Roles(Role.WAITER, Role.KITCHEN, Role.ADMIN, Role.OWNER)
  findOne(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.orders.findByIdForActor(id, user);
  }

  @Post(':id/claim-qr')
  @Roles(Role.WAITER)
  claimQr(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.orders.claimQrOrder(id, user);
  }

  @Post(':id/items')
  @Roles(Role.WAITER)
  addItems(@Param('id') id: string, @CurrentUser() user: AuthUser, @Body() dto: AddItemsDto) {
    return this.orders.addItems(id, user, dto.items, dto.idempotencyKey, dto.ownIds);
  }

  @Patch(':id/fulfillment')
  @Roles(Role.WAITER)
  @RequirePermission('actions.createDeliveryOrders')
  updateFulfillment(@Param('id') id: string, @CurrentUser() user: AuthUser, @Body() dto: UpdateOrderFulfillmentDto) {
    return this.orders.updateFulfillment(id, user, dto);
  }

  @Patch(':id')
  @Roles(Role.WAITER)
  edit(@Param('id') id: string, @CurrentUser() user: AuthUser, @Body() dto: EditOrderDto) {
    return this.orders.editOrder(id, user, dto.items, dto.comment, dto.reason);
  }

  @Post(':id/cancel')
  @Roles(Role.WAITER, Role.ADMIN, Role.OWNER)
  cancel(@Param('id') id: string, @CurrentUser() user: AuthUser, @Body() dto: CancelOrderDto) {
    return this.orders.cancelOrder(id, user, dto.reason);
  }

  @Post(':id/call-administrator')
  @Roles(Role.WAITER)
  callAdministrator(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.orders.callAdministrator(id, user);
  }

  @Post(':id/picked-up')
  @Roles(Role.WAITER)
  pickedUp(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.orders.pickedUp(id, user);
  }

  @Post(':id/resolve-partial-rejection')
  @Roles(Role.WAITER)
  resolvePartialRejection(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.orders.resolvePartialRejection(id, user);
  }

  @Post(':id/rejected-items/:itemId/remove')
  @Roles(Role.WAITER)
  removeRejectedItem(@Param('id') id: string, @Param('itemId') itemId: string, @CurrentUser() user: AuthUser) {
    return this.orders.removeRejectedItem(id, itemId, user);
  }

  @Post(':id/rejected-items/:itemId/replace')
  @Roles(Role.WAITER)
  replaceRejectedItem(
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: ReplaceRejectedItemDto,
  ) {
    return this.orders.replaceRejectedItem(id, itemId, user, dto.item);
  }

  @Post(':id/items/:itemId/cancel')
  @Roles(Role.WAITER, Role.ADMIN, Role.OWNER)
  cancelItem(
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CancelOrderItemDto,
  ) {
    return this.orders.cancelReadyItem(id, itemId, user, dto.reason, dto);
  }

  @Get(':id/items/:itemId/packaging')
  @Roles(Role.WAITER, Role.ADMIN, Role.OWNER)
  itemPackaging(@Param('id') id: string, @Param('itemId') itemId: string, @CurrentUser() user: AuthUser) {
    return this.orders.itemPackaging(id, itemId, user);
  }

  @Get(':id/items-packaging')
  @Roles(Role.WAITER, Role.ADMIN, Role.OWNER)
  itemsPackaging(@Param('id') id: string, @Query('itemIds') itemIds: string | undefined, @CurrentUser() user: AuthUser) {
    return this.orders.itemsPackaging(id, (itemIds ?? '').split(',').filter(Boolean).slice(0, 100), user);
  }

  @Patch(':id/items-service')
  @Roles(Role.WAITER, Role.ADMIN, Role.OWNER)
  updateItemsService(@Param('id') id: string, @CurrentUser() user: AuthUser, @Body() dto: UpdateOrderItemsServiceDto) {
    return this.orders.updateItemsService(id, user, dto);
  }

  @Post(':id/item-status-requests')
  @Roles(Role.WAITER, Role.ADMIN, Role.OWNER)
  requestItemStatus(@Param('id') id: string, @CurrentUser() user: AuthUser, @Body() dto: RequestItemStatusDto) {
    return this.orders.requestItemStatus(id, dto.itemIds, user, dto.takeaway);
  }

  @Get(':id/packaging')
  @Roles(Role.WAITER, Role.ADMIN, Role.OWNER)
  orderPackaging(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.orders.orderPackaging(id, user);
  }

  @Patch(':id/packaging')
  @Roles(Role.WAITER, Role.ADMIN, Role.OWNER)
  updateOrderPackaging(@Param('id') id: string, @CurrentUser() user: AuthUser, @Body() dto: UpdateOrderPackagingDto) {
    return this.orders.updateOrderPackaging(id, user, dto);
  }

  @Patch(':id/items/:itemId/service')
  @Roles(Role.WAITER, Role.ADMIN, Role.OWNER)
  updateItemService(
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateOrderItemServiceDto,
  ) {
    return this.orders.updateItemService(id, itemId, user, dto);
  }

  @Post(':id/items/:itemId/cancellation-request')
  @Roles(Role.WAITER)
  requestItemCancellation(
    @Param('id') id: string, @Param('itemId') itemId: string,
    @CurrentUser() user: AuthUser, @Body() dto: CancelOrderItemDto,
  ) {
    return this.orders.requestItemCancellation(id, itemId, user, dto.reason, dto);
  }

  @Post(':id/item-cancellation-requests/:requestId/approve')
  @Roles(Role.ADMIN, Role.OWNER)
  approveItemCancellation(@Param('id') id: string, @Param('requestId') requestId: string, @CurrentUser() user: AuthUser) {
    return this.orders.decideItemCancellation(id, requestId, user, 'approved');
  }

  @Post(':id/item-cancellation-requests/:requestId/reject')
  @Roles(Role.ADMIN, Role.OWNER)
  rejectItemCancellation(@Param('id') id: string, @Param('requestId') requestId: string, @CurrentUser() user: AuthUser) {
    return this.orders.decideItemCancellation(id, requestId, user, 'rejected');
  }

  /** Кухня без планшета готовность не отмечает: заказ на вынос отмечает готовым касса. */
  @Post(':id/tickets-ready')
  @Roles(Role.WAITER)
  readyByTickets(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.orders.readyByTickets(id, user);
  }

  @Post(':id/served')
  @Roles(Role.WAITER)
  served(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.orders.served(id, user);
  }

  @Post(':id/to-payment')
  @Roles(Role.WAITER)
  @RequirePermission('actions.acceptOrderPayments')
  async toPayment(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    await this.settings.assertMayTakePayment(user);
    return this.orders.toPayment(id, user);
  }

  @Post(':id/split')
  @Roles(Role.WAITER)
  @RequirePermission('actions.acceptOrderPayments')
  async split(@Param('id') id: string, @CurrentUser() user: AuthUser, @Body() dto: SplitOrderDto) {
    await this.settings.assertMayTakePayment(user);
    return this.orders.splitCheck(id, user, dto);
  }

  /** Перенести выбранные блюда на другой стол. */
  @Post(':id/move-items')
  @Roles(Role.WAITER)
  moveItems(@Param('id') id: string, @CurrentUser() user: AuthUser, @Body() dto: MoveOrderItemsDto) {
    return this.orders.moveItemsToTable(id, user, dto);
  }
}
