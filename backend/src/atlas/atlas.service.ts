import {
  BadGatewayException, BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, Logger,
  NotFoundException, OnModuleDestroy, OnModuleInit,
} from '@nestjs/common';
import { AtlasLink, AtlasOrder, OrderStatus, Prisma, Role } from '@prisma/client';
import { AuditAction, AuditEntity } from '../audit/audit.constants';
import { AuditActor, AuditService } from '../audit/audit.service';
import { CreateOrderItemDto } from '../orders/dto/create-order.dto';
import { OrdersService } from '../orders/orders.service';
import { atlasExternalPayment } from '../orders/external-payment';
import type { PaymentActor } from '../payments/payment-taker';
import { PrismaService } from '../prisma/prisma.service';
import { EventsGateway } from '../realtime/events.gateway';
import { SERVER_EVENTS } from '../realtime/events';
import { loadCafeProfile } from '../settings/cafe-profile';
import { runWithTenant } from '../tenant/tenant-context';
import {
  AtlasApiError, AtlasClient, AtlasOrderPayload, AtlasRestaurant, AtlasStatus, atlasApiUrls, openSecret, publicApiUrl, sealSecret,
} from './atlas-client';
import { buildAtlasMenu, ModifierCache } from './atlas-menu';
import { AtlasProfile, atlasProfile, PROFILE_FIELDS, profileChanges } from './atlas-profile';

const SOURCE_NAME = 'Atlas';
const ACTIVE: AtlasStatus[] = ['PLACED', 'CONFIRMED', 'PREPARING', 'READY', 'DELIVERING'];
const COOKING: AtlasStatus[] = ['CONFIRMED', 'PREPARING'];
/** Заказ EDU POS приготовлен: кухня отметила готовность или его уже выдали и оплатили. */
const KITCHEN_DONE: OrderStatus[] = [OrderStatus.ready, OrderStatus.picked_up, OrderStatus.served, OrderStatus.waiting_payment, OrderStatus.paid];
const KITCHEN_DEAD: OrderStatus[] = [OrderStatus.rejected, OrderStatus.cancelled];

const CYCLE_MS = 3_000;
const ORDERS_EVERY_MS = 6_000;
const MENU_EVERY_MS = 60_000;
const MENU_DEBOUNCE_MS = 3_000;
/** Пауза после сбоя связи с Atlas и после отказа по ключу — вместо опроса каждые несколько секунд. */
const FAILED_RETRY_MS = 20_000;
const KEY_REJECTED_RETRY_MS = 5 * 60_000;
/** Больше заказов Atlas за один запрос не отдаёт: при полной ленте по ней нельзя судить, чего в ней нет. */
const FEED_LIMIT = 300;
const MODIFIERS_TTL_MS = 10 * 60_000;
const LINKS_TTL_MS = 15_000;
const CAFES_IN_PARALLEL = 4;
const DAY_MS = 86_400_000;
/** Сколько после выполнения в Atlas заказ ещё ждёт закрытия на кассе (касса была недоступна, сбой). */
const CLOSE_WINDOW_MS = 3 * DAY_MS;
/** Сутки заведения считаются по Бишкеку (UTC+6), как в кабинете кафе Atlas. */
const TZ_OFFSET_MS = 6 * 3_600_000;

type Period = 'day' | 'week' | 'month' | 'all';
type LinkRow = Pick<AtlasLink, 'id' | 'cafeId' | 'apiUrl' | 'keyCipher' | 'restaurantId' | 'orderSourceId' | 'autoAccept' | 'defaultPrepMinutes' | 'menuHash' | 'menuError' | 'ordersError' | 'ordersSyncedAt' | 'connectedAt'>;

function atlasMessage(error: unknown) {
  if (error instanceof AtlasApiError) return error.message;
  if (error instanceof HttpException) {
    const response = error.getResponse();
    const message = typeof response === 'string' ? response : (response as { message?: unknown }).message;
    return Array.isArray(message) ? message.join('. ') : typeof message === 'string' ? message : error.message;
  }
  return error instanceof Error ? error.message : 'Неизвестная ошибка';
}

/** Ошибку Atlas показываем менеджеру как есть, с подходящим кодом ответа. */
function rethrowAtlas(error: unknown): never {
  if (!(error instanceof AtlasApiError)) throw error;
  if (error.status === 401 || error.status === 403) {
    throw new ForbiddenException('Atlas не принял ключ кафе. Подключите приложение заново с новым ключом');
  }
  if (error.status === 409) throw new ConflictException(error.message);
  if (error.status >= 400 && error.status < 500) throw new BadRequestException(error.message);
  throw new BadGatewayException(error.message);
}

/** Atlas не узнал ключ кафе: его отозвали или заменили. */
function keyRejected(error: unknown) {
  return error instanceof AtlasApiError && [401, 403].includes(error.status);
}

function payloadOf(row: Pick<AtlasOrder, 'payload'>) {
  return row.payload as unknown as AtlasOrderPayload;
}

@Injectable()
export class AtlasService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AtlasService.name);
  private timer?: NodeJS.Timeout;
  private cycling = false;
  private links: { at: number; rows: LinkRow[] } | null = null;
  /** Когда меню кафе пора проверить снова (после изменения меню, склада или заказа). */
  private readonly menuDue = new Map<string, number>();
  private readonly menuCheckedAt = new Map<string, number>();
  private readonly ordersCheckedAt = new Map<string, number>();
  /** Кафе, заказы которых надо сверить без ожидания: кухня сменила статус. */
  private readonly ordersKick = new Set<string>();
  /** До какого времени заведение не опрашивается: Atlas недоступен или не принял ключ. */
  private readonly pausedUntil = new Map<string, number>();
  private readonly modifiers = new Map<string, { at: number; byDish: ModifierCache }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly orders: OrdersService,
    private readonly events: EventsGateway,
    private readonly audit: AuditService,
  ) {}

  onModuleInit() {
    this.events.observe((event, cafeId) => this.onCafeEvent(event, cafeId));
    if (process.env.NODE_ENV === 'test' || process.env.ATLAS_SYNC === 'off') return;
    this.timer = setInterval(() => void this.cycle(), CYCLE_MS);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  // ---- Состояние и подключение ----

  async status(cafeId: string) {
    const [link, newOrders] = await Promise.all([
      this.prisma.atlasLink.findUnique({ where: { cafeId } }),
      this.prisma.atlasOrder.count({ where: { cafeId, status: 'PLACED' } }),
    ]);
    if (!link) return { connected: false as const, newOrders: 0 };
    return {
      connected: true as const,
      restaurant: { id: link.restaurantId, name: link.restaurantName },
      keyPrefix: link.keyPrefix,
      autoAccept: link.autoAccept,
      defaultPrepMinutes: link.defaultPrepMinutes,
      menu: { syncedAt: link.menuSyncedAt, error: link.menuError, stats: link.menuStats },
      orders: { syncedAt: link.ordersSyncedAt, error: link.ordersError },
      connectedAt: link.connectedAt,
      newOrders,
    };
  }

  /** Подключение по ключу из кабинета кафе Atlas: проверяем ключ, заводим источник заказов, отправляем меню. */
  async connect(cafeId: string, rawKey: string, actor: AuditActor) {
    const key = rawKey.trim();
    if (await this.prisma.atlasLink.findUnique({ where: { cafeId }, select: { id: true } })) {
      throw new ConflictException('Atlas уже подключён. Чтобы сменить кафе, сначала отключите приложение');
    }
    const settings = await this.prisma.settings.findFirst({ where: { cafeId }, select: { cafeName: true } });
    const { apiUrl, restaurant } = await this.findServer(key, settings?.cafeName ?? 'EDU POS');
    const source = await this.ensureOrderSource(cafeId);
    try {
      await this.prisma.atlasLink.create({
        data: {
          cafeId, apiUrl, keyCipher: sealSecret(key), keyPrefix: key.slice(0, 12),
          restaurantId: restaurant.id, restaurantName: restaurant.name, orderSourceId: source.id,
          defaultPrepMinutes: Math.min(240, Math.max(1, restaurant.prepMinutes || 20)),
        },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Atlas уже подключён');
      }
      throw error;
    }
    this.links = null;
    this.pausedUntil.delete(cafeId);
    await this.audit.log({
      actor, actionType: AuditAction.SETTINGS_UPDATED, entityType: AuditEntity.SETTINGS,
      description: `${actor.name ?? 'Сотрудник'} подключил приложение «Atlas»: кафе «${restaurant.name}»`,
      newValue: { atlasRestaurantId: restaurant.id },
    });
    // Меню уходит сразу; ошибка трансляции не отменяет подключение — она видна в кабинете.
    await this.syncMenu(cafeId, true).catch(() => undefined);
    await this.syncProfile(cafeId).catch(() => undefined);
    this.notify(cafeId, 'link');
    return this.status(cafeId);
  }

  /** Ключ выпущен одним из серверов Atlas (боевым или тестовым): подключаемся к тому, который его узнал. */
  private async findServer(key: string, posName: string): Promise<{ apiUrl: string; restaurant: AtlasRestaurant }> {
    let rejected = false;
    let failure: unknown = null;
    for (const apiUrl of atlasApiUrls()) {
      try {
        return { apiUrl, restaurant: (await new AtlasClient(apiUrl, key).connect(posName)).restaurant };
      } catch (error) {
        const status = error instanceof AtlasApiError ? error.status : null;
        // 404 — сервер Atlas ещё без связи с EDU POS: ключ точно не его.
        if (status === 401 || status === 403 || status === 404) rejected = true;
        else failure ??= error;
      }
    }
    if (failure) rethrowAtlas(failure);
    if (rejected) throw new BadRequestException('Ключ не подошёл. Скопируйте его заново в кабинете кафе Atlas: Настройки → EDU POS');
    throw new BadGatewayException('Сервер Atlas не отвечает. Попробуйте ещё раз');
  }

  /** Отключение: ключ отзывается в Atlas, заказы и аналитика остаются в EDU POS. */
  async disconnect(cafeId: string, actor: AuditActor) {
    const link = await this.prisma.atlasLink.findUnique({ where: { cafeId } });
    if (!link) return this.status(cafeId);
    // Ключ могли отозвать в кабинете кафе Atlas: такая связь уже не работает, и заказы через неё не завершить.
    const revoked = await this.client(link).restaurant().then(() => false, (error) => keyRejected(error));
    const inWork = { cafeId, status: { in: COOKING.concat('READY', 'DELIVERING') } };
    if (!revoked && await this.prisma.atlasOrder.count({ where: inWork }) > 0) {
      throw new ConflictException('Есть заказы Atlas в работе. Завершите или отмените их, затем отключите приложение');
    }
    // Atlas может быть недоступен — связь всё равно снимаем.
    await this.client(link).disconnect().catch(() => undefined);
    await this.prisma.$transaction([
      // Непринятые заказы остаются в Atlas: их примут в кабинете кафе, в историю EDU POS они не попадают.
      // Заказы в работе при отозванном ключе не трогаем: после подключения с новым ключом они обновятся из Atlas.
      this.prisma.atlasOrder.deleteMany({ where: { cafeId, status: 'PLACED' } }),
      this.prisma.atlasLink.delete({ where: { cafeId } }),
    ]);
    this.links = null;
    this.modifiers.delete(cafeId);
    this.pausedUntil.delete(cafeId);
    await this.audit.log({
      actor, actionType: AuditAction.SETTINGS_UPDATED, entityType: AuditEntity.SETTINGS,
      description: `${actor.name ?? 'Сотрудник'} отключил приложение «Atlas»`,
      oldValue: { atlasRestaurantId: link.restaurantId },
    });
    this.notify(cafeId, 'link');
    return this.status(cafeId);
  }

  async updateSettings(cafeId: string, dto: { autoAccept?: boolean; defaultPrepMinutes?: number }) {
    await this.requireLink(cafeId);
    await this.prisma.atlasLink.update({
      where: { cafeId },
      data: { autoAccept: dto.autoAccept, defaultPrepMinutes: dto.defaultPrepMinutes },
    });
    this.links = null;
    return this.status(cafeId);
  }

  /** Живые данные кафе из Atlas: открыто ли, опубликовано ли, как вызывается курьер. */
  async restaurant(cafeId: string) {
    const link = await this.requireLink(cafeId);
    try {
      const { restaurant } = await this.client(link).restaurant();
      if (restaurant.name !== link.restaurantName) {
        await this.prisma.atlasLink.update({ where: { cafeId }, data: { restaurantName: restaurant.name } });
      }
      return restaurant;
    } catch (error) {
      rethrowAtlas(error);
    }
  }

  async setOpen(cafeId: string, isOpen: boolean) {
    const link = await this.requireLink(cafeId);
    try {
      return (await this.client(link).setOpen(isOpen)).restaurant;
    } catch (error) {
      rethrowAtlas(error);
    }
  }

  /**
   * Название, адрес, телефон и логотип кафе в Atlas следуют за общими настройками, пока в Atlas не указаны свои;
   * all заменяет и свои. Прежний сервер Atlas их не принимает: тогда попробуем при следующей проверке.
   */
  async syncProfile(cafeId: string, all = false) {
    const link = await this.requireLink(cafeId);
    const general = atlasProfile(await loadCafeProfile(this.prisma, cafeId), publicApiUrl());
    const last = link.profile as Partial<AtlasProfile> | null;
    if (!all && last && PROFILE_FIELDS.every((field) => (last[field] ?? null) === general[field])) return null;
    const client = this.client(link);
    const current = (await client.restaurant()).restaurant;
    if (current.logoUrl === undefined) {
      if (all) throw new ConflictException('Сервер Atlas пока не принимает данные кафе. Попробуйте позже');
      return null;
    }
    const changes = profileChanges(general, current, last, all);
    const restaurant = Object.keys(changes).length ? (await client.setProfile(changes)).restaurant : current;
    await this.prisma.atlasLink.update({ where: { cafeId }, data: { profile: { ...general }, restaurantName: restaurant.name } });
    return restaurant;
  }

  /** «Взять из общих настроек»: данные кафе в Atlas заменяются, даже если там указаны свои. */
  async takeProfile(cafeId: string, actor: AuditActor) {
    try {
      const restaurant = await this.syncProfile(cafeId, true);
      await this.audit.log({
        actor, actionType: AuditAction.SETTINGS_UPDATED, entityType: AuditEntity.SETTINGS,
        description: `${actor.name ?? 'Сотрудник'} заменил данные кафе в Atlas на общие настройки`,
      });
      this.notify(cafeId, 'link');
      return restaurant;
    } catch (error) {
      rethrowAtlas(error);
    }
  }

  // ---- Меню ----

  /** Выгрузка меню в формате импорта Atlas — её же получает сервер Atlas при трансляции. */
  async menuExport(cafeId: string) {
    const link = await this.prisma.atlasLink.findUnique({ where: { cafeId }, select: { orderSourceId: true } });
    const { menu } = await buildAtlasMenu(this.prisma, cafeId, {
      orderSourceId: link?.orderSourceId ?? null, imageBase: publicApiUrl(), modifiers: new Map(),
    });
    return { exportedAt: new Date().toISOString(), ...menu };
  }

  /**
   * Трансляция меню в Atlas. Меню собирается заново и отправляется, если изменилось
   * (или force). Наличие блюд — стоп-лист и остатки склада — едет вместе с меню.
   */
  async syncMenu(cafeId: string, force = false) {
    const link = await this.requireLink(cafeId);
    const cache = this.modifierCache(cafeId, force);
    const { menu, hash } = await buildAtlasMenu(this.prisma, cafeId, {
      orderSourceId: link.orderSourceId, imageBase: publicApiUrl(), modifiers: cache,
    });
    if (!force && link.menuHash === hash && !link.menuError) return { changed: false };
    try {
      const result = await this.client(link).putMenu(menu);
      await this.prisma.atlasLink.update({
        where: { cafeId },
        data: {
          menuHash: hash, menuSyncedAt: new Date(), menuError: null,
          menuStats: { ...result.stats, warnings: result.warnings.slice(0, 20) } as Prisma.InputJsonValue,
        },
      });
      this.links = null;
      this.notify(cafeId, 'menu');
      return { changed: true };
    } catch (error) {
      const message = atlasMessage(error);
      if (message !== link.menuError) {
        await this.prisma.atlasLink.update({ where: { cafeId }, data: { menuError: message.slice(0, 500) } });
        this.links = null;
        this.notify(cafeId, 'menu');
      }
      if (force) rethrowAtlas(error);
      return { changed: false };
    }
  }

  // ---- Заказы ----

  async listOrders(cafeId: string, period: Period) {
    const since = this.periodStart(period);
    const rows = await this.prisma.atlasOrder.findMany({
      where: { cafeId, OR: [{ status: { in: ACTIVE } }, { placedAt: { gte: since } }] },
      orderBy: { placedAt: 'desc' },
      take: 400,
    });
    const kitchen = await this.kitchenOrders(rows);
    return { orders: rows.map((row) => this.view(row, kitchen.get(row.orderId ?? ''))) };
  }

  /**
   * Принять заказ: состав проверяется по меню EDU POS, Atlas переводит заказ в работу,
   * затем заказ уходит на кухню обычным заказом доставки. Повтор безопасен.
   */
  async accept(cafeId: string, id: string, dto: { prepMinutes?: number; paymentReceived?: boolean }, actor: AuditActor) {
    const link = await this.requireLink(cafeId);
    let row = await this.requireOrder(cafeId, id);
    if (row.orderId) return this.viewOne(row);
    if (!['PLACED', ...COOKING].includes(row.status)) throw new ConflictException('Этот заказ уже нельзя принять');
    const items = this.kitchenItems(payloadOf(row));
    await this.orders.checkDeliveryItems(items, link.orderSourceId);

    if (row.status === 'PLACED') {
      if (row.paymentMethod === 'ONLINE' && !payloadOf(row).paymentConfirmedAt && dto.paymentReceived !== true) {
        throw new BadRequestException('Заказ оплачивается переводом по QR. Проверьте поступление денег и подтвердите оплату');
      }
      try {
        const { order } = await this.client(link).action(row.atlasOrderId, {
          action: 'ACCEPT',
          prepMinutes: dto.prepMinutes ?? link.defaultPrepMinutes,
          ...(dto.paymentReceived ? { paymentReceived: true } : {}),
        });
        row = await this.store(cafeId, order, row, { acceptedById: actor.id, acceptedByName: actor.name ?? null });
      } catch (error) {
        rethrowAtlas(error);
      }
    }
    row = await this.sendToKitchen(link, row);
    this.notify(cafeId, 'order', row);
    if (row.kitchenError) {
      throw new ConflictException(`Заказ принят в Atlas, но не ушёл на кухню: ${row.kitchenError}`);
    }
    return this.viewOne(row);
  }

  /** Отказ или отмена: заказ отменяется в Atlas (клиент получает уведомление) и на кухне. */
  async cancel(cafeId: string, id: string, reason: string, actor: AuditActor) {
    const link = await this.requireLink(cafeId);
    let row = await this.requireOrder(cafeId, id);
    if (row.status !== 'CANCELLED') {
      try {
        const { order } = await this.client(link).action(row.atlasOrderId, { action: 'CANCEL', reason });
        row = await this.store(cafeId, order, row);
      } catch (error) {
        rethrowAtlas(error);
      }
    }
    await this.cancelKitchenOrder(row, reason, actor);
    this.notify(cafeId, 'order', row);
    return this.viewOne(await this.requireOrder(cafeId, id));
  }

  /** Готов — вручную: когда заказа нет на кухне EDU POS (иначе готовность приходит с кухни сама). */
  async markReady(cafeId: string, id: string) {
    return this.manual(cafeId, id, 'READY');
  }

  /** Выдан клиенту (самовывоз) или доставлен своим курьером. Доставку Atlas завершает курьер. */
  async complete(cafeId: string, id: string) {
    return this.manual(cafeId, id, 'COMPLETE');
  }

  /**
   * С кассы: заказ Atlas выдан клиенту (самовывоз) или доставлен своим курьером кафе. Доставку курьером Atlas
   * отмечает только курьер. Atlas переводит заказ в «Выполнен», и заказ на кассе закрывается оплаченным.
   */
  async completeFromTill(cafeId: string, orderId: string) {
    const row = await this.prisma.atlasOrder.findFirst({ where: { cafeId, orderId } });
    if (!row) throw new NotFoundException('Заказ Atlas не найден');
    if (row.status === 'COMPLETED') return this.viewOne(row);
    const pickup = row.fulfillment === 'PICKUP';
    if (!pickup && payloadOf(row).deliveryMethod !== 'OWN') {
      throw new BadRequestException('Доставку заказа Atlas отмечает курьер в Atlas');
    }
    if (pickup ? row.status !== 'READY' : row.status !== 'DELIVERING') {
      throw new ConflictException(pickup ? 'Заказ ещё не готов к выдаче' : 'Заказ ещё не передан курьеру');
    }
    return this.manual(cafeId, row.id, 'COMPLETE');
  }

  /** Вызвать курьера Atlas вручную — если автоматический вызов выключен или не нашёл машину. */
  async callCourier(cafeId: string, id: string) {
    const link = await this.requireLink(cafeId);
    const row = await this.requireOrder(cafeId, id);
    try {
      const { order } = await this.client(link).callCourier(row.atlasOrderId);
      const saved = await this.store(cafeId, order, row);
      this.notify(cafeId, 'order', saved);
      return this.viewOne(saved);
    } catch (error) {
      rethrowAtlas(error);
    }
  }

  /**
   * Курьер Atlas назвал код выдачи: Atlas проверяет его и отдаёт заказ назначенному курьеру. На кассе заказ «Забран»;
   * заказ с оплатой курьеру (выкуп) в том же шаге оплачивается наличными в ящик этой кассы.
   */
  async handover(cafeId: string, code: string, actor: AuditActor & PaymentActor & { cafeId?: string | null }) {
    const link = await this.requireLink(cafeId);
    // Деньги за выкуп курьер отдаёт сразу: принять их касса должна суметь ещё до того, как заказ уйдёт курьеру.
    const waiting = await this.prisma.atlasOrder.findMany({
      where: { cafeId, status: { in: ['PREPARING', 'READY'] }, fulfillment: 'DELIVERY', orderId: { not: null } },
      select: { paymentMethod: true, fulfillment: true, payload: true },
    });
    if (waiting.some((row) => payloadOf(row).deliveryMethod !== 'OWN' && atlasExternalPayment(row.paymentMethod, row.fulfillment) === 'courier')) {
      await this.orders.assertCanTakeCourierCash(actor);
    }
    let order: AtlasOrderPayload;
    try {
      ({ order } = await this.client(link).handover(code));
    } catch (error) {
      rethrowAtlas(error);
    }
    const before = await this.prisma.atlasOrder.findFirst({ where: { cafeId, atlasOrderId: order.id } });
    const saved = await this.store(cafeId, order, before);
    this.notify(cafeId, before ? 'order' : 'new', saved);
    let cash: number | null = null;
    let paymentError: string | null = null;
    if (saved.orderId) {
      await this.orders.handedToCourier(saved.orderId);
      if (atlasExternalPayment(saved.paymentMethod, saved.fulfillment) === 'courier') {
        try {
          cash = Number((await this.orders.courierPaid(saved.orderId, actor)).finalAmount);
        } catch (error) {
          // Заказ уже у курьера: деньги кассир примет кнопкой «Курьер оплатил».
          paymentError = error instanceof Error ? error.message : String(error);
        }
      }
    }
    return { order: await this.viewOne(saved), tillOrderId: saved.orderId, cash, paymentError };
  }

  // ---- Аналитика ----

  async analytics(cafeId: string, period: Period) {
    const since = this.periodStart(period);
    const rows = await this.prisma.atlasOrder.findMany({
      where: { cafeId, placedAt: { gte: since } },
      orderBy: { placedAt: 'asc' },
      take: 20_000,
      select: {
        status: true, fulfillment: true, paymentMethod: true, subtotal: true, deliveryFee: true, total: true,
        placedAt: true, acceptedAt: true, readyAt: true, completedAt: true, cancelReason: true, payload: true,
      },
    });
    const done = rows.filter((row) => row.status === 'COMPLETED');
    const cancelled = rows.filter((row) => row.status === 'CANCELLED');
    const revenue = done.reduce((sum, row) => sum + row.subtotal, 0);
    const average = (values: number[]) => (values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : null);
    const minutes = (from: Date | null, to: Date | null) => (from && to && to > from ? (to.getTime() - from.getTime()) / 60_000 : null);
    const present = (values: (number | null)[]) => values.filter((value): value is number => value !== null);

    const localDay = (date: Date) => new Date(date.getTime() + TZ_OFFSET_MS).toISOString().slice(0, 10);
    const byDay = new Map<string, { date: string; orders: number; completed: number; revenue: number }>();
    const byHour = Array.from({ length: 24 }, (_, hour) => ({ hour, orders: 0 }));
    const dishes = new Map<string, { name: string; quantity: number; revenue: number }>();
    for (const row of rows) {
      const date = localDay(row.placedAt);
      const day = byDay.get(date) ?? { date, orders: 0, completed: 0, revenue: 0 };
      day.orders += 1;
      if (row.status === 'COMPLETED') {
        day.completed += 1;
        day.revenue += row.subtotal;
        for (const line of payloadOf(row).items ?? []) {
          const dish = dishes.get(line.name) ?? { name: line.name, quantity: 0, revenue: 0 };
          dish.quantity += line.quantity;
          dish.revenue += line.lineTotal;
          dishes.set(line.name, dish);
        }
      }
      byDay.set(date, day);
      byHour[new Date(row.placedAt.getTime() + TZ_OFFSET_MS).getUTCHours()].orders += 1;
    }
    const reasons = new Map<string, number>();
    for (const row of cancelled) {
      const reason = cancelReasonLabel(row.cancelReason);
      reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
    }
    const share = (list: typeof rows, pick: (row: (typeof rows)[number]) => boolean) => ({
      orders: list.filter(pick).length,
      revenue: list.filter(pick).reduce((sum, row) => sum + row.subtotal, 0),
    });
    return {
      period,
      totals: {
        orders: rows.length,
        completed: done.length,
        cancelled: cancelled.length,
        inProgress: rows.length - done.length - cancelled.length,
        revenue,
        averageCheck: done.length ? Math.round(revenue / done.length) : 0,
        deliveryFees: done.reduce((sum, row) => sum + row.deliveryFee, 0),
      },
      timing: {
        acceptMinutes: average(present(rows.map((row) => minutes(row.placedAt, row.acceptedAt)))),
        cookMinutes: average(present(rows.map((row) => minutes(row.acceptedAt, row.readyAt)))),
        totalMinutes: average(present(done.map((row) => minutes(row.placedAt, row.completedAt)))),
      },
      fulfillment: {
        delivery: share(done, (row) => row.fulfillment === 'DELIVERY'),
        pickup: share(done, (row) => row.fulfillment === 'PICKUP'),
      },
      payment: {
        cash: share(done, (row) => row.paymentMethod !== 'ONLINE'),
        qr: share(done, (row) => row.paymentMethod === 'ONLINE'),
      },
      byDay: [...byDay.values()],
      byHour,
      topDishes: [...dishes.values()].sort((a, b) => b.revenue - a.revenue || b.quantity - a.quantity).slice(0, 15),
      cancelReasons: [...reasons].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
    };
  }

  // ---- Фоновая синхронизация ----

  private onCafeEvent(event: string, cafeId: string | null | undefined) {
    if (!cafeId || event === SERVER_EVENTS.ATLAS_UPDATED) return;
    if (event === SERVER_EVENTS.SETTINGS_UPDATED) {
      this.menuDue.set(cafeId, Date.now() + MENU_DEBOUNCE_MS);
    } else if (event === SERVER_EVENTS.MENU_UPDATED || event === SERVER_EVENTS.WAREHOUSE_UPDATED) {
      this.modifiers.delete(cafeId);
      this.menuDue.set(cafeId, Date.now() + MENU_DEBOUNCE_MS);
    } else if (event === SERVER_EVENTS.ORDER_STATUS_CHANGED || event === SERVER_EVENTS.ORDER_NEW) {
      // Продажа меняет остатки, а статус кухни — готовность заказа Atlas.
      this.ordersKick.add(cafeId);
      if (!this.menuDue.has(cafeId)) this.menuDue.set(cafeId, Date.now() + MENU_DEBOUNCE_MS);
    }
  }

  private async cycle() {
    if (this.cycling) return;
    this.cycling = true;
    try {
      const links = await this.activeLinks();
      for (let index = 0; index < links.length; index += CAFES_IN_PARALLEL) {
        await Promise.all(links.slice(index, index + CAFES_IN_PARALLEL).map((link) =>
          runWithTenant({ cafeId: link.cafeId }, () => this.cycleCafe(link)).catch((error) => {
            this.logger.warn(`Atlas: сбой синхронизации заведения ${link.cafeId}: ${atlasMessage(error)}`);
          })));
      }
    } catch (error) {
      this.logger.warn(`Atlas: сбой цикла синхронизации: ${atlasMessage(error)}`);
    } finally {
      this.cycling = false;
    }
  }

  private async cycleCafe(link: LinkRow) {
    const now = Date.now();
    const { cafeId } = link;
    if ((this.pausedUntil.get(cafeId) ?? 0) > now) return;
    if (this.ordersKick.delete(cafeId) || now - (this.ordersCheckedAt.get(cafeId) ?? 0) >= ORDERS_EVERY_MS) {
      this.ordersCheckedAt.set(cafeId, now);
      await this.syncOrders(link);
    }
    const due = this.menuDue.get(cafeId);
    if ((due !== undefined && due <= now) || now - (this.menuCheckedAt.get(cafeId) ?? 0) >= MENU_EVERY_MS) {
      this.menuDue.delete(cafeId);
      this.menuCheckedAt.set(cafeId, now);
      await this.syncMenu(cafeId);
      await this.syncProfile(cafeId);
    }
  }

  /** Забираем заказы кафе из Atlas, сохраняем изменения и сверяем их с кухней. */
  private async syncOrders(link: LinkRow) {
    const { cafeId } = link;
    let feed: AtlasOrderPayload[];
    try {
      ({ orders: feed } = await this.client(link).orders());
    } catch (error) {
      // Отозванный ключ сам не оживёт, а недоступный Atlas не нужно дёргать каждые несколько секунд.
      this.pausedUntil.set(cafeId, Date.now() + (keyRejected(error) ? KEY_REJECTED_RETRY_MS : FAILED_RETRY_MS));
      const message = (keyRejected(error)
        ? 'Atlas не принимает ключ кафе: его отозвали или заменили в кабинете кафе Atlas. Отключите приложение и подключите заново с новым ключом'
        : atlasMessage(error)).slice(0, 500);
      if (message !== link.ordersError) {
        await this.prisma.atlasLink.update({ where: { cafeId }, data: { ordersError: message } });
        this.links = null;
        this.notify(cafeId, 'link');
      }
      return;
    }
    if (link.ordersError || !link.ordersSyncedAt || Date.now() - link.ordersSyncedAt.getTime() > 60_000) {
      await this.prisma.atlasLink.update({ where: { cafeId }, data: { ordersError: null, ordersSyncedAt: new Date() } });
      this.links = null;
      if (link.ordersError) this.notify(cafeId, 'link');
    }

    const known = new Map((await this.prisma.atlasOrder.findMany({
      where: { cafeId, atlasOrderId: { in: feed.map((order) => order.id) } },
    })).map((row) => [row.atlasOrderId, row]));
    for (const order of feed) {
      const before = known.get(order.id);
      if (before && payloadOf(before).updatedAt === order.updatedAt && sameCourier(payloadOf(before), order)) continue;
      // Завершённые до подключения заказы в EDU POS не переносим.
      if (!before && !ACTIVE.includes(order.status)) continue;
      const row = await this.store(cafeId, order, before);
      this.notify(cafeId, before ? 'order' : 'new', row);
      if (order.status === 'CANCELLED' && before && before.status !== 'CANCELLED') {
        await this.cancelKitchenOrder(row, cancelReasonLabel(order.cancelReason), null);
      }
    }
    await this.closeLost(cafeId, feed);

    await this.autoAccept(link);
    await this.adoptAccepted(link);
    await this.followKitchen(link);
    await this.followAtlas(link);
  }

  /**
   * Atlas отдаёт все активные заказы кафе и завершённые за последние сутки. Заказ, который у нас ещё
   * «в работе», а в ленте его нет, там давно закрыт (связь не работала дольше суток) или остался от
   * связи с другим кафе. Итог неизвестен — закрываем его у себя, иначе он навсегда повиснет в работе.
   */
  private async closeLost(cafeId: string, feed: AtlasOrderPayload[]) {
    if (feed.length >= FEED_LIMIT) return;
    const lost = await this.prisma.atlasOrder.updateMany({
      where: {
        cafeId, status: { in: ACTIVE }, atlasOrderId: { notIn: feed.map((order) => order.id) },
        updatedAt: { lt: new Date(Date.now() - 60_000) },
      },
      data: { status: 'CANCELLED', cancelledAt: new Date(), cancelReason: 'Заказ закрыт: в Atlas его уже нет среди текущих' },
    });
    if (lost.count) this.notify(cafeId, 'order');
  }

  /**
   * Заказ приняли в кабинете кафе Atlas, а не в EDU POS — кухня всё равно должна его получить.
   * Заказы, принятые до подключения, не трогаем: их уже готовят по-старому.
   */
  private async adoptAccepted(link: LinkRow) {
    const accepted = await this.prisma.atlasOrder.findMany({
      where: { cafeId: link.cafeId, status: { in: COOKING }, orderId: null, kitchenError: null, acceptedAt: { gte: link.connectedAt } },
      orderBy: { placedAt: 'asc' },
      take: 10,
    });
    for (const row of accepted) this.notify(link.cafeId, 'order', await this.sendToKitchen(link, row));
  }

  /** Автоприём: новые заказы без проверки оплаты сразу уходят на кухню. */
  private async autoAccept(link: LinkRow) {
    if (!link.autoAccept) return;
    const fresh = await this.prisma.atlasOrder.findMany({
      where: { cafeId: link.cafeId, status: 'PLACED', kitchenError: null, paymentMethod: { not: 'ONLINE' } },
      orderBy: { placedAt: 'asc' },
      take: 10,
    });
    if (!fresh.length) return;
    const actor = await this.systemActor(link.cafeId, null);
    if (!actor) return;
    for (const row of fresh) {
      try {
        await this.accept(link.cafeId, row.id, {}, { ...actor, name: 'Atlas (автоприём)' });
      } catch (error) {
        // Причина остаётся на заказе: менеджер увидит её и решит вручную.
        await this.prisma.atlasOrder.updateMany({
          where: { id: row.id, cafeId: link.cafeId, kitchenError: null },
          data: { kitchenError: atlasMessage(error).slice(0, 300) },
        });
        this.notify(link.cafeId, 'order');
      }
    }
  }

  /** Кухня приготовила заказ → «Готов» в Atlas (и вызов курьера); кухня отказала → отмена в Atlas. */
  private async followKitchen(link: LinkRow) {
    const cooking = await this.prisma.atlasOrder.findMany({
      where: { cafeId: link.cafeId, status: { in: COOKING }, orderId: { not: null } },
    });
    if (!cooking.length) return;
    const kitchen = await this.kitchenOrders(cooking);
    for (const row of cooking) {
      const order = kitchen.get(row.orderId!);
      if (!order) continue;
      try {
        if (KITCHEN_DONE.includes(order.status)) {
          const result = await this.client(link).action(row.atlasOrderId, { action: 'READY' });
          const saved = await this.store(link.cafeId, result.order, row, result.courierError ? { kitchenError: `Курьер не вызван: ${result.courierError}` } : {});
          this.notify(link.cafeId, 'order', saved);
        } else if (KITCHEN_DEAD.includes(order.status)) {
          const result = await this.client(link).action(row.atlasOrderId, { action: 'CANCEL', reason: 'Кафе не может приготовить заказ' });
          this.notify(link.cafeId, 'order', await this.store(link.cafeId, result.order, row));
        }
      } catch (error) {
        this.logger.warn(`Atlas: заказ ${row.number} не обновлён: ${atlasMessage(error)}`);
      }
    }
  }

  /**
   * Доставку и оплату заказа ведёт Atlas: курьер забрал заказ → «Забран» на кассе; заказ выполнен (доставлен,
   * выдан) → заказ на кассе закрывается оплаченным так, как клиент платил в Atlas. Кассир этого не отмечает.
   */
  private async followAtlas(link: LinkRow) {
    const rows = await this.prisma.atlasOrder.findMany({
      where: {
        cafeId: link.cafeId, orderId: { not: null },
        OR: [{ status: 'DELIVERING' }, { status: 'COMPLETED', updatedAt: { gte: new Date(Date.now() - CLOSE_WINDOW_MS) } }],
      },
    });
    if (!rows.length) return;
    const kitchen = await this.kitchenOrders(rows);
    for (const row of rows) {
      const order = kitchen.get(row.orderId!);
      if (!order || order.status === OrderStatus.paid || KITCHEN_DEAD.includes(order.status)) continue;
      try {
        await this.followOne(row, order.status);
      } catch (error) {
        this.logger.warn(`Atlas: заказ ${row.number} не закрыт на кассе: ${atlasMessage(error)}`);
      }
    }
  }

  private async followOne(row: AtlasOrder, kitchenStatus: OrderStatus) {
    if (!row.orderId) return;
    if (row.status === 'DELIVERING') {
      if (kitchenStatus === OrderStatus.ready) await this.orders.externalPickedUp(row.orderId);
      return;
    }
    if (row.status !== 'COMPLETED') return;
    const actor = await this.systemActor(row.cafeId, row.acceptedById);
    if (actor) await this.orders.closeExternal(row.orderId, { ...actor, name: SOURCE_NAME });
  }

  // ---- Внутреннее ----

  private async manual(cafeId: string, id: string, action: 'READY' | 'COMPLETE') {
    const link = await this.requireLink(cafeId);
    const row = await this.requireOrder(cafeId, id);
    try {
      const result = await this.client(link).action(row.atlasOrderId, { action });
      const saved = await this.store(cafeId, result.order, row, result.courierError ? { kitchenError: `Курьер не вызван: ${result.courierError}` } : {});
      this.notify(cafeId, 'order', saved);
      // Выполненный заказ закрывается на кассе сразу, не дожидаясь следующей сверки.
      const kitchen = (await this.kitchenOrders([saved])).get(saved.orderId ?? '');
      if (kitchen && kitchen.status !== OrderStatus.paid && !KITCHEN_DEAD.includes(kitchen.status)) {
        await this.followOne(saved, kitchen.status).catch((error) => {
          this.logger.warn(`Atlas: заказ ${saved.number} не закрыт на кассе: ${atlasMessage(error)}`);
        });
      }
      return this.viewOne(saved);
    } catch (error) {
      rethrowAtlas(error);
    }
  }

  /** Заказ на кухню: обычный заказ доставки EDU POS с источником «Atlas». Ошибка остаётся на заказе. */
  private async sendToKitchen(link: LinkRow, row: AtlasOrder) {
    const payload = payloadOf(row);
    try {
      const order = await this.orders.createFromDelivery({
        externalOrderId: `atlas:${row.atlasOrderId}`,
        customerName: row.customerName ?? undefined,
        customerPhone: row.customerPhone ?? undefined,
        deliveryAddress: row.fulfillment === 'DELIVERY' ? row.address ?? undefined : undefined,
        comment: [`Atlas ${row.number}`, row.fulfillment === 'PICKUP' ? 'самовывоз' : null, payload.comment?.trim() || null]
          .filter(Boolean).join(' · ').slice(0, 500),
        items: this.kitchenItems(payload),
        channel: {
          label: SOURCE_NAME,
          source: row.fulfillment === 'PICKUP' ? 'pickup' : 'delivery',
          orderSourceId: link.orderSourceId,
          orderSourceName: SOURCE_NAME,
          externalPayment: atlasExternalPayment(row.paymentMethod, row.fulfillment) ?? undefined,
        },
      });
      return await this.prisma.atlasOrder.update({ where: { id: row.id }, data: { orderId: order.id, kitchenError: null } });
    } catch (error) {
      return this.prisma.atlasOrder.update({ where: { id: row.id }, data: { kitchenError: atlasMessage(error).slice(0, 300) } });
    }
  }

  /** Позиции заказа Atlas → позиции EDU POS по соответствию, которое Atlas хранит с меню. */
  private kitchenItems(payload: AtlasOrderPayload): CreateOrderItemDto[] {
    return payload.items.map((line) => {
      if (!line.pos) {
        throw new BadRequestException(`Блюда «${line.name}» нет в меню EDU POS. Обновите меню в Atlas и примите заказ вручную`);
      }
      const weighted = line.pos.weightBase !== null;
      return {
        dishId: line.pos.dishId,
        ...(line.pos.variantId ? { variantId: line.pos.variantId } : {}),
        // Весовое блюдо продаётся в Atlas порциями по базе цены (100 г): N порций — один вес.
        ...(weighted ? { weightGrams: line.pos.weightBase! * line.quantity, quantity: 1 } : { quantity: line.quantity }),
        ...(line.pos.modifierOptionIds.length
          ? { modifierSelections: line.pos.modifierOptionIds.map((optionId) => ({ optionId, quantity: 1 })) }
          : {}),
      } as CreateOrderItemDto;
    });
  }

  private async cancelKitchenOrder(row: AtlasOrder, reason: string, actor: AuditActor | null) {
    if (!row.orderId) return;
    const order = await this.prisma.order.findFirst({ where: { id: row.orderId, cafeId: row.cafeId }, select: { status: true } });
    if (!order || KITCHEN_DEAD.includes(order.status) || order.status === OrderStatus.paid) return;
    const system = () => this.systemActor(row.cafeId, row.acceptedById);
    const text = `Atlas: ${reason}`.slice(0, 200);
    try {
      const by = actor ?? await system();
      if (!by) return;
      try {
        await this.orders.cancelOrder(row.orderId, by, text);
      } catch (error) {
        // Отказ от заказа доставки — право раздела «Заказы»; отдельное право «отмена заказов» тут не требуется.
        const fallback = actor && error instanceof ForbiddenException ? await system() : null;
        if (!fallback) throw error;
        await this.orders.cancelOrder(row.orderId, { ...fallback, name: actor?.name ?? fallback.name }, text);
      }
    } catch (error) {
      await this.prisma.atlasOrder.update({
        where: { id: row.id },
        data: { kitchenError: `Заказ отменён в Atlas, отмените его на кассе: ${atlasMessage(error)}`.slice(0, 300) },
      });
    }
  }

  /** От чьего имени идут действия без менеджера: принявший заказ, иначе владелец заведения. */
  private async systemActor(cafeId: string, userId: string | null): Promise<AuditActor | null> {
    const user = (userId && await this.prisma.user.findFirst({ where: { id: userId, cafeId }, select: { id: true, name: true, role: true } }))
      || await this.prisma.user.findFirst({ where: { cafeId, role: Role.OWNER, isActive: true }, orderBy: { createdAt: 'asc' }, select: { id: true, name: true, role: true } });
    return user ? { id: user.id, name: user.name, role: Role.OWNER } : null;
  }

  /** Сохраняет снимок заказа из Atlas и отметки времени по статусам. */
  private async store(cafeId: string, order: AtlasOrderPayload, before?: AtlasOrder | null, extra: Prisma.AtlasOrderUncheckedUpdateInput = {}) {
    const at = (status: AtlasStatus) => {
      const entry = order.history?.find((item) => item.status === status);
      return entry ? new Date(entry.createdAt) : null;
    };
    const data = {
      number: order.number,
      status: order.status,
      fulfillment: order.fulfillment,
      paymentMethod: order.paymentMethod,
      subtotal: order.subtotal,
      deliveryFee: order.deliveryFee,
      total: order.total,
      customerName: order.client?.name || null,
      customerPhone: order.client?.phone || null,
      address: order.address || null,
      comment: order.comment || null,
      payload: order as unknown as Prisma.InputJsonValue,
      paymentClaimed: !!order.paymentClaimedAt && !order.paymentConfirmedAt,
      placedAt: new Date(order.createdAt),
      acceptedAt: at('CONFIRMED') ?? before?.acceptedAt ?? null,
      readyAt: at('READY') ?? before?.readyAt ?? null,
      completedAt: order.completedAt ? new Date(order.completedAt) : null,
      cancelledAt: order.status === 'CANCELLED' ? at('CANCELLED') ?? before?.cancelledAt ?? new Date() : null,
      cancelReason: order.status === 'CANCELLED' ? order.cancelReason : null,
    };
    if (before) return this.prisma.atlasOrder.update({ where: { id: before.id }, data: { ...data, ...extra } });
    return this.prisma.atlasOrder.upsert({
      where: { cafeId_atlasOrderId: { cafeId, atlasOrderId: order.id } },
      create: { cafeId, atlasOrderId: order.id, ...data },
      update: data,
    });
  }

  private async kitchenOrders(rows: Pick<AtlasOrder, 'orderId' | 'cafeId'>[]) {
    const ids = rows.flatMap((row) => (row.orderId ? [row.orderId] : []));
    if (!ids.length) return new Map<string, { id: string; orderNumber: string; status: OrderStatus }>();
    const orders = await this.prisma.order.findMany({
      where: { id: { in: ids }, cafeId: rows[0].cafeId },
      select: { id: true, orderNumber: true, status: true },
    });
    return new Map(orders.map((order) => [order.id, order]));
  }

  private async viewOne(row: AtlasOrder) {
    return this.view(row, (await this.kitchenOrders([row])).get(row.orderId ?? ''));
  }

  private view(row: AtlasOrder, kitchen?: { orderNumber: string; status: OrderStatus }) {
    const payload = payloadOf(row);
    return {
      id: row.id,
      number: row.number,
      status: row.status,
      fulfillment: row.fulfillment,
      paymentMethod: row.paymentMethod,
      paymentClaimed: row.paymentClaimed,
      paymentConfirmed: !!payload.paymentConfirmedAt,
      subtotal: row.subtotal,
      deliveryFee: row.deliveryFee,
      total: row.total,
      customerName: row.customerName,
      customerPhone: row.customerPhone,
      address: row.address,
      comment: row.comment,
      items: (payload.items ?? []).map((line) => ({
        name: line.name,
        portion: line.portion,
        quantity: line.quantity,
        lineTotal: line.lineTotal,
        options: line.options.map((option) => option.name),
        mapped: !!line.pos,
      })),
      courier: payload.courier,
      deliveryMethod: payload.deliveryMethod,
      estimatedReadyAt: payload.estimatedReadyAt,
      kitchen: kitchen ? { orderNumber: kitchen.orderNumber, status: kitchen.status } : null,
      kitchenError: row.kitchenError,
      acceptedByName: row.acceptedByName,
      placedAt: row.placedAt,
      acceptedAt: row.acceptedAt,
      readyAt: row.readyAt,
      completedAt: row.completedAt,
      cancelledAt: row.cancelledAt,
      cancelReason: row.status === 'CANCELLED' ? cancelReasonLabel(row.cancelReason) : null,
    };
  }

  private notify(cafeId: string, kind: 'new' | 'order' | 'menu' | 'link', row?: Pick<AtlasOrder, 'id' | 'number' | 'status' | 'total'>) {
    this.events.emitToAdmin(SERVER_EVENTS.ATLAS_UPDATED, {
      cafeId, kind, ...(row ? { orderId: row.id, number: row.number, status: row.status, total: row.total } : {}),
    });
  }

  private client(link: Pick<AtlasLink, 'apiUrl' | 'keyCipher'>) {
    let key: string;
    try {
      key = openSecret(link.keyCipher);
    } catch {
      throw new ForbiddenException('Ключ Atlas не читается. Подключите приложение заново');
    }
    return new AtlasClient(link.apiUrl, key);
  }

  private async requireLink(cafeId: string) {
    const link = await this.prisma.atlasLink.findUnique({ where: { cafeId } });
    if (!link) throw new ForbiddenException('Приложение «Atlas» не подключено');
    return link;
  }

  private async requireOrder(cafeId: string, id: string) {
    const row = await this.prisma.atlasOrder.findFirst({ where: { id, cafeId } });
    if (!row) throw new NotFoundException('Заказ Atlas не найден');
    return row;
  }

  private async activeLinks() {
    if (this.links && Date.now() - this.links.at < LINKS_TTL_MS) return this.links.rows;
    const rows = await this.prisma.atlasLink.findMany({
      where: { cafe: { isActive: true } },
      select: {
        id: true, cafeId: true, apiUrl: true, keyCipher: true, restaurantId: true, orderSourceId: true, autoAccept: true,
        defaultPrepMinutes: true, menuHash: true, menuError: true, ordersError: true, ordersSyncedAt: true, connectedAt: true,
      },
    });
    this.links = { at: Date.now(), rows };
    return rows;
  }

  private modifierCache(cafeId: string, fresh: boolean) {
    const cached = this.modifiers.get(cafeId);
    if (cached && !fresh && Date.now() - cached.at < MODIFIERS_TTL_MS) return cached.byDish;
    const byDish: ModifierCache = new Map();
    this.modifiers.set(cafeId, { at: Date.now(), byDish });
    return byDish;
  }

  /** Источник заказов «Atlas»: свои цены и скрытые блюда настраиваются как у любого источника. */
  private async ensureOrderSource(cafeId: string) {
    const existing = await this.prisma.orderSource.findFirst({
      where: { cafeId, name: SOURCE_NAME, archivedAt: null },
      select: { id: true },
    });
    return existing ?? this.prisma.orderSource.create({
      data: { cafeId, name: SOURCE_NAME, visibleOnPos: false },
      select: { id: true },
    });
  }

  private periodStart(period: Period) {
    if (period === 'all') return new Date(0);
    const days = period === 'day' ? 1 : period === 'week' ? 7 : 30;
    const localMidnight = Math.floor((Date.now() + TZ_OFFSET_MS) / DAY_MS) * DAY_MS - TZ_OFFSET_MS;
    return new Date(localMidnight - (days - 1) * DAY_MS);
  }
}

function sameCourier(a: AtlasOrderPayload, b: AtlasOrderPayload) {
  return (a.courier?.status ?? null) === (b.courier?.status ?? null)
    && (a.courier?.phone ?? null) === (b.courier?.phone ?? null)
    && (a.deliveryMethod ?? null) === (b.deliveryMethod ?? null);
}

/** Служебные причины отмены из Atlas — понятными словами. */
function cancelReasonLabel(reason: string | null | undefined) {
  if (!reason) return 'Без причины';
  if (reason === 'CLIENT_CANCELLED') return 'Клиент отменил заказ';
  return reason;
}
