import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query, Req, Res, UseGuards } from '@nestjs/common';
import { LoyaltyGuest } from '@prisma/client';
import type { Request, Response } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { AppleSignInDto, ForgetDeviceDto, GoogleSignInDto, GuestDeviceDto, GuestHistoryDto, GuestNameDto, MembershipDto, ReviewSignInDto } from './guest.dto';
import { CurrentGuest, GuestGuard } from './guest-token';
import { GuestService } from './guest.service';

function sendPicture(response: Response, { type, body }: { type: string; body: Buffer }) {
  response.setHeader('Content-Type', type);
  response.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  // The browser version of the app is served from another address.
  response.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  response.end(body);
}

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

  /** Only says whether the password is right: the app then shows invented cafes and asks the server for nothing. */
  @Post('auth/review')
  @HttpCode(204)
  review(@Body() dto: ReviewSignInDto) {
    this.guests.signInReview(dto);
  }

  /** The address changes with the picture, so a phone keeps it for good. */
  @Get('restaurants/:id/logo')
  async logo(@Param('id') id: string, @Res() response: Response) {
    sendPicture(response, await this.guests.logoFile(id));
  }

  /** The picture of a dish of the menu. Changes its address like the logo; an old dish may have a link instead of a picture. */
  @Get('restaurants/:id/dishes/:dishId/photo')
  async dishPhoto(@Param('id') id: string, @Param('dishId') dishId: string, @Res() response: Response) {
    sendPicture(response, await this.guests.dishPhoto(id, dishId));
  }

  /** The photo at the top of the cafe's page. Changes its address like the logo. */
  @Get('restaurants/:id/cover')
  async cover(@Param('id') id: string, @Res() response: Response) {
    sendPicture(response, await this.guests.cover(id));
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

  /** What the cafe cooks and what promotions it has now. */
  @Get('restaurants/:id/menu')
  menu(@CurrentGuest() guest: LoyaltyGuest, @Param('id') id: string, @Req() request: Request) {
    return this.guests.menu(guest, id, baseOf(request));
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
