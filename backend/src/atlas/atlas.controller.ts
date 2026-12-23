import { Body, Controller, ForbiddenException, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { Role } from '@prisma/client';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import { RequirePermission } from '../common/decorators/require-permission.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { AtlasService } from './atlas.service';

const PERIODS = ['day', 'week', 'month', 'all'] as const;
type Period = (typeof PERIODS)[number];

class ConnectAtlasDto {
  /** Ключ кафе из кабинета Atlas: Настройки → EDU POS. */
  @IsString() @MinLength(20) @MaxLength(200) @Matches(/^[A-Za-z0-9_-]+$/, { message: 'Ключ скопирован не полностью' })
  key!: string;
}

class AtlasSettingsDto {
  @IsOptional() @IsBoolean() autoAccept?: boolean;
  @IsOptional() @IsInt() @Min(1) @Max(240) defaultPrepMinutes?: number;
}

class AtlasOpenDto {
  @IsBoolean() isOpen!: boolean;
}

class AcceptAtlasOrderDto {
  @IsOptional() @IsInt() @Min(1) @Max(240) prepMinutes?: number;
  @IsOptional() @IsBoolean() paymentReceived?: boolean;
}

class CancelAtlasOrderDto {
  @IsString() @MinLength(2) @MaxLength(200) reason!: string;
}

class PeriodQuery {
  @IsOptional() @IsIn(PERIODS) period?: Period;
}

function cafeOf(user: AuthUser) {
  if (!user.cafeId) throw new ForbiddenException('Заведение не выбрано');
  return user.cafeId;
}

/**
 * Приложение «Atlas» (доставка еды) в разделе «Приложения».
 * Подключение, меню и настройки — право раздела «Меню», как у остальных приложений.
 * Приём заказов доставки — право раздела «Заказы»: это работа менеджера смены.
 * При доступе «только просмотр» изменения отклоняет PermissionsGuard.
 */
@Controller('admin/atlas')
@Roles(Role.ADMIN, Role.OWNER)
export class AtlasController {
  constructor(private readonly atlas: AtlasService) {}

  /** Состояние связи и число новых заказов — для карточки приложения и значка в меню. */
  @Get('status')
  status(@CurrentUser() user: AuthUser) {
    return this.atlas.status(cafeOf(user));
  }

  @Post('connect')
  @RequirePermission('sections.menu')
  connect(@Body() dto: ConnectAtlasDto, @CurrentUser() user: AuthUser) {
    return this.atlas.connect(cafeOf(user), dto.key, user);
  }

  @Post('disconnect')
  @RequirePermission('sections.menu')
  disconnect(@CurrentUser() user: AuthUser) {
    return this.atlas.disconnect(cafeOf(user), user);
  }

  @Patch('settings')
  @RequirePermission('sections.menu')
  settings(@Body() dto: AtlasSettingsDto, @CurrentUser() user: AuthUser) {
    return this.atlas.updateSettings(cafeOf(user), dto);
  }

  @Get('restaurant')
  restaurant(@CurrentUser() user: AuthUser) {
    return this.atlas.restaurant(cafeOf(user));
  }

  /** «Принимаем заказы» в Atlas — переключает менеджер смены. */
  @Patch('restaurant')
  @RequirePermission('sections.orders')
  setOpen(@Body() dto: AtlasOpenDto, @CurrentUser() user: AuthUser) {
    return this.atlas.setOpen(cafeOf(user), dto.isOpen);
  }

  /** Данные кафе в Atlas заменить на общие настройки, даже если там указаны свои. */
  @Post('restaurant/profile')
  @RequirePermission('sections.menu')
  takeProfile(@CurrentUser() user: AuthUser) {
    return this.atlas.takeProfile(cafeOf(user), user);
  }

  @Post('menu/sync')
  @RequirePermission('sections.menu')
  async syncMenu(@CurrentUser() user: AuthUser) {
    await this.atlas.syncMenu(cafeOf(user), true);
    return this.atlas.status(cafeOf(user));
  }

  @Get('menu/export')
  @RequirePermission('sections.menu')
  menuExport(@CurrentUser() user: AuthUser) {
    return this.atlas.menuExport(cafeOf(user));
  }

  @Get('orders')
  @RequirePermission('sections.orders')
  orders(@Query() query: PeriodQuery, @CurrentUser() user: AuthUser) {
    return this.atlas.listOrders(cafeOf(user), query.period ?? 'day');
  }

  @Post('orders/:id/accept')
  @RequirePermission('sections.orders')
  accept(@Param('id') id: string, @Body() dto: AcceptAtlasOrderDto, @CurrentUser() user: AuthUser) {
    return this.atlas.accept(cafeOf(user), id, dto, user);
  }

  @Post('orders/:id/cancel')
  @RequirePermission('sections.orders')
  cancel(@Param('id') id: string, @Body() dto: CancelAtlasOrderDto, @CurrentUser() user: AuthUser) {
    return this.atlas.cancel(cafeOf(user), id, dto.reason.trim(), user);
  }

  @Post('orders/:id/ready')
  @RequirePermission('sections.orders')
  ready(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.atlas.markReady(cafeOf(user), id);
  }

  @Post('orders/:id/complete')
  @RequirePermission('sections.orders')
  complete(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.atlas.complete(cafeOf(user), id);
  }

  @Post('orders/:id/courier')
  @RequirePermission('sections.orders')
  courier(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.atlas.callCourier(cafeOf(user), id);
  }

  @Get('analytics')
  @RequirePermission('sections.menu')
  analytics(@Query() query: PeriodQuery, @CurrentUser() user: AuthUser) {
    return this.atlas.analytics(cafeOf(user), query.period ?? 'week');
  }
}
