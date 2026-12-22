import { Body, Controller, ForbiddenException, Get, HttpCode, NotFoundException, Post, Query } from '@nestjs/common';
import { LoyaltyClient, LoyaltyGroup, Role } from '@prisma/client';
import { AuthUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { warehouseDay } from '../warehouse/report-range';
import { cardDigits, isOrdoCard } from './card-number';
import { tellGuest } from './guest-push';
import { LoyaltyIdentifyDto } from './loyalty.dto';
import { clientOfGuest, connectedLoyalty } from './loyalty-store';
import { phoneSearch } from './phone';

const FOUND = 20;

/** Клиент на экране оплаты. Телефон — только последние цифры: кассиру хватает, чтобы узнать гостя. */
function tillView(client: LoyaltyClient & { group: LoyaltyGroup }) {
  return {
    id: client.id, name: client.name, cardNumber: client.cardNumber, phoneEnd: client.phone?.slice(-4) ?? null,
    fromApp: !!client.guestId, group: client.group.name, program: client.group.program, percent: Number(client.group.percent),
    balance: Math.max(0, Number(client.balance)), birthdayToday: client.birthday?.slice(5) === warehouseDay(new Date()).slice(5),
  };
}

/** ordo + на кассе: найти гостя по карте из приложения, номеру, телефону или имени. */
@Controller('loyalty-till')
@Roles(Role.WAITER, Role.ADMIN, Role.OWNER)
export class LoyaltyTillController {
  constructor(private readonly db: PrismaService, private readonly settings: SettingsService) {}

  private async cafe(user: AuthUser) {
    if (!user.cafeId) throw new ForbiddenException('Не выбрано заведение');
    if (user.role === Role.WAITER && !user.permissions.actions.acceptOrderPayments) {
      throw new ForbiddenException('Для вашей должности отключён приём оплаты');
    }
    await this.settings.assertMayTakePayment(user);
    await connectedLoyalty(this.db, user.cafeId);
    return user.cafeId;
  }

  @Get('clients')
  async search(@CurrentUser() user: AuthUser, @Query('q') q = '') {
    const cafeId = await this.cafe(user);
    const text = String(q).trim().slice(0, 60);
    if (text.length < 2) return [];
    const digits = cardDigits(text).replace(/^\+/, '');
    const numeric = /^\d{2,}$/.test(digits);
    const clients = await this.db.loyaltyClient.findMany({
      where: { cafeId, archivedAt: null, OR: [
        { name: { contains: text, mode: 'insensitive' } },
        ...(numeric ? [{ cardNumber: { startsWith: digits } }, { phone: { contains: phoneSearch(digits) || digits } }] : []),
      ] },
      include: { group: true }, orderBy: [{ lastVisitAt: { sort: 'desc', nulls: 'last' } }, { name: 'asc' }], take: FOUND,
    });
    return clients.map(tillView);
  }

  /** QR из приложения или номер под ним. Гость, который здесь впервые, становится клиентом кафе. */
  @Post('identify')
  @HttpCode(200)
  async identify(@CurrentUser() user: AuthUser, @Body() dto: LoyaltyIdentifyDto) {
    const cafeId = await this.cafe(user);
    const code = cardDigits(dto.code);
    const guest = isOrdoCard(code) ? await this.db.loyaltyGuest.findUnique({ where: { cardNumber: code } }) : null;
    const met = guest && await this.db.$transaction((tx) => clientOfGuest(tx, cafeId, guest, true));
    if (met?.welcome) void tellGuest(this.db, { kind: 'welcome', clientId: met.client.id, amount: met.welcome });
    const id = met ? met.client.id
      : (await this.db.loyaltyClient.findFirst({ where: { cafeId, cardNumber: code, archivedAt: null }, select: { id: true } }))?.id;
    if (!id) throw new NotFoundException('Карта не найдена. Проверьте номер под QR-кодом гостя');
    return tillView(await this.db.loyaltyClient.findUniqueOrThrow({ where: { id }, include: { group: true } }));
  }
}
