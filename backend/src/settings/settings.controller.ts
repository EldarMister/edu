import { Body, Controller, Get, Patch, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Role } from '@prisma/client';
import { SettingsService } from './settings.service';
import { Roles } from '../common/decorators/roles.decorator';
import { RequirePermission } from '../common/decorators/require-permission.decorator';
import { Public } from '../common/decorators/public.decorator';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import { UpdateSettingsDto } from './dto';

function sendPicture(res: Response, picture: { buffer: Buffer; mime: string } | null) {
  if (!picture) {
    res.status(404).end();
    return;
  }
  res.setHeader('Content-Type', picture.mime);
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.end(picture.buffer);
}

@Controller()
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  /** Публичные настройки — для всех ролей (экран оплаты, чек). */
  @Get('settings')
  getPublic() {
    return this.settings.getPublic();
  }

  /** QR-код как картинка с долгим кэшем (URL версионируется по updatedAt). */
  @Public()
  @Get('settings/qr')
  async qrImage(@Res() res: Response, @Query('ref') ref?: string) {
    sendPicture(res, await this.settings.getPicture('qrImageUrl', ref));
  }

  /** Общий логотип заведения: его показывают гостевые меню, ordo + и Atlas, поэтому адрес открыт. */
  @Public()
  @Get('settings/logo')
  async logo(@Res() res: Response, @Query('ref') ref?: string) {
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    sendPicture(res, await this.settings.getPicture('logoData', ref));
  }

  /** Полные настройки — владелец всегда; админ — по праву sections.settings. */
  @Get('admin/settings')
  @Roles(Role.ADMIN, Role.OWNER)
  @RequirePermission('sections.settings')
  get() {
    return this.settings.getForAdmin();
  }

  @Get('admin/settings/payment-accounts')
  @Roles(Role.OWNER)
  @RequirePermission('sections.settings')
  paymentAccounts(@CurrentUser() user: AuthUser) {
    return this.settings.paymentAccounts(user.cafeId);
  }

  @Get('admin/settings/collection-accounts')
  @Roles(Role.OWNER)
  @RequirePermission('sections.settings')
  collectionAccounts(@CurrentUser() user: AuthUser) {
    return this.settings.collectionAccounts(user.cafeId);
  }

  @Patch('admin/settings')
  @Roles(Role.ADMIN, Role.OWNER)
  @RequirePermission('sections.settings')
  update(@Body() dto: UpdateSettingsDto, @CurrentUser() user: AuthUser) {
    return this.settings.update(dto, user);
  }
}
