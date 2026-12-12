import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Public } from '../common/decorators/public.decorator';
import { QrService } from './qr.service';
import { QrMenuService } from './qr-menu.service';
import { AddItemDto, JoinDto, SubmitDto, UpdateItemDto } from './dto';
import { QrReviewDto, QrVisitDto } from './qr-menu.dto';

/**
 * Публичные эндпоинты QR-меню стола. Без JWT — доступны гостю по ссылке из QR.
 * Все мутации идентифицируют гостя по guestKey (localStorage).
 */
@Public()
@Controller('public')
export class QrController {
  constructor(private readonly qr: QrService, private readonly qrMenu: QrMenuService) {}

  /** Меню стола: заведение, стол, оформление, категории, блюда. */
  @Get('menu/:tableToken')
  menu(@Param('tableToken') tableToken: string) {
    return this.qr.getMenu(tableToken);
  }

  /** Гость открыл меню — строка статистики «Гости / Просмотры». */
  @Post('menu/:tableToken/visit')
  visit(@Param('tableToken') tableToken: string, @Body() dto: QrVisitDto) {
    return this.qr.recordVisit(tableToken, dto.guestKey);
  }

  /** Оценка заведения и опубликованные отзывы гостей. */
  @Get('menu/:tableToken/reviews')
  reviews(@Param('tableToken') tableToken: string) {
    return this.qr.getReviews(tableToken);
  }

  /** Отзыв гостя: оценка, текст и имя по желанию. */
  @Post('menu/:tableToken/reviews')
  review(@Param('tableToken') tableToken: string, @Body() dto: QrReviewDto) {
    return this.qr.addReview(tableToken, dto);
  }

  /** Логотип заведения для шапки меню (ссылка версионируется — долгий кэш). */
  @Get('qr-menu/logo/:ref')
  async logo(@Param('ref') ref: string, @Res() res: Response) {
    sendImage(res, await this.qrMenu.logoImage(ref));
  }

  /** Картинка слайда баннера. */
  @Get('qr-menu/slides/:id')
  async slide(@Param('id') id: string, @Res() res: Response) {
    sendImage(res, await this.qrMenu.slideImage(id));
  }

  /** Текущая (draft) сессия общего заказа стола. */
  @Get('qr-session/:tableToken')
  session(@Param('tableToken') tableToken: string) {
    return this.qr.getSession(tableToken);
  }

  /** Уже отправленный QR-заказ с живыми статусами позиций. */
  @Get('qr-session/:tableToken/orders/:orderId')
  submittedOrder(
    @Param('tableToken') tableToken: string,
    @Param('orderId') orderId: string,
  ) {
    return this.qr.getSubmittedOrder(tableToken, orderId);
  }

  /** Вход гостя — создаёт/возвращает guestId и guestLabel. */
  @Post('qr-session/:tableToken/join')
  join(@Param('tableToken') tableToken: string, @Body() dto: JoinDto) {
    return this.qr.join(tableToken, dto.guestKey, dto.reopen ?? false);
  }

  /** Добавить позицию в общий заказ. */
  @Post('qr-session/:tableToken/items')
  addItem(@Param('tableToken') tableToken: string, @Body() dto: AddItemDto) {
    return this.qr.addItem(tableToken, dto);
  }

  /** Изменить количество своей позиции. */
  @Patch('qr-session/:tableToken/items/:itemId')
  updateItem(
    @Param('tableToken') tableToken: string,
    @Param('itemId') itemId: string,
    @Body() dto: UpdateItemDto,
  ) {
    return this.qr.updateItem(tableToken, itemId, dto);
  }

  /** Удалить свою позицию (guestKey — в query). */
  @Delete('qr-session/:tableToken/items/:itemId')
  removeItem(
    @Param('tableToken') tableToken: string,
    @Param('itemId') itemId: string,
    @Query('guestKey') guestKey: string,
  ) {
    return this.qr.removeItem(tableToken, itemId, guestKey);
  }

  /** Отправить общий заказ в POS. */
  @Post('qr-session/:tableToken/submit')
  submit(@Param('tableToken') tableToken: string, @Body() dto: SubmitDto) {
    return this.qr.submit(tableToken, dto.guestKey, { lat: dto.lat, lng: dto.lng }, dto.comment);
  }
}

function sendImage(res: Response, image: { buffer: Buffer; mime: string } | null) {
  if (!image) {
    res.status(404).end();
    return;
  }
  res.setHeader('Content-Type', image.mime);
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.end(image.buffer);
}
