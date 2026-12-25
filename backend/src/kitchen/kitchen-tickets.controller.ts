import { Body, Controller, HttpCode, Param, Post } from '@nestjs/common';
import { Role } from '@prisma/client';
import { ArrayMaxSize, IsArray, IsString, MaxLength } from 'class-validator';
import { CurrentUser, type AuthUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { assertOwnerOperation } from '../common/permissions';
import { assertReceiptPrintOperator } from '../receipt-prints/receipt-print-access';
import { KitchenTicketsService } from './kitchen-tickets.service';

class TakeTicketsDto {
  /** Станции, для которых на этом компьютере выбран принтер. */
  @IsArray() @ArrayMaxSize(50) @IsString({ each: true }) @MaxLength(120, { each: true })
  stations!: string[];
}

/** Бегунки забирает та же программа, что печатает чеки, под тем же сотрудником. */
@Controller('kitchen-tickets')
@Roles(Role.ADMIN, Role.OWNER, Role.WAITER)
export class KitchenTicketsController {
  constructor(private readonly tickets: KitchenTicketsService) {}

  /** Что пора напечатать: программа спрашивает каждые несколько секунд. */
  @Post('take')
  @HttpCode(200)
  take(@CurrentUser() user: AuthUser, @Body() dto: TakeTicketsDto) {
    this.assertOperator(user);
    return this.tickets.take(user, dto.stations);
  }

  /** Бегунок вышел из принтера. Без этого он будет выдан ещё раз с пометкой «ПОВТОР». */
  @Post(':id/printed')
  @HttpCode(200)
  printed(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    this.assertOperator(user);
    return this.tickets.printed(user, id);
  }

  /** «Повторить бегунок» на кассе. */
  @Post('orders/:orderId/repeat')
  @HttpCode(200)
  repeat(@CurrentUser() user: AuthUser, @Param('orderId') orderId: string) {
    return this.tickets.repeat(user, orderId);
  }

  private assertOperator(user: AuthUser) {
    assertOwnerOperation(user, 'printRequests');
    assertReceiptPrintOperator(user, true);
  }
}
