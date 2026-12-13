import { Body, Controller, Get, Patch, Post } from '@nestjs/common';
import { Role } from '@prisma/client';
import { IsIn } from 'class-validator';
import { Roles } from '../common/decorators/roles.decorator';
import { RequirePermission } from '../common/decorators/require-permission.decorator';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import { SettingsService } from '../settings/settings.service';

class UpdateQueueDisplayDto {
  @IsIn(['table', 'number'])
  mode!: 'table' | 'number';
}

export interface QueueDisplayStatus {
  connected: boolean;
  mode: 'table' | 'number';
  /** Короткий код ссылки для монитора: /q/<code>. Сохраняется и после отключения. */
  code: string | null;
}

/**
 * Приложение «Табло заказов» в разделе «Приложения»: подключение, режим и ссылка для монитора.
 * Открыто тем же правом, что и остальные приложения (раздел «Меню»): при доступе «только
 * просмотр» изменения отклоняет PermissionsGuard. Подключено = Settings.queueDisplayEnabled.
 */
@Controller('admin/queue-display')
@Roles(Role.ADMIN, Role.OWNER)
@RequirePermission('sections.menu')
export class QueueDisplayController {
  constructor(private readonly settings: SettingsService) {}

  @Get('status')
  status() {
    return this.read();
  }

  @Post('connect')
  async connect(@CurrentUser() user: AuthUser) {
    await this.settings.update({ queueDisplayEnabled: true }, user);
    return this.read();
  }

  @Post('disconnect')
  async disconnect(@CurrentUser() user: AuthUser) {
    await this.settings.update({ queueDisplayEnabled: false }, user);
    return this.read();
  }

  @Patch()
  async update(@Body() dto: UpdateQueueDisplayDto, @CurrentUser() user: AuthUser) {
    await this.settings.update({ queueDisplayMode: dto.mode }, user);
    return this.read();
  }

  /** get() выдаёт код табло, если оно подключено, а кода ещё нет. */
  private async read(): Promise<QueueDisplayStatus> {
    const settings = await this.settings.get();
    return {
      connected: settings.queueDisplayEnabled,
      mode: settings.queueDisplayMode === 'number' ? 'number' : 'table',
      code: settings.queueDisplayCode,
    };
  }
}
