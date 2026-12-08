import { BadRequestException, Body, Controller, Get, Param, Put, Query, UseGuards } from '@nestjs/common';
import { AppPlatform } from '@prisma/client';
import { Public } from '../common/decorators/public.decorator';
import { AppReleaseService, APP_PLATFORMS } from './app-release.service';
import { CurrentPlatformAdmin } from './current-platform-admin.decorator';
import { PlatformAuthGuard } from './platform-auth.guard';
import type { PlatformAdminInfo } from './platform-auth.service';
import { UpdateAppReleaseDto } from './dto';

function platformOf(value: string | undefined): AppPlatform {
  if (!APP_PLATFORMS.includes(value as AppPlatform)) throw new BadRequestException('Укажите платформу: ios или android');
  return value as AppPlatform;
}

/** Приложение спрашивает при запуске, не вышла ли новая версия. Без входа: проверка нужна и на экране логина. */
@Public()
@Controller('app/version')
export class AppVersionController {
  constructor(private readonly releases: AppReleaseService) {}

  @Get()
  current(@Query('platform') platform?: string) {
    return this.releases.current(platformOf(platform));
  }
}

@Public() // пропускаем глобальные guard'ы персонала
@UseGuards(PlatformAuthGuard)
@Controller('platform/app-releases')
export class PlatformAppReleaseController {
  constructor(private readonly releases: AppReleaseService) {}

  @Get()
  list() {
    return this.releases.list();
  }

  @Put(':platform')
  update(@Param('platform') platform: string, @Body() dto: UpdateAppReleaseDto, @CurrentPlatformAdmin() admin: PlatformAdminInfo) {
    return this.releases.update(platformOf(platform), dto, admin.name || admin.login);
  }
}
