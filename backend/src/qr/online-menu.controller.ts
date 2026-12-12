import { Body, Controller, Delete, ForbiddenException, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { Role } from '@prisma/client';
import { Public } from '../common/decorators/public.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { RequirePermission } from '../common/decorators/require-permission.decorator';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import { OnlineMenuService } from './online-menu.service';
import { QrMenuService } from './qr-menu.service';
import {
  AddQrSlideDto,
  OrderQrMenuDto,
  OrderQrSlidesDto,
  QrVisibleDto,
  QrVisitDto,
  UpdateOnlineMenuLinkDto,
  UpdateQrMenuSettingsDto,
} from './qr-menu.dto';

const CHANNEL = 'online' as const;

/**
 * Кабинет приложения «Онлайн-меню». Те же вкладки, что у QR-меню, но свои настройки (канал online).
 * Открыт правом раздела «Меню»; всё, кроме статуса и подключения, доступно только после подключения.
 */
@Controller('admin/online-menu')
@Roles(Role.ADMIN, Role.OWNER)
@RequirePermission('sections.menu')
export class OnlineMenuController {
  constructor(private readonly online: OnlineMenuService, private readonly menu: QrMenuService) {}

  @Get('status')
  status(@CurrentUser() user: AuthUser) {
    return this.online.status(cafeOf(user));
  }

  @Post('connect')
  connect(@CurrentUser() user: AuthUser) {
    return this.online.connect(cafeOf(user));
  }

  @Post('disconnect')
  disconnect(@CurrentUser() user: AuthUser) {
    return this.online.disconnect(cafeOf(user));
  }

  @Patch('link')
  link(@Body() dto: UpdateOnlineMenuLinkDto, @CurrentUser() user: AuthUser) {
    return this.online.updateSlug(cafeOf(user), dto.slug);
  }

  @Get('settings')
  async settings(@CurrentUser() user: AuthUser) {
    return this.menu.adminSettings(await this.cafe(user), CHANNEL);
  }

  @Patch('settings')
  async updateSettings(@Body() dto: UpdateQrMenuSettingsDto, @CurrentUser() user: AuthUser) {
    return this.menu.updateSettings(await this.cafe(user), dto, CHANNEL);
  }

  @Post('slides')
  async addSlide(@Body() dto: AddQrSlideDto, @CurrentUser() user: AuthUser) {
    return this.menu.addSlide(await this.cafe(user), dto.image, CHANNEL);
  }

  // Объявлен раньше slides/:id — иначе «order» читался бы как id слайда.
  @Patch('slides/order')
  async orderSlides(@Body() dto: OrderQrSlidesDto, @CurrentUser() user: AuthUser) {
    return this.menu.orderSlides(await this.cafe(user), dto.ids, CHANNEL);
  }

  @Delete('slides/:id')
  async removeSlide(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.menu.removeSlide(await this.cafe(user), id, CHANNEL);
  }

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

  /** Кафе пользователя, у которого онлайн-меню подключено. */
  private async cafe(user: AuthUser): Promise<string> {
    const cafeId = cafeOf(user);
    await this.online.assertConnected(cafeId);
    return cafeId;
  }
}

/** Гостевая страница онлайн-меню — без JWT, по адресу из ссылки. */
@Public()
@Controller('public/online-menu')
export class OnlineMenuPublicController {
  constructor(private readonly online: OnlineMenuService) {}

  @Get(':slug')
  menu(@Param('slug') slug: string) {
    return this.online.publicMenu(slug);
  }

  @Get(':slug/reviews')
  reviews(@Param('slug') slug: string) {
    return this.online.publicReviews(slug);
  }

  /** Открытие меню — строка статистики «Посетители / Просмотры». */
  @Post(':slug/visit')
  visit(@Param('slug') slug: string, @Body() dto: QrVisitDto) {
    return this.online.recordVisit(slug, dto.guestKey);
  }
}

function cafeOf(user: AuthUser): string {
  if (!user.cafeId) throw new ForbiddenException('Кафе не выбрано');
  return user.cafeId;
}
