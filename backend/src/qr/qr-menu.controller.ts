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

  @Get('status')
  status(@CurrentUser() user: AuthUser) {
    return this.qrMenu.status(cafeOf(user));
  }

  @Post('connect')
  connect(@CurrentUser() user: AuthUser) {
    return this.qrMenu.connect(cafeOf(user));
  }

  @Post('disconnect')
  disconnect(@CurrentUser() user: AuthUser) {
    return this.qrMenu.disconnect(cafeOf(user));
  }

  // Чтение настроек, меню и столов открыто и до подключения — ими рисуется страница приложения.
  @Get('settings')
  settings(@CurrentUser() user: AuthUser) {
    return this.qrMenu.adminSettings(cafeOf(user));
  }

  @Patch('settings')
  async updateSettings(@Body() dto: UpdateQrMenuSettingsDto, @CurrentUser() user: AuthUser) {
    return this.qrMenu.updateSettings(await this.cafe(user), dto);
  }

  @Post('slides')
  async addSlide(@Body() dto: AddQrSlideDto, @CurrentUser() user: AuthUser) {
    return this.qrMenu.addSlide(await this.cafe(user), dto.image);
  }

  // Статический путь объявлен раньше параметрического.
  @Patch('slides/order')
  async orderSlides(@Body() dto: OrderQrSlidesDto, @CurrentUser() user: AuthUser) {
    return this.qrMenu.orderSlides(await this.cafe(user), dto.ids);
  }

  @Delete('slides/:id')
  async removeSlide(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.qrMenu.removeSlide(await this.cafe(user), id);
  }

  @Get('stats')
  async stats(@Query('days') days: string | undefined, @CurrentUser() user: AuthUser) {
    return this.qrMenu.stats(await this.cafe(user), Number(days));
  }

  @Get('menu')
  menu() {
    return this.qrMenu.content();
  }

  @Patch('menu/order')
  async orderMenu(@Body() dto: OrderQrMenuDto, @CurrentUser() user: AuthUser) {
    await this.cafe(user);
    return this.qrMenu.orderMenu(dto);
  }

  @Patch('menu/categories/:id')
  async showCategory(@Param('id') id: string, @Body() dto: QrVisibleDto, @CurrentUser() user: AuthUser) {
    await this.cafe(user);
    return this.qrMenu.showCategory(id, dto.visible);
  }

  @Patch('menu/dishes/:id')
  async showDish(@Param('id') id: string, @Body() dto: QrVisibleDto, @CurrentUser() user: AuthUser) {
    await this.cafe(user);
    return this.qrMenu.showDish(id, dto.visible);
  }

  @Get('reviews')
  async reviews(@CurrentUser() user: AuthUser) {
    return this.qrMenu.reviews(await this.cafe(user));
  }

  @Delete('reviews/:id')
  async removeReview(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.qrMenu.removeReview(await this.cafe(user), id);
  }

  @Get('tables')
  tables() {
    return this.qrMenu.tables();
  }

  /** Кафе пользователя, у которого QR-меню подключено. */
  private async cafe(user: AuthUser): Promise<string> {
    const cafeId = cafeOf(user);
    await this.qrMenu.assertConnected(cafeId);
    return cafeId;
  }
}

function cafeOf(user: AuthUser): string {
  if (!user.cafeId) throw new ForbiddenException('Кафе не выбрано');
  return user.cafeId;
}
