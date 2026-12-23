import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { LoyaltyGuest, Prisma } from '@prisma/client';
import { openSecret, sealSecret } from '../../atlas/atlas-client';
import { visibleMenuDish } from '../../categories/menu-visibility';
import { PrismaService } from '../../prisma/prisma.service';
import { warehouseDateRange, warehouseDay } from '../../warehouse/report-range';
import { newCardNumber } from '../card-number';
import { cafeLogo, decodePicture, guestCafes, openCafes } from '../loyalty-cafe';
import { clientOfGuest, guestName, lockClient, moveBonuses } from '../loyalty-store';
import { tellGuest } from '../guest-push';
import type { AppleSignInDto, GuestDeviceDto, GuestHistoryDto, GuestNameDto, ReviewSignInDto } from './guest.dto';
import { GuestIdentity } from './guest-identity';
import { guestChannel, guestMenu, guestMenuPage, guestPromotions } from './guest-menu';
import { purchaseDetailsOf, purchaseOf, purchaseSelect } from './guest-purchases';
import { guestToken } from './guest-token';

const HISTORY_LIMIT = 1000;
/** Google's own ids are digits only, so no real account can be this one. */
const REVIEW_ID = 'store-review';
const isTaken = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
/** Whole som are shown as they are: a balance may be below zero after a return, but the guest owes nothing. */
const shown = (balance: Prisma.Decimal) => Math.max(0, Number(balance));

/** ordo + for the guest's phone. Every request is about the guest of the token and nobody else. */
@Injectable()
export class GuestService {
  constructor(private readonly db: PrismaService, private readonly identity: GuestIdentity) {}

  // ---- Вход ----

  async signInGoogle(idToken: string) {
    const { id: googleId, email } = await this.identity.google(idToken);
    const guest = await this.guestBy({ googleId }, { googleId, email });
    return { token: guestToken(guest.id) };
  }

  async signInApple(dto: AppleSignInDto) {
    const { id: appleId, email } = await this.identity.apple(dto.identityToken);
    const guest = await this.guestBy({ appleId }, { appleId, email, firstName: dto.firstName, lastName: dto.lastName });
    const refresh = dto.authorizationCode ? await this.identity.appleRefreshToken(dto.authorizationCode) : null;
    if (refresh) await this.db.loyaltyGuest.update({ where: { id: guest.id }, data: { appleRefreshToken: sealSecret(refresh) } });
    return { token: guestToken(guest.id) };
  }

  /** One guest for every check. Deleted during a check, it comes back empty at the next sign-in. */
  async signInReview({ login, password }: ReviewSignInDto) {
    this.identity.review(login, password);
    const guest = await this.guestBy({ googleId: REVIEW_ID }, { googleId: REVIEW_ID, firstName: 'Проверка', lastName: 'приложения' });
    return { token: guestToken(guest.id) };
  }

  /** By the id of the account and not by the mail: a mail changes hands. A new guest gets a card. */
  private async guestBy(where: { googleId: string } | { appleId: string }, data: Omit<Prisma.LoyaltyGuestCreateInput, 'cardNumber'>) {
    for (let attempt = 0; ; attempt += 1) {
      const known = await this.db.loyaltyGuest.findFirst({ where });
      if (known) return known;
      const cardNumber = newCardNumber();
      try {
        // A cafe may have written such a number on its own plastic card: the guest would then be taken for its client.
        if (await this.db.loyaltyClient.findFirst({ where: { cardNumber }, select: { id: true } })) continue;
        return await this.db.loyaltyGuest.create({ data: { ...data, cardNumber } });
      } catch (error) {
        // The number is taken, or the same phone has signed in twice at once.
        if (!isTaken(error) || attempt >= 5) throw error;
      }
    }
  }

  // ---- Карта и профиль ----

  private clients(guest: LoyaltyGuest) {
    return this.db.loyaltyClient.findMany({ where: { guestId: guest.id }, include: { group: true } });
  }

  async card(guest: LoyaltyGuest) {
    const [clients, open] = await Promise.all([
      this.clients(guest), this.db.loyaltySettings.findMany({ where: openCafes, select: { cafeId: true } }),
    ]);
    const ids = new Set(open.map(({ cafeId }) => cafeId));
    const balance = clients.filter((client) => client.joined && ids.has(client.cafeId)).reduce((sum, client) => sum + Math.round(shown(client.balance) * 100), 0) / 100;
    return { firstName: guest.firstName, lastName: guest.lastName, birthday: guest.birthday, balance, qr: guest.cardNumber,
      number: `${guest.cardNumber.slice(0, 4)} ${guest.cardNumber.slice(4)}` };
  }

  async rename(guest: LoyaltyGuest, { firstName, lastName, birthday }: GuestNameDto) {
    // A date that could be moved would be a birthday every week.
    if (birthday && guest.birthday && birthday !== guest.birthday) throw new ConflictException('Дата рождения уже указана');
    if (birthday && birthday > warehouseDay(new Date())) throw new BadRequestException('Дата рождения ещё не наступила');
    const born = birthday && !guest.birthday ? { birthday } : {};
    const name = guestName({ ...guest, firstName, lastName });
    await this.db.$transaction([
      this.db.loyaltyGuest.update({ where: { id: guest.id }, data: { firstName, lastName, ...born } }),
      this.db.loyaltyClient.updateMany({ where: { guestId: guest.id }, data: { name, ...born } }),
    ]);
  }

  /**
   * Deletes the guest. A cafe keeps its checks, as the law on accounts asks of it, but no longer whose they were: in the
   * list of clients nothing is left that would say it.
   */
  async remove(guest: LoyaltyGuest) {
    await this.db.$transaction(async (tx) => {
      const clients = await tx.loyaltyClient.findMany({ where: { guestId: guest.id }, select: { id: true, cafeId: true }, orderBy: { id: 'asc' } });
      for (const { id, cafeId } of clients) {
        const client = await lockClient(tx, cafeId, id);
        const balance = await moveBonuses(tx, client, [{ kind: 'manual', amount: client.balance.neg(), comment: 'Гость удалил аккаунт ordo +' }]);
        await tx.loyaltyClient.update({ where: { id }, data: { guestId: null, cardNumber: null, name: 'Удалённый гость', phone: null,
          birthday: null, comment: null, joined: false, balance, archivedAt: new Date() } });
      }
      await tx.loyaltyGuest.delete({ where: { id: guest.id } });
    });
    if (guest.appleRefreshToken) {
      try {
        await this.identity.revokeApple(openSecret(guest.appleRefreshToken));
      } catch { /* Ключ сервера сменился — отозвать уже нечем, аккаунт всё равно удалён. */ }
    }
  }

  // ---- Уведомления ----

  /** One phone — one guest: whoever has signed in on it last. */
  async setDevice(guest: LoyaltyGuest, { token, platform, language }: GuestDeviceDto) {
    const data = { guestId: guest.id, platform, language };
    await this.db.loyaltyDevice.upsert({ where: { token }, create: { ...data, token }, update: data });
  }

  async forgetDevice(guest: LoyaltyGuest, token: string) {
    await this.db.loyaltyDevice.deleteMany({ where: { token, guestId: guest.id } });
  }

  // ---- Рестораны ----

  private logo(base: string, cafe: { id: string; logoVersion: string | null }) {
    return cafe.logoVersion && `${base}/api/loyalty/restaurants/${cafe.id}/logo?v=${cafe.logoVersion}`;
  }

  async restaurants(guest: LoyaltyGuest, base: string) {
    const [cafes, clients, groups] = await Promise.all([
      guestCafes(this.db, openCafes), this.clients(guest),
      this.db.loyaltyGroup.findMany({ where: { archivedAt: null, isDefault: true } }),
    ]);
    const mine = new Map(clients.map((client) => [client.cafeId, client]));
    const forNewcomers = new Map(groups.map((group) => [group.cafeId, group]));
    return cafes.map((cafe) => {
      const client = mine.get(cafe.id), group = client?.group ?? forNewcomers.get(cafe.id);
      const percent = Number(group?.percent ?? 0), discount = group?.program === 'discount';
      return { id: cafe.id, name: cafe.name, logo: this.logo(base, cafe),
        cover: cafe.coverVersion && `${base}/api/loyalty/restaurants/${cafe.id}/cover?v=${cafe.coverVersion}`, address: cafe.address, lat: cafe.lat, lng: cafe.lng,
        cashbackPercent: discount ? 0 : percent, discountPercent: discount ? percent : 0,
        joined: client?.joined ?? false, balance: client ? shown(client.balance) : 0 };
    }).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  }

  private async openCafe(cafeId: string) {
    const [cafe] = await guestCafes(this.db, { ...openCafes, cafeId });
    if (!cafe) throw new NotFoundException('Ресторан не найден');
    return cafe;
  }

  async menu(cafeId: string, base: string) {
    await this.openCafe(cafeId);
    const channel = await guestChannel(this.db, cafeId), root = `${base}/api/loyalty/restaurants/${cafeId}`;
    const [page, promotions, categories] = await Promise.all([
      guestMenuPage(this.db, cafeId, channel),
      guestPromotions(this.db, cafeId),
      guestMenu(this.db, cafeId, channel, (id, version) => `${root}/dishes/${id}/photo?v=${version}`),
    ]);
    return { ...page, promotions, categories };
  }

  async cover(cafeId: string) {
    const cafe = await this.db.loyaltySettings.findFirst({ where: { ...openCafes, cafeId }, select: { coverData: true } });
    const picture = cafe?.coverData && decodePicture(cafe.coverData);
    if (!picture) throw new NotFoundException('Шапки нет');
    return picture;
  }

  async dishPhoto(cafeId: string, dishId: string) {
    const [open, dish] = await Promise.all([
      this.db.loyaltySettings.count({ where: { ...openCafes, cafeId } }),
      this.db.dish.findFirst({ where: { id: dishId, cafeId, ...visibleMenuDish }, select: { imageUrl: true } }),
    ]);
    const picture = open && dish?.imageUrl && decodePicture(dish.imageUrl);
    if (!picture) throw new NotFoundException('Фото нет');
    return picture;
  }

  /** The bonuses of a cafe the guest has left are kept for the case they come back. */
  async setJoined(guest: LoyaltyGuest, cafeId: string, joined: boolean) {
    if (!joined) {
      await this.db.loyaltyClient.updateMany({ where: { cafeId, guestId: guest.id }, data: { joined: false } });
      return;
    }
    await this.openCafe(cafeId);
    const { client, welcome } = await this.db.$transaction((tx) => clientOfGuest(tx, cafeId, guest, true));
    if (welcome) void tellGuest(this.db, { kind: 'welcome', clientId: client.id, amount: welcome });
  }

  async logoFile(cafeId: string) {
    const data = await cafeLogo(this.db, cafeId);
    const picture = data && decodePicture(data);
    if (!picture) throw new NotFoundException('Логотипа нет');
    return picture;
  }

  // ---- Покупки ----

  private async purchases(guest: LoyaltyGuest, base: string, where: Prisma.OrderWhereInput, take: number) {
    const clients = await this.db.loyaltyClient.findMany({ where: { guestId: guest.id }, select: { id: true, cafeId: true } });
    const ids = clients.map(({ id }) => id);
    if (!ids.length) return { ids, rows: [] };
    const orders = await this.db.order.findMany({
      where: { ...where, loyaltyClientId: { in: ids }, status: 'paid', closedAt: { not: null, ...(where.closedAt as Prisma.DateTimeNullableFilter) },
        // A check that was returned whole is no purchase.
        paymentStatus: { not: 'refunded' } },
      orderBy: [{ closedAt: 'desc' }, { id: 'desc' }], take, select: purchaseSelect,
    });
    const cafes = new Map((await guestCafes(this.db, { cafeId: { in: [...new Set(orders.flatMap(({ cafeId }) => cafeId ?? []))] } }))
      .map((cafe) => [cafe.id, { ...cafe, logo: this.logo(base, cafe) }]));
    return { ids, rows: orders.flatMap((order) => {
      const cafe = cafes.get(order.cafeId ?? '');
      return cafe ? [{ order, cafe }] : [];
    }) };
  }

  /** Whole Bishkek days, both included; without them — everything. */
  async history(guest: LoyaltyGuest, { from, to }: GuestHistoryDto, base: string) {
    if (from && to && from > to) throw new BadRequestException('Начало периода позже его конца');
    const range = from || to ? warehouseDateRange(from, to) : undefined;
    const { ids, rows } = await this.purchases(guest, base, { closedAt: range }, HISTORY_LIMIT);
    const hasEarlier = !!range?.gte && ids.length > 0 && !!await this.db.order.findFirst({
      where: { loyaltyClientId: { in: ids }, status: 'paid', paymentStatus: { not: 'refunded' }, closedAt: { lt: range.gte } }, select: { id: true },
    });
    return { items: rows.map(({ order, cafe }) => purchaseOf(order, cafe)), hasEarlier };
  }

  async purchase(guest: LoyaltyGuest, id: string, base: string) {
    const { rows: [row] } = await this.purchases(guest, base, { id }, 1);
    if (!row) throw new NotFoundException('Покупка не найдена');
    return purchaseDetailsOf(row.order, row.cafe);
  }

  async lastPurchase(guest: LoyaltyGuest, base: string) {
    const { rows: [row] } = await this.purchases(guest, base, {}, 1);
    return { purchase: row ? purchaseDetailsOf(row.order, row.cafe) : null };
  }
}
