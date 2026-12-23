import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { DishesService } from '../dishes/dishes.service';
import { CategoriesService } from '../categories/categories.service';
import { visibleMenuCategory, visibleMenuDish } from '../categories/menu-visibility';
import { OrdersService } from '../orders/orders.service';
import { round2, unitPricing } from '../orders/order.helpers';
import { EventsGateway } from '../realtime/events.gateway';
import { SERVER_EVENTS } from '../realtime/events';
import { setCafeId } from '../tenant/tenant-context';
import { assertCafeActive } from '../platform/cafe-status';
import { QrMenuService } from './qr-menu.service';
import type { AddItemDto, UpdateItemDto } from './dto';
import type { QrReviewDto } from './qr-menu.dto';

const sessionInclude = {
  guests: { orderBy: { createdAt: 'asc' as const } },
  items: {
    orderBy: { createdAt: 'asc' as const },
    include: { dish: { select: { discountType: true, discountValue: true } } },
  },
} satisfies Prisma.QrTableSessionInclude;

type SessionWithRelations = Prisma.QrTableSessionGetPayload<{ include: typeof sessionInclude }>;
const QR_ACTIVE_GUEST_TTL_MS = 2 * 60 * 1000;
/** Допуск к радиусу на погрешность GPS (особенно в помещении). */
const QR_GEO_BUFFER_M = 50;

/**
 * Публичное QR-меню стола: общий заказ, который гости наполняют со своих телефонов.
 * Без авторизации — гость идентифицируется секретом guestKey (localStorage).
 * Realtime для гостей одного стола идёт в комнату qr-table:{tableId}.
 */
@Injectable()
export class QrService {
  constructor(
    private prisma: PrismaService,
    private settings: SettingsService,
    private dishes: DishesService,
    private categories: CategoriesService,
    private orders: OrdersService,
    private events: EventsGateway,
    private qrMenu: QrMenuService,
  ) {}

  /** Стол по неугадываемому токену из QR-ссылки. */
  private async resolveTable(tableToken: string) {
    const table = await this.prisma.table.findUnique({
      where: { qrToken: tableToken },
      select: { id: true, number: true, isActive: true, cafeId: true, hall: { select: { name: true } } },
    });
    if (!table || !table.isActive) {
      throw new NotFoundException('Стол не найден или недоступен');
    }
    // Кафе приостановлено — QR-меню недоступно гостям.
    await assertCafeActive(this.prisma, table.cafeId);
    // QR-меню без логина: кафе берём из стола → дальнейшие запросы скоупятся по нему.
    setCafeId(table.cafeId);
    // Приложение «QR-меню» не подключено — коды столов меню не открывают.
    if (table.cafeId && !(await this.qrMenu.isConnected(table.cafeId))) {
      throw new NotFoundException('QR-меню не подключено');
    }
    return table;
  }

  /** Меню для гостя: реквизиты заведения, стол, категории и блюда. */
  async getMenu(tableToken: string) {
    const table = await this.resolveTable(tableToken);
    const [settings, geo, categories, dishes] = await Promise.all([
      this.settings.getPublic(),
      this.settings.getQrGeoConfig(),
      this.categories.findAll(),
      this.dishes.findAll({}),
    ]);
    // Оформление из кабинета «QR-меню» и то, что владелец оставил видимым гостю.
    const [view, shown] = await Promise.all([
      this.qrMenu.guestView(table.cafeId, settings.cafeName),
      this.qrMenu.applyToMenu(categories, dishes),
    ]);
    return {
      cafe: {
        name: settings.cafeName,
        address: view.info.address ?? '',
        phone: view.info.phone ?? '',
      },
      table: { id: table.id, number: table.number, hall: table.hall?.name ?? null },
      // Нужна ли гостю отправка координат и в каком радиусе (без раскрытия координат кафе).
      geo: { required: geo.enabled, radius: geo.radius },
      ...view,
      categories: shown.categories,
      dishes: shown.dishes,
    };
  }

  /** Открытие меню гостем — для статистики кабинета. */
  async recordVisit(tableToken: string, guestKey?: string) {
    const table = await this.resolveTable(tableToken);
    return this.qrMenu.recordVisit(table.cafeId, table.id, guestKey);
  }

  /** Оценка заведения и отзывы гостей — экран «Отзывы» в меню стола. */
  async getReviews(tableToken: string) {
    const table = await this.resolveTable(tableToken);
    return this.qrMenu.guestReviews(table.cafeId);
  }

  /** Отзыв гостя со страницы меню. */
  async addReview(tableToken: string, dto: QrReviewDto) {
    const table = await this.resolveTable(tableToken);
    return this.qrMenu.addReview(table, dto);
  }

  /** Активная (draft) сессия стола с гостями и позициями — или null, если её нет. */
  async getSession(tableToken: string) {
    const table = await this.resolveTable(tableToken);
    let session = await this.prisma.qrTableSession.findFirst({
      where: { tableId: table.id, status: 'draft', submittedOrderId: null },
      orderBy: { createdAt: 'desc' },
      include: sessionInclude,
    });
    if (session && (await this.closeDraftIfAlreadySubmitted(session))) {
      session = null;
    } else if (session) {
      await this.pruneStaleGuests(session.id);
      session = await this.prisma.qrTableSession.findUnique({
        where: { id: session.id },
        include: sessionInclude,
      });
    }
    // Нет активного draft, но последний визит закрыт официантом → показываем гостю
    // экран «Заказ завершён» вместо пустого меню (заказывать нельзя до нового визита).
    if (!session && (await this.isVisitClosed(table.id))) {
      return { ...(await this.serializeSession(table, null)), status: 'closed' as const };
    }
    return this.serializeSession(table, session);
  }

  /** Уже отправленный QR-заказ: нужен гостю для live-статусов отдельных блюд. */
  async getSubmittedOrder(tableToken: string, orderId: string) {
    const table = await this.resolveTable(tableToken);
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, tableId: table.id, source: 'qr' },
      include: {
        items: {
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            dishId: true,
            dishVariantId: true,
            dishNameSnapshot: true,
            dishVariantNameSnapshot: true,
            priceSnapshot: true,
            quantity: true,
            finalPrice: true,
            status: true,
          },
        },
      },
    });
    if (!order) throw new NotFoundException('QR-заказ не найден');

    return {
      orderId: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      totalAmount: String(order.finalAmount),
      itemCount: order.items.reduce((sum, item) => sum + item.quantity, 0),
      items: order.items.map((item) => ({
        id: item.id,
        dishId: item.dishId,
        variantId: item.dishVariantId,
        name: item.dishNameSnapshot,
        variantName: item.dishVariantNameSnapshot,
        quantity: item.quantity,
        price: String(item.priceSnapshot),
        lineTotal: String(item.finalPrice),
        status: item.status,
      })),
    };
  }

  /** Вход гостя: создаёт/возвращает сессию и гостя (Гость N).
   *  Если визит закрыт официантом — вход не открывает новый заказ сам по себе:
   *  возвращаем status='closed'. Новый круг начинается только явной кнопкой (reopen). */
  async join(tableToken: string, guestKey?: string, reopen = false) {
    const table = await this.resolveTable(tableToken);
    const ensured = await this.ensureSessionGuest(table.id, guestKey, { reopen });
    if (!ensured) {
      return { status: 'closed' as const, tableId: table.id };
    }
    const { session, guest, key } = ensured;

    this.events.emitToQrTable(table.id, SERVER_EVENTS.QR_GUEST_JOINED, {
      tableId: table.id,
      guestId: guest.id,
      guestLabel: guest.guestLabel,
    });

    return {
      status: 'draft' as const,
      sessionId: session.id,
      guestId: guest.id,
      guestKey: key,
      guestLabel: guest.guestLabel,
      tableId: table.id,
    };
  }

  /** Гость добавляет позицию в общий заказ.
   *  Если прошлый заказ уже отправлен (нет draft-сессии) — начинаем новый круг:
   *  создаём свежую draft-сессию и заново привязываем гостя по его guestKey. */
  async addItem(tableToken: string, dto: AddItemDto) {
    const table = await this.resolveTable(tableToken);
    await this.assertWithinGeofence(dto.lat, dto.lng);
    const ensured = await this.ensureSessionGuest(table.id, dto.guestKey);
    if (!ensured) {
      throw new BadRequestException('Заказ по этому столу завершён. Начните новый заказ.');
    }
    const { session, guest } = ensured;

    const dish = await this.prisma.dish.findFirst({
      // Скрытое в кабинете «QR-меню» блюдо гость заказать не может.
      where: { id: dto.dishId, ...visibleMenuDish, qrVisible: true, category: { ...visibleMenuCategory, qrVisible: true } },
      select: { id: true, name: true, price: true, _count: { select: { variants: true } } },
    });
    if (!dish) throw new NotFoundException('Блюдо не найдено');

    let variantName: string | null = null;
    let price = dish.price;
    if (dto.variantId) {
      const variant = await this.prisma.dishVariant.findFirst({
        where: { id: dto.variantId, dishId: dish.id },
        select: { name: true, price: true },
      });
      if (!variant) throw new NotFoundException('Вариант блюда не найден');
      variantName = variant.name;
      price = variant.price;
    } else if (dish._count.variants > 0) {
      // Блюдо с вариантами нельзя добавить без выбора варианта (модалка это требует).
      throw new BadRequestException(`Выберите вариант блюда «${dish.name}»`);
    }

    await this.prisma.qrSessionItem.create({
      data: {
        sessionId: session.id,
        guestId: guest.id,
        dishId: dish.id,
        variantId: dto.variantId ?? null,
        quantity: dto.quantity,
        snapshotName: dish.name,
        variantName,
        snapshotPrice: price,
        comment: dto.comment ?? null,
      },
    });

    return this.emitAndReturn(table, SERVER_EVENTS.QR_ITEM_ADDED);
  }

  /** Гость меняет количество своей позиции. */
  async updateItem(tableToken: string, itemId: string, dto: UpdateItemDto) {
    const table = await this.resolveTable(tableToken);
    const { guest } = await this.requireGuest(table.id, dto.guestKey);
    const item = await this.requireOwnItem(itemId, guest.id);

    await this.prisma.qrSessionItem.update({
      where: { id: item.id },
      data: { quantity: dto.quantity ?? item.quantity },
    });

    return this.emitAndReturn(table, SERVER_EVENTS.QR_ITEM_UPDATED);
  }

  /** Гость удаляет свою позицию. */
  async removeItem(tableToken: string, itemId: string, guestKey: string) {
    const table = await this.resolveTable(tableToken);
    const { guest } = await this.requireGuest(table.id, guestKey);
    const item = await this.requireOwnItem(itemId, guest.id);

    await this.prisma.qrSessionItem.delete({ where: { id: item.id } });

    return this.emitAndReturn(table, SERVER_EVENTS.QR_ITEM_REMOVED);
  }

  /** Отправка общего заказа стола в POS (создаёт реальный заказ source=qr). */
  async submit(tableToken: string, guestKey: string, coords?: { lat?: number; lng?: number }, comment?: string) {
    const table = await this.resolveTable(tableToken);
    await this.assertWithinGeofence(coords?.lat, coords?.lng);
    const { session } = await this.requireGuest(table.id, guestKey);

    const full = await this.prisma.qrTableSession.findUniqueOrThrow({
      where: { id: session.id },
      include: sessionInclude,
    });
    await this.pruneStaleGuests(full.id);
    const activeGuestIds = new Set(full.guests.filter((g) => this.isActiveGuest(g)).map((g) => g.id));
    const orderable = full.items.filter((i) => !!i.dishId && activeGuestIds.has(i.guestId));
    if (orderable.length === 0) {
      throw new BadRequestException('Общий заказ пуст');
    }

    const items = orderable.map((i) => {
      return {
        dishId: i.dishId as string,
        variantId: i.variantId ?? undefined,
        quantity: i.quantity,
        comment: i.comment ?? undefined,
      };
    });

    const idempotencyKey = `qr:${session.id}`;
    const order = await this.orders.createFromQr({
      tableId: table.id,
      items,
      comment: comment?.trim() || undefined,
      idempotencyKey,
    });

    await this.markSubmittedSession(session.id, order.id);

    this.events.emitToQrTable(table.id, SERVER_EVENTS.QR_ORDER_SUBMITTED, {
      tableId: table.id,
      sessionId: session.id,
      orderId: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
    });

    return {
      orderId: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      tableNumber: table.number,
    };
  }

  // ---- helpers ----

  /**
   * Активный draft стола или null, если визит закрыт официантом (и reopen не задан).
   * После submit (статус submitted) автоматически открывается новый круг — стол ещё занят.
   * После close (официант закрыл стол) новый круг создаётся ТОЛЬКО по явному reopen.
   */
  private async getOrCreateDraftSession(tableId: string, opts?: { reopen?: boolean }) {
    const existing = await this.prisma.qrTableSession.findFirst({
      where: { tableId, status: 'draft' },
      orderBy: { createdAt: 'desc' },
    });
    if (existing) {
      if (await this.closeDraftIfAlreadySubmitted(existing)) {
        return this.prisma.qrTableSession.create({ data: { tableId, status: 'draft' } });
      }
      return existing;
    }
    // Активного draft нет: либо стол ещё «живой» (предыдущий круг отправлен) → новый круг,
    // либо визит закрыт официантом → без явного reopen новый заказ не открываем.
    if (!opts?.reopen && (await this.isVisitClosed(tableId))) {
      return null;
    }
    return this.prisma.qrTableSession.create({ data: { tableId, status: 'draft' } });
  }

  /**
   * Опциональная гео-проверка: если владелец включил её и задал координаты кафе,
   * заказ блокируется, когда гость дальше радиуса + буфер на погрешность GPS.
   * Если координаты гостя отсутствуют (отказал в доступе / нет геолокации) —
   * не блокируем: это «мягкий» дополнительный барьер поверх привязки к столу.
   */
  private async assertWithinGeofence(lat?: number, lng?: number) {
    const geo = await this.settings.getQrGeoConfig();
    if (!geo.enabled || geo.lat == null || geo.lng == null) return;
    if (lat == null || lng == null) return; // нет координат гостя — мягкий пропуск
    const distance = haversineMeters(lat, lng, geo.lat, geo.lng);
    if (distance > geo.radius + QR_GEO_BUFFER_M) {
      throw new BadRequestException(
        'Заказ доступен только рядом с кафе. Похоже, вы слишком далеко.',
      );
    }
  }

  /** Последний визит стола закрыт официантом (нет более свежей активной сессии). */
  private async isVisitClosed(tableId: string) {
    const latest = await this.prisma.qrTableSession.findFirst({
      where: { tableId },
      orderBy: { createdAt: 'desc' },
      select: { status: true },
    });
    return latest?.status === 'closed';
  }

  private async submittedOrderIdForSession(sessionId: string) {
    const order = await this.prisma.order.findUnique({
      where: { idempotencyKey: `qr:${sessionId}` },
      select: { id: true },
    });
    return order?.id ?? null;
  }

  private activeGuestCutoff() {
    return new Date(Date.now() - QR_ACTIVE_GUEST_TTL_MS);
  }

  private isActiveGuest(guest: { isOnline: boolean; lastSeenAt: Date }) {
    return guest.isOnline && guest.lastSeenAt >= this.activeGuestCutoff();
  }

  private async pruneStaleGuests(sessionId: string) {
    await this.prisma.qrGuest.updateMany({
      where: {
        sessionId,
        isOnline: true,
        lastSeenAt: { lt: this.activeGuestCutoff() },
      },
      data: { isOnline: false },
    });
  }

  private async closeDraftIfAlreadySubmitted(session: { id: string; submittedOrderId: string | null }) {
    const submittedOrderId = session.submittedOrderId ?? (await this.submittedOrderIdForSession(session.id));
    if (!submittedOrderId) return false;
    await this.markSubmittedSession(session.id, submittedOrderId);
    return true;
  }

  private async markSubmittedSession(sessionId: string, orderId: string) {
    try {
      await this.prisma.qrTableSession.update({
        where: { id: sessionId },
        data: { status: 'submitted', submittedOrderId: orderId },
      });
    } catch (err) {
      if (!this.isUniqueConstraintError(err)) throw err;
      // Идемпотентный повтор: заказ уже может быть привязан к этой же сессии.
      const linked = await this.prisma.qrTableSession.findFirst({
        where: { id: sessionId, submittedOrderId: orderId },
      });
      if (linked) {
        if (linked.status !== 'submitted') {
          await this.prisma.qrTableSession.update({
            where: { id: sessionId },
            data: { status: 'submitted' },
          });
        }
        return;
      }
      throw err;
    }
  }

  /**
   * Гарантирует активную draft-сессию стола и гостя в ней (создаёт при необходимости).
   * Общая логика входа и добавления позиции: позволяет начать новый круг заказа
   * после того, как предыдущий общий заказ уже отправлен.
   */
  private async ensureSessionGuest(tableId: string, guestKey?: string, opts?: { reopen?: boolean }) {
    const session = await this.getOrCreateDraftSession(tableId, opts);
    if (!session) return null; // визит закрыт официантом
    const key = guestKey?.trim() || randomUUID();
    let guest = await this.prisma.qrGuest.findUnique({
      where: { sessionId_guestKey: { sessionId: session.id, guestKey: key } },
    });
    if (!guest) {
      const count = await this.prisma.qrGuest.count({ where: { sessionId: session.id } });
      guest = await this.prisma.qrGuest.create({
        data: {
          sessionId: session.id,
          guestKey: key,
          guestLabel: `Гость ${count + 1}`,
          isOnline: true,
        },
      });
    } else {
      guest = await this.prisma.qrGuest.update({
        where: { id: guest.id },
        data: { isOnline: true, lastSeenAt: new Date() },
      });
    }
    return { session, guest, key };
  }

  /** Находит активную сессию и гостя по guestKey; иначе — ошибка. */
  private async requireGuest(tableId: string, guestKey: string) {
    const session = await this.prisma.qrTableSession.findFirst({
      where: { tableId, status: 'draft' },
      orderBy: { createdAt: 'desc' },
    });
    if (!session) throw new BadRequestException('Сессия заказа не найдена. Откройте меню заново.');
    if (await this.closeDraftIfAlreadySubmitted(session)) {
      throw new BadRequestException('Предыдущий заказ уже отправлен. Откройте меню заново.');
    }
    await this.pruneStaleGuests(session.id);
    const guest = await this.prisma.qrGuest.findUnique({
      where: { sessionId_guestKey: { sessionId: session.id, guestKey } },
    });
    if (!guest) throw new ForbiddenException('Гость не найден в этой сессии');
    return { session, guest };
  }

  /** Позиция должна принадлежать гостю — иначе нельзя редактировать. */
  private async requireOwnItem(itemId: string, guestId: string) {
    const item = await this.prisma.qrSessionItem.findUnique({ where: { id: itemId } });
    if (!item) throw new NotFoundException('Позиция не найдена');
    if (item.guestId !== guestId) {
      throw new ForbiddenException('Можно изменять только свои позиции');
    }
    return item;
  }

  /** Перечитывает сессию, шлёт realtime и возвращает сериализованный заказ. */
  private async emitAndReturn(
    table: { id: string; number: number; hall: { name: string } | null },
    event: string,
  ) {
    const session = await this.prisma.qrTableSession.findFirst({
      where: { tableId: table.id, status: 'draft', submittedOrderId: null },
      orderBy: { createdAt: 'desc' },
      include: sessionInclude,
    });
    const payload = await this.serializeSession(table, session);
    this.events.emitToQrTable(table.id, event, { tableId: table.id });
    this.events.emitToQrTable(table.id, SERVER_EVENTS.QR_CART_UPDATED, payload);
    return payload;
  }

  private async serializeSession(
    table: { id: string; number: number; hall: { name: string } | null },
    session: SessionWithRelations | null,
  ) {
    if (!session) {
      return {
        sessionId: null,
        status: 'draft',
        table: { id: table.id, number: table.number, hall: table.hall?.name ?? null },
        guests: [],
        items: [],
        itemCount: 0,
        activeGuestCount: 0,
        totalAmount: '0',
        submittedOrderId: null,
      };
    }

    const activeGuestIds = new Set(session.guests.filter((g) => this.isActiveGuest(g)).map((g) => g.id));
    const visibleGuests = session.guests.filter((g) => activeGuestIds.has(g.id));
    const labelById = new Map(visibleGuests.map((g) => [g.id, g.guestLabel]));
    const visibleItems = session.items.filter((item) => activeGuestIds.has(item.guestId));
    const settings = visibleItems.length > 0 ? await this.prisma.settings.findFirst({
      select: { roundOrderTotal: true },
    }) : null;
    const rounding = settings?.roundOrderTotal ?? false;
    let total = 0;
    let count = 0;
    const items = visibleItems.map((i) => {
      // Скидка блюда применяется всегда — так же считает заказ при отправке в POS.
      const price = i.dish
        ? unitPricing(i.snapshotPrice, i.dish.discountType, i.dish.discountValue).unitFinal
        : Number(i.snapshotPrice);
      const lineTotal = round2(price * i.quantity);
      total += lineTotal;
      count += i.quantity;
      return {
        id: i.id,
        guestId: i.guestId,
        guestLabel: labelById.get(i.guestId) ?? 'Гость',
        dishId: i.dishId,
        variantId: i.variantId,
        name: i.snapshotName,
        variantName: i.variantName,
        quantity: i.quantity,
        price: String(price),
        lineTotal: String(lineTotal),
        comment: i.comment,
      };
    });

    const beforeRounding = round2(total);
    const payable = rounding ? Math.floor(beforeRounding) : beforeRounding;

    return {
      sessionId: session.id,
      status: session.status,
      table: { id: table.id, number: table.number, hall: table.hall?.name ?? null },
      guests: visibleGuests.map((g) => ({
        id: g.id,
        guestLabel: g.guestLabel,
        isOnline: g.isOnline,
      })),
      items,
      itemCount: count,
      activeGuestCount: visibleGuests.length,
      totalAmount: String(payable),
      ...(rounding && {
        rounding: { serviceCharge: 0, amount: round2(beforeRounding - payable) },
      }),
      submittedOrderId: session.submittedOrderId,
    };
  }

  private isUniqueConstraintError(err: unknown) {
    return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
  }
}

/** Расстояние между двумя точками на земле в метрах (формула гаверсинуса). */
function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6_371_000; // радиус Земли, м
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}
