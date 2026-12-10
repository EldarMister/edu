import { Body, Controller, Delete, ForbiddenException, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { Role } from '@prisma/client';
import { Roles } from '../common/decorators/roles.decorator';
import { RequirePermission } from '../common/decorators/require-permission.decorator';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import { QrMenuService } from './qr-menu.service';
import {
  AddQrSlideDto,
  OrderQrMenuDto,
  OrderQrSlidesDto,
  QrVisibleDto,
  UpdateQrMenuSettingsDto,
} from './qr-menu.dto';

/**
 * Кабинет «QR-меню». Открыт тем же правом, что и раздел «Меню»:
 * при доступе «только просмотр» изменения отклоняет PermissionsGuard.
 */
@Controller('admin/qr-menu')
@Roles(Role.ADMIN, Role.OWNER)
@RequirePermission('sections.menu')
export class QrMenuController {
  constructor(private readonly qrMenu: QrMenuService) {}

  @Get('settings')
  settings(@CurrentUser() user: AuthUser) {
    return this.qrMenu.adminSettings(cafeOf(user));
  }

  @Patch('settings')
  updateSettings(@Body() dto: UpdateQrMenuSettingsDto, @CurrentUser() user: AuthUser) {
    return this.qrMenu.updateSettings(cafeOf(user), dto);
  }

  @Post('slides')
  addSlide(@Body() dto: AddQrSlideDto, @CurrentUser() user: AuthUser) {
    return this.qrMenu.addSlide(cafeOf(user), dto.image);
  }

  // Объявлен раньше slides/:id — иначе «order» читался бы как id слайда.
  @Patch('slides/order')
  orderSlides(@Body() dto: OrderQrSlidesDto, @CurrentUser() user: AuthUser) {
    return this.qrMenu.orderSlides(cafeOf(user), dto.ids);
  }

  @Delete('slides/:id')
  removeSlide(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.qrMenu.removeSlide(cafeOf(user), id);
  }

  @Get('stats')
  stats(@CurrentUser() user: AuthUser, @Query('days') days?: string) {
    return this.qrMenu.stats(cafeOf(user), Number(days));
  }

  @Get('menu')
  content() {
    return this.qrMenu.content();
  }

  @Patch('menu/order')
  orderMenu(@Body() dto: OrderQrMenuDto) {
    return this.qrMenu.orderMenu(dto);
  }

  @Patch('menu/categories/:id')
  showCategory(@Param('id') id: string, @Body() dto: QrVisibleDto) {
    return this.qrMenu.showCategory(id, dto.visible);
  }

  @Patch('menu/dishes/:id')
  showDish(@Param('id') id: string, @Body() dto: QrVisibleDto) {
    return this.qrMenu.showDish(id, dto.visible);
  }

  @Get('reviews')
  reviews(@CurrentUser() user: AuthUser) {
    return this.qrMenu.reviews(cafeOf(user));
  }

  @Delete('reviews/:id')
  removeReview(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.qrMenu.removeReview(cafeOf(user), id);
  }

  @Get('tables')
  tables() {
    return this.qrMenu.tables();
  }
}

function cafeOf(user: AuthUser): string {
  if (!user.cafeId) throw new ForbiddenException('Кафе не выбрано');
  return user.cafeId;
}
