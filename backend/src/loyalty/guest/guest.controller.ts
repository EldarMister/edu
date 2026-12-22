import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query, Req, Res, UseGuards } from '@nestjs/common';
import { LoyaltyGuest } from '@prisma/client';
import type { Request, Response } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { AppleSignInDto, ForgetDeviceDto, GoogleSignInDto, GuestDeviceDto, GuestHistoryDto, GuestNameDto, MembershipDto } from './guest.dto';
import { CurrentGuest, GuestGuard } from './guest-token';
import { GuestService } from './guest.service';

const baseOf = (request: Request) => `${request.protocol}://${request.get('host')}`;

/** Вход гостя. @Public — мимо входа сотрудников: у гостя свой токен. */
@Public()
@Controller('loyalty')
export class GuestAuthController {
  constructor(private readonly guests: GuestService) {}

  @Post('auth/google')
  @HttpCode(200)
  google(@Body() dto: GoogleSignInDto) {
    return this.guests.signInGoogle(dto.idToken);
  }

  @Post('auth/apple')
  @HttpCode(200)
  apple(@Body() dto: AppleSignInDto) {
    return this.guests.signInApple(dto);
  }

  /** The address changes with the picture, so a phone keeps it for good. */
  @Get('restaurants/:id/logo')
  async logo(@Param('id') id: string, @Res() response: Response) {
    const { type, body } = await this.guests.logoFile(id);
    response.setHeader('Content-Type', type);
    response.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    // The browser version of the app is served from another address.
    response.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    response.end(body);
  }
}

/** Приложение ordo + на телефоне гостя. Договорённость о полях — loyalty/README.md в ветке ordo. */
@Public()
@UseGuards(GuestGuard)
@Controller('loyalty')
export class GuestController {
  constructor(private readonly guests: GuestService) {}

  @Get('card')
  card(@CurrentGuest() guest: LoyaltyGuest) {
    return this.guests.card(guest);
  }

  @Put('profile')
  @HttpCode(204)
  rename(@CurrentGuest() guest: LoyaltyGuest, @Body() dto: GuestNameDto) {
    return this.guests.rename(guest, dto);
  }

  @Delete('profile')
  @HttpCode(204)
  remove(@CurrentGuest() guest: LoyaltyGuest) {
    return this.guests.remove(guest);
  }

  /** Сюда приходят уведомления. Телефон присылает адрес при каждом запуске: он меняется сам. */
  @Put('device')
  @HttpCode(204)
  setDevice(@CurrentGuest() guest: LoyaltyGuest, @Body() dto: GuestDeviceDto) {
    return this.guests.setDevice(guest, dto);
  }

  @Post('device/forget')
  @HttpCode(204)
  forgetDevice(@CurrentGuest() guest: LoyaltyGuest, @Body() dto: ForgetDeviceDto) {
    return this.guests.forgetDevice(guest, dto.token);
  }

  @Get('restaurants')
  restaurants(@CurrentGuest() guest: LoyaltyGuest, @Req() request: Request) {
    return this.guests.restaurants(guest, baseOf(request));
  }

  @Put('restaurants/:id/membership')
  @HttpCode(204)
  setJoined(@CurrentGuest() guest: LoyaltyGuest, @Param('id') id: string, @Body() dto: MembershipDto) {
    return this.guests.setJoined(guest, id, dto.joined);
  }

  @Get('history')
  history(@CurrentGuest() guest: LoyaltyGuest, @Query() query: GuestHistoryDto, @Req() request: Request) {
    return this.guests.history(guest, query, baseOf(request));
  }

  @Get('history/:id')
  purchase(@CurrentGuest() guest: LoyaltyGuest, @Param('id') id: string, @Req() request: Request) {
    return this.guests.purchase(guest, id, baseOf(request));
  }

  @Get('last-purchase')
  lastPurchase(@CurrentGuest() guest: LoyaltyGuest, @Req() request: Request) {
    return this.guests.lastPurchase(guest, baseOf(request));
  }
}
