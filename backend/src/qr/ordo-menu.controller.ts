import { Body, Controller, ForbiddenException, Get, Param, Patch, Query } from '@nestjs/common';
import { Role } from '@prisma/client';
import { AuthUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermission } from '../common/decorators/require-permission.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { connectedLoyalty } from '../loyalty/loyalty-store';
import { PrismaService } from '../prisma/prisma.service';
import { OrderQrMenuDto, QrVisibleDto } from './qr-menu.dto';
import { QrMenuService } from './qr-menu.service';

const CHANNEL = 'ordo' as const;

/**
 * Вкладки «Статистика» и «Меню» кабинета ordo + — те же, что у QR-меню, но со своим каналом.
 * Карточка заведения и контакты — в LoyaltyAppController по тому же адресу.
 */
@Controller('admin/loyalty/app')
@Roles(Role.ADMIN, Role.OWNER)
@RequirePermission('sections.menu')
export class OrdoMenuController {
  constructor(private readonly db: PrismaService, private readonly menu: QrMenuService) {}

  @Get('stats')
  async stats(@CurrentUser() user: AuthUser, @Query('days') days?: string) {
    return this.menu.stats(await this.cafe(user), Number(days), CHANNEL);
  }

  @Get('menu')
  async content(@CurrentUser() user: AuthUser) {
    await this.cafe(user);
    return this.menu.content(CHANNEL);
  }

  @Patch('menu/order')
  async orderMenu(@Body() dto: OrderQrMenuDto, @CurrentUser() user: AuthUser) {
    await this.cafe(user);
    return this.menu.orderMenu(dto, CHANNEL);
  }

  @Patch('menu/categories/:id')
  async showCategory(@Param('id') id: string, @Body() dto: QrVisibleDto, @CurrentUser() user: AuthUser) {
    await this.cafe(user);
    return this.menu.showCategory(id, dto.visible, CHANNEL);
  }

  @Patch('menu/dishes/:id')
  async showDish(@Param('id') id: string, @Body() dto: QrVisibleDto, @CurrentUser() user: AuthUser) {
    await this.cafe(user);
    return this.menu.showDish(id, dto.visible, CHANNEL);
  }

  /** Кафе пользователя, у которого ordo + подключён. */
  private async cafe(user: AuthUser): Promise<string> {
    if (!user.cafeId) throw new ForbiddenException('Не выбрано заведение');
    await connectedLoyalty(this.db, user.cafeId);
    return user.cafeId;
  }
}
