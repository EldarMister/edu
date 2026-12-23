import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { DishesService } from '../dishes/dishes.service';
import { CategoriesService } from '../categories/categories.service';
import { decodeDishImage } from '../dishes/dish-image';
import { loadCafeProfile } from '../settings/cafe-profile';
import { visibleMenuCategory, visibleMenuDish } from '../categories/menu-visibility';
import {
  QR_MENU_TEXT_FIELDS,
  type OrderQrMenuDto,
  type QrMenuTextField,
  type QrReviewDto,
  type UpdateQrMenuSettingsDto,
} from './qr-menu.dto';

const DEFAULT_ACCENT = '#2664d8';
const SOCIAL_FIELDS = ['instagram', 'facebook', 'tiktok', 'telegram', 'twitter', 'youtube'] as const;
const IMAGE_DATA_URL_RE = /^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/;
// Клиент сжимает картинки перед загрузкой: логотип до 320 px, слайд до 1280 px.
const MAX_LOGO_CHARS = 600_000;
const MAX_SLIDE_CHARS = 1_500_000;
const MAX_SLIDES = 8;
const STATS_PERIODS = [7, 30, 90];
const DAY_MS = 24 * 60 * 60 * 1000;
// Дни статистики — календарные дни заведения (Бишкек, UTC+6), как в отчётах склада.
const CAFE_UTC_OFFSET_MS = 6 * 60 * 60 * 1000;
/** Повторное открытие страницы тем же гостем в эти секунды — не новый просмотр. */
const VISIT_DEDUPE_MS = 30 * 1000;
const REVIEWS_PER_GUEST_PER_DAY = 3;
const REVIEWS_PER_TABLE_PER_DAY = 40;
const REVIEWS_LIST_LIMIT = 300;
/** Сколько отзывов с текстом отдаётся гостю на экран «Отзывы». */
const GUEST_REVIEWS_LIMIT = 200;

/** Всё, кроме тяжёлого logoData: логотип отдаётся отдельной картинкой. */
const settingsSelect = {
  id: true,
  displayName: true,
  accentColor: true,
  language: true,
  reviewsEnabled: true,
  updatedAt: true,
  phone: true,
  email: true,
  address: true,
  city: true,
  postalCode: true,
  country: true,
  wifiName: true,
  wifiPassword: true,
  instagram: true,
  facebook: true,
  tiktok: true,
  telegram: true,
  twitter: true,
  youtube: true,
} satisfies Prisma.QrMenuSettingsSelect;

type SettingsRow = Prisma.QrMenuSettingsGetPayload<{ select: typeof settingsSelect }>;
type QrFlags = Map<string, { qrVisible: boolean; qrSortOrder: number | null }>;

/**
 * Канал гостевого меню: qr — меню стола по QR-коду (с заказом), online — онлайн-меню
 * по ссылке для соцсетей (только просмотр). У каждого канала свои оформление, слайды,
 * видимость и порядок блюд и своя статистика.
 */
export type MenuChannel = 'qr' | 'online';

/** Колонки видимости и порядка блюд и категорий для канала. */
const FLAG_FIELDS = {
  qr: { visible: 'qrVisible', sortOrder: 'qrSortOrder' },
  online: { visible: 'onlineVisible', sortOrder: 'onlineSortOrder' },
} as const;

/**
 * Кабинеты «QR-меню» и «Онлайн-меню»: оформление гостевой страницы, слайдер, видимость
 * и порядок меню, статистика открытий и отзывы. Те же данные отдаются гостю через
 * QrService и OnlineMenuService. В ответах флаг видимости называется qrVisible для обоих каналов.
 */
@Injectable()
export class QrMenuService {
  constructor(
    private prisma: PrismaService,
    private dishes: DishesService,
    private categories: CategoriesService,
  ) {}

  // ---- Подключение приложения «QR-меню» ----

  /** QR-меню подключено, если у кафе есть строка настроек канала qr и она включена. */
  async isConnected(cafeId: string): Promise<boolean> {
    const row = await this.prisma.qrMenuSettings.findUnique({
      where: { cafeId_channel: { cafeId, channel: 'qr' } },
      select: { enabled: true },
    });
    return !!row?.enabled;
  }

  async status(cafeId: string) {
    return { connected: await this.isConnected(cafeId) };
  }

  /** Кабинет QR-меню открыт только подключившему его заведению. */
  async assertConnected(cafeId: string) {
    if (!(await this.isConnected(cafeId))) throw new ForbiddenException('QR-меню не подключено');
  }

  /** Подключение; повторное возвращает прежние настройки. */
  async connect(cafeId: string) {
    await this.prisma.qrMenuSettings.upsert({
      where: { cafeId_channel: { cafeId, channel: 'qr' } },
      create: { cafeId, channel: 'qr', enabled: true },
      update: { enabled: true },
    });
    return { connected: true };
  }

  /** Отключение: коды столов перестают открывать меню, настройки сохраняются. */
  async disconnect(cafeId: string) {
    await this.prisma.qrMenuSettings.updateMany({ where: { cafeId, channel: 'qr' }, data: { enabled: false } });
    return { connected: false };
  }

  // ---- Настройки и оформление ----

  async adminSettings(cafeId: string, channel: MenuChannel = 'qr') {
    const [state, cafe, defaults] = await Promise.all([
      this.loadState(cafeId, channel),
      this.prisma.settings.findFirst({ where: { cafeId }, select: { cafeName: true } }),
      loadCafeProfile(this.prisma, cafeId),
    ]);
    const { row } = state;
    const text = Object.fromEntries(
      QR_MENU_TEXT_FIELDS.map((field) => [field, row?.[field] ?? '']),
    ) as Record<QrMenuTextField, string>;
    return {
      ...text,
      cafeName: cafe?.cafeName ?? '',
      displayName: row?.displayName ?? '',
      logoUrl: this.logoRef(state),
      /** Общие настройки заведения: гость видит их там, где в кабинете пусто. */
      defaults,
      accentColor: row?.accentColor ?? DEFAULT_ACCENT,
      language: row?.language ?? 'ru',
      reviewsEnabled: row?.reviewsEnabled ?? true,
      slides: state.slides,
    };
  }

  async updateSettings(cafeId: string, dto: UpdateQrMenuSettingsDto, channel: MenuChannel = 'qr') {
    const data: {
      displayName?: string | null;
      accentColor?: string;
      language?: string;
      reviewsEnabled?: boolean;
      logoData?: string | null;
    } & Partial<Record<QrMenuTextField, string | null>> = {};

    if (dto.displayName !== undefined) data.displayName = blankToNull(dto.displayName);
    if (dto.accentColor !== undefined) data.accentColor = dto.accentColor.toLowerCase();
    if (dto.language !== undefined) data.language = dto.language;
    if (dto.reviewsEnabled !== undefined) data.reviewsEnabled = dto.reviewsEnabled;
    for (const field of QR_MENU_TEXT_FIELDS) {
      const value = dto[field];
      if (value !== undefined) data[field] = blankToNull(value);
    }
    if (dto.logo !== undefined) {
      data.logoData = dto.logo === null || dto.logo.trim() === ''
        ? null
        : normalizeImage(dto.logo, MAX_LOGO_CHARS, 'Логотип');
    }

    await this.prisma.qrMenuSettings.upsert({
      where: { cafeId_channel: { cafeId, channel } },
      create: { cafeId, channel, ...data },
      update: { ...data },
    });
    return this.adminSettings(cafeId, channel);
  }

  async addSlide(cafeId: string, image: string, channel: MenuChannel = 'qr') {
    const imageData = normalizeImage(image, MAX_SLIDE_CHARS, 'Слайд');
    const current = await this.prisma.qrMenuSlide.aggregate({
      where: { cafeId, channel },
      _count: true,
      _max: { sortOrder: true },
    });
    if (current._count >= MAX_SLIDES) {
      throw new BadRequestException(`В слайдере может быть не больше ${MAX_SLIDES} картинок`);
    }
    await this.prisma.qrMenuSlide.create({
      data: { cafeId, channel, imageData, sortOrder: (current._max.sortOrder ?? -1) + 1 },
    });
    return this.adminSettings(cafeId, channel);
  }

  async removeSlide(cafeId: string, id: string, channel: MenuChannel = 'qr') {
    const removed = await this.prisma.qrMenuSlide.deleteMany({ where: { id, cafeId, channel } });
    if (removed.count === 0) throw new NotFoundException('Слайд не найден');
    return this.adminSettings(cafeId, channel);
  }

  async orderSlides(cafeId: string, ids: string[], channel: MenuChannel = 'qr') {
    await this.prisma.$transaction(
      unique(ids).map((id, index) =>
        this.prisma.qrMenuSlide.updateMany({ where: { id, cafeId, channel }, data: { sortOrder: index } }),
      ),
    );
    return this.adminSettings(cafeId, channel);
  }

  // ---- Меню для гостей: что показывать и в каком порядке ----

  async content(channel: MenuChannel = 'qr') {
    const [categories, dishes, flags] = await Promise.all([
      this.categories.findAll(),
      this.dishes.findAll({}),
      this.menuFlags(channel),
    ]);
    return {
      categories: sortForQr(categories, flags.categories)
        .map((category) => ({ ...category, qrVisible: flags.categories.get(category.id)?.qrVisible ?? true })),
      dishes: sortForQr(dishes, flags.dishes)
        .map((dish) => ({ ...dish, qrVisible: flags.dishes.get(dish.id)?.qrVisible ?? true })),
    };
  }

  async showCategory(id: string, visible: boolean, channel: MenuChannel = 'qr') {
    const updated = await this.prisma.category.updateMany({
      where: { id, ...visibleMenuCategory },
      data: { [FLAG_FIELDS[channel].visible]: visible },
    });
    if (updated.count === 0) throw new NotFoundException('Категория не найдена');
    return { id, qrVisible: visible };
  }

  async showDish(id: string, visible: boolean, channel: MenuChannel = 'qr') {
    const updated = await this.prisma.dish.updateMany({
      where: { id, ...visibleMenuDish },
      data: { [FLAG_FIELDS[channel].visible]: visible },
    });
    if (updated.count === 0) throw new NotFoundException('Блюдо не найдено');
    return { id, qrVisible: visible };
  }

  async orderMenu(dto: OrderQrMenuDto, channel: MenuChannel = 'qr') {
    const { sortOrder } = FLAG_FIELDS[channel];
    const categoryIds = unique(dto.categoryIds ?? []);
    const dishIds = unique(dto.dishIds ?? []);
    if (categoryIds.length === 0 && dishIds.length === 0) {
      throw new BadRequestException('Передайте порядок категорий или блюд');
    }
    await this.prisma.$transaction([
      ...categoryIds.map((id, index) =>
        this.prisma.category.updateMany({ where: { id }, data: { [sortOrder]: index } }),
      ),
      ...dishIds.map((id, index) =>
        this.prisma.dish.updateMany({ where: { id }, data: { [sortOrder]: index } }),
      ),
    ]);
    return { ok: true };
  }

  // ---- Статистика ----

  /** Гости (разные устройства) и просмотры меню за период, с рядом по дням и прошлым периодом. */
  async stats(cafeId: string, requestedDays?: number, channel: MenuChannel = 'qr') {
    const days = STATS_PERIODS.includes(Number(requestedDays)) ? Number(requestedDays) : 30;
    const today = cafeDay(new Date());
    // Конец периода — начало завтрашнего дня заведения (не включая).
    const end = new Date(`${today}T00:00:00.000+06:00`).getTime() + DAY_MS;
    const start = end - days * DAY_MS;
    const previousStart = start - days * DAY_MS;

    const [byDay, totals] = await Promise.all([
      this.prisma.$queryRaw<{ day: string; views: number; guests: number }[]>`
        SELECT to_char(created_at + interval '6 hours', 'YYYY-MM-DD') AS day,
               count(*)::int AS views,
               count(DISTINCT visitor_key)::int AS guests
        FROM qr_menu_visits
        WHERE cafe_id = ${cafeId}
          AND channel = ${channel}
          AND created_at >= ${sqlTimestamp(start)}::timestamp
          AND created_at < ${sqlTimestamp(end)}::timestamp
        GROUP BY 1`,
      this.prisma.$queryRaw<{ is_current: boolean; views: number; guests: number }[]>`
        SELECT (created_at >= ${sqlTimestamp(start)}::timestamp) AS is_current,
               count(*)::int AS views,
               count(DISTINCT visitor_key)::int AS guests
        FROM qr_menu_visits
        WHERE cafe_id = ${cafeId}
          AND channel = ${channel}
          AND created_at >= ${sqlTimestamp(previousStart)}::timestamp
          AND created_at < ${sqlTimestamp(end)}::timestamp
        GROUP BY 1`,
    ]);

    const dayRows = new Map(byDay.map((row) => [row.day, row]));
    const series = Array.from({ length: days }, (_, index) => {
      const date = cafeDay(new Date(start + index * DAY_MS));
      const row = dayRows.get(date);
      return { date, guests: row?.guests ?? 0, views: row?.views ?? 0 };
    });
    const current = totals.find((row) => row.is_current);
    const previous = totals.find((row) => !row.is_current);
    return {
      days,
      guests: current?.guests ?? 0,
      views: current?.views ?? 0,
      previousGuests: previous?.guests ?? 0,
      previousViews: previous?.views ?? 0,
      series,
    };
  }

  // ---- Отзывы ----

  async reviews(cafeId: string) {
    const [items, byRating] = await Promise.all([
      this.prisma.qrReview.findMany({
        where: { cafeId },
        orderBy: { createdAt: 'desc' },
        take: REVIEWS_LIST_LIMIT,
        select: { id: true, rating: true, text: true, authorName: true, tableNumber: true, isPublic: true, createdAt: true },
      }),
      this.prisma.qrReview.groupBy({ by: ['rating'], where: { cafeId }, _count: { _all: true } }),
    ]);
    const counts = [0, 0, 0, 0, 0];
    let total = 0;
    let sum = 0;
    for (const group of byRating) {
      if (group.rating < 1 || group.rating > 5) continue;
      counts[group.rating - 1] = group._count._all;
      total += group._count._all;
      sum += group.rating * group._count._all;
    }
    return { total, average: total ? Math.round((sum / total) * 10) / 10 : 0, counts, items };
  }

  /** Собирает ли заведение отзывы: выключатель один на оба меню и лежит в настройках QR-меню. */
  private async reviewsOn(cafeId: string): Promise<boolean> {
    const row = await this.prisma.qrMenuSettings.findUnique({
      where: { cafeId_channel: { cafeId, channel: 'qr' } },
      select: { reviewsEnabled: true },
    });
    return row?.reviewsEnabled ?? true;
  }

  /** Оценка заведения по всем отзывам: среднее и число оценок. */
  private async rating(cafeId: string) {
    const groups = await this.prisma.qrReview.groupBy({ by: ['rating'], where: { cafeId }, _count: { _all: true } });
    let ratings = 0;
    let sum = 0;
    for (const group of groups) {
      if (group.rating < 1 || group.rating > 5) continue;
      ratings += group._count._all;
      sum += group.rating * group._count._all;
    }
    return { average: ratings ? Math.round((sum / ratings) * 10) / 10 : 0, ratings };
  }

  /**
   * Экран «Отзывы» гостя — в меню стола и в онлайн-меню. В оценку идут все отзывы,
   * в список — только опубликованные и с текстом; стол и ключ гостя не отдаются.
   */
  async guestReviews(cafeId: string | null) {
    if (!cafeId || !(await this.reviewsOn(cafeId))) throw new NotFoundException('Заведение не показывает отзывы');
    const [rating, items] = await Promise.all([
      this.rating(cafeId),
      this.prisma.qrReview.findMany({
        where: { cafeId, isPublic: true, text: { not: null } },
        orderBy: { createdAt: 'desc' },
        take: GUEST_REVIEWS_LIMIT,
        select: { id: true, rating: true, text: true, authorName: true, createdAt: true },
      }),
    ]);
    return { ...rating, items };
  }

  async removeReview(cafeId: string, id: string) {
    const removed = await this.prisma.qrReview.deleteMany({ where: { id, cafeId } });
    if (removed.count === 0) throw new NotFoundException('Отзыв не найден');
    return { ok: true };
  }

  // ---- QR-коды столов ----

  async tables() {
    const halls = await this.prisma.hall.findMany({
      where: { isActive: true, NOT: { id: { startsWith: 'delivery-hall:' } } },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      select: {
        id: true,
        name: true,
        tables: {
          where: { isActive: true },
          orderBy: [{ sortOrder: 'asc' }, { number: 'asc' }],
          select: {
            id: true, number: true, name: true, seats: true, status: true, isActive: true, hallId: true, qrToken: true,
          },
        },
      },
    });
    return halls.filter((hall) => hall.tables.length > 0);
  }

  // ---- Гостевая страница (вызывается из QrService после определения кафе по столу) ----

  /** Оформление, контакты и флаг отзывов для гостя. Без настроек — значения по умолчанию. */
  async guestView(cafeId: string | null, cafeName: string, channel: MenuChannel = 'qr') {
    const [state, general] = await Promise.all([
      cafeId ? this.loadState(cafeId, channel) : { row: null, hasLogo: false, slides: [] },
      cafeId ? loadCafeProfile(this.prisma, cafeId) : null,
    ]);
    // Онлайн-меню открыто всем по ссылке: пароль Wi-Fi — только в меню стола.
    const infoFields = channel === 'qr'
      ? (['phone', 'email', 'address', 'city', 'postalCode', 'country', 'wifiName', 'wifiPassword'] as const)
      : (['phone', 'email', 'address', 'city', 'postalCode', 'country'] as const);
    // Чего нет в кабинете, берётся из общих настроек заведения.
    const row = { ...state.row, ...Object.fromEntries((['phone', 'address', 'instagram'] as const)
      .map((field) => [field, state.row?.[field] || general?.[field] || null])) } as Partial<SettingsRow>;
    const reviewsOn = cafeId ? (channel === 'qr' ? row.reviewsEnabled ?? true : await this.reviewsOn(cafeId)) : false;
    const socials = Object.fromEntries(
      SOCIAL_FIELDS.filter((field) => row[field]).map((field) => [field, row[field]]),
    );
    // Пустые поля не отдаём: гость видит только заполненное.
    const info: Partial<Record<QrMenuTextField, string | null>> = Object.fromEntries(
      infoFields.filter((field) => row[field]).map((field) => [field, row[field]]),
    );
    return {
      design: {
        name: row.displayName || cafeName,
        logoUrl: this.logoRef(state) ?? general?.logoUrl ?? null,
        accentColor: row.accentColor ?? DEFAULT_ACCENT,
        language: row.language ?? 'ru',
        slides: state.slides,
      },
      info: {
        ...info,
        ...(Object.keys(socials).length > 0 ? { socials } : {}),
      },
      // Оставить отзыв можно только в меню стола; смотреть оценку и отзывы — в обоих.
      reviewsEnabled: channel === 'qr' && reviewsOn,
      reviews: cafeId && reviewsOn ? await this.rating(cafeId) : null,
    };
  }

  /** Скрытые в кабинете категории и блюда убираются, остальное — в порядке из кабинета. */
  async applyToMenu<C extends { id: string }, D extends { id: string; categoryId: string }>(
    categories: C[],
    dishes: D[],
    channel: MenuChannel = 'qr',
  ) {
    const flags = await this.menuFlags(channel);
    const shownCategories = sortForQr(categories, flags.categories)
      .filter((category) => flags.categories.get(category.id)?.qrVisible ?? true);
    const shownIds = new Set(shownCategories.map((category) => category.id));
    return {
      categories: shownCategories,
      dishes: sortForQr(dishes, flags.dishes)
        .filter((dish) => shownIds.has(dish.categoryId) && (flags.dishes.get(dish.id)?.qrVisible ?? true)),
    };
  }

  /** Просмотр меню. Частые повторы с одного устройства за просмотр не считаются. */
  async recordVisit(cafeId: string | null, tableId: string | null, guestKey?: string, channel: MenuChannel = 'qr') {
    const visitorKey = guestKey?.trim();
    if (!cafeId || !visitorKey) return { ok: true };
    const recent = await this.prisma.qrMenuVisit.findFirst({
      where: { cafeId, channel, tableId, visitorKey, createdAt: { gte: new Date(Date.now() - VISIT_DEDUPE_MS) } },
      select: { id: true },
    });
    if (!recent) {
      await this.prisma.qrMenuVisit.create({ data: { cafeId, channel, tableId, visitorKey } });
    }
    return { ok: true };
  }

  async addReview(table: { id: string; number: number; cafeId: string | null }, dto: QrReviewDto) {
    const cafeId = table.cafeId;
    if (!cafeId) throw new ForbiddenException('Отзывы недоступны');
    const settings = await this.prisma.qrMenuSettings.findUnique({
      where: { cafeId_channel: { cafeId, channel: 'qr' } },
      select: { reviewsEnabled: true },
    });
    if (settings && !settings.reviewsEnabled) throw new ForbiddenException('Заведение не собирает отзывы');

    const guestKey = dto.guestKey.trim();
    if (!guestKey) throw new BadRequestException('Откройте меню заново и попробуйте ещё раз');
    const since = new Date(Date.now() - DAY_MS);
    const [byGuest, byTable] = await Promise.all([
      this.prisma.qrReview.count({ where: { cafeId, guestKey, createdAt: { gte: since } } }),
      this.prisma.qrReview.count({ where: { cafeId, tableId: table.id, createdAt: { gte: since } } }),
    ]);
    if (byGuest >= REVIEWS_PER_GUEST_PER_DAY || byTable >= REVIEWS_PER_TABLE_PER_DAY) {
      throw new HttpException('Вы уже оставили отзыв. Спасибо!', HttpStatus.TOO_MANY_REQUESTS);
    }

    await this.prisma.qrReview.create({
      data: {
        cafeId,
        tableId: table.id,
        tableNumber: table.number,
        guestKey,
        rating: dto.rating,
        text: blankToNull(dto.text),
        authorName: blankToNull(dto.authorName),
      },
    });
    return { ok: true };
  }

  /** Логотип по непрозрачному ID настроек: картинку запрашивает <img>, без JWT и контекста кафе. */
  async logoImage(ref: string) {
    const row = await this.prisma.qrMenuSettings.findUnique({ where: { id: ref }, select: { logoData: true } });
    return decodeDishImage(row?.logoData ?? null);
  }

  async slideImage(id: string) {
    const row = await this.prisma.qrMenuSlide.findUnique({ where: { id }, select: { imageData: true } });
    return decodeDishImage(row?.imageData ?? null);
  }

  // ---- helpers ----

  private async loadState(cafeId: string, channel: MenuChannel) {
    const [row, logos, slides] = await Promise.all([
      this.prisma.qrMenuSettings.findUnique({ where: { cafeId_channel: { cafeId, channel } }, select: settingsSelect }),
      this.prisma.qrMenuSettings.count({ where: { cafeId, channel, logoData: { not: null } } }),
      this.prisma.qrMenuSlide.findMany({
        where: { cafeId, channel },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        select: { id: true },
      }),
    ]);
    return {
      row,
      hasLogo: logos > 0,
      // Картинка слайда не меняется после загрузки — ссылка кэшируется навсегда.
      slides: slides.map((slide) => ({ id: slide.id, imageUrl: `/public/qr-menu/slides/${slide.id}` })),
    };
  }

  private logoRef(state: { row: SettingsRow | null; hasLogo: boolean }) {
    if (!state.row || !state.hasLogo) return null;
    return `/public/qr-menu/logo/${state.row.id}?v=${state.row.updatedAt.getTime()}`;
  }

  /** Видимость и порядок для канала — под общими именами qrVisible / qrSortOrder. */
  private async menuFlags(channel: MenuChannel): Promise<{ categories: QrFlags; dishes: QrFlags }> {
    const select = { id: true, qrVisible: true, qrSortOrder: true, onlineVisible: true, onlineSortOrder: true } as const;
    const [categories, dishes] = await Promise.all([
      this.prisma.category.findMany({ where: visibleMenuCategory, select }),
      this.prisma.dish.findMany({ where: visibleMenuDish, select }),
    ]);
    const fields = FLAG_FIELDS[channel];
    const byId = (rows: typeof categories): QrFlags =>
      new Map(rows.map((row) => [row.id, { qrVisible: row[fields.visible], qrSortOrder: row[fields.sortOrder] }]));
    return { categories: byId(categories), dishes: byId(dishes) };
  }
}

/** Заданный в кабинете порядок идёт первым; остальное остаётся в обычном порядке меню. */
function sortForQr<T extends { id: string }>(items: T[], flags: QrFlags): T[] {
  const position = (item: T) => flags.get(item.id)?.qrSortOrder ?? Number.POSITIVE_INFINITY;
  return [...items].sort((a, b) => {
    const left = position(a);
    const right = position(b);
    return left === right ? 0 : left < right ? -1 : 1;
  });
}

function blankToNull(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function unique(ids: string[]): string[] {
  return [...new Set(ids)];
}

function normalizeImage(input: string, maxChars: number, label: string): string {
  const trimmed = input.trim();
  if (!IMAGE_DATA_URL_RE.test(trimmed)) {
    throw new BadRequestException(`${label}: загрузите картинку PNG, JPG или WEBP`);
  }
  if (trimmed.length > maxChars) {
    throw new BadRequestException(`${label}: картинка слишком большая — уменьшите её`);
  }
  return trimmed;
}

/** Календарный день заведения (UTC+6) в формате YYYY-MM-DD. */
function cafeDay(date: Date): string {
  return new Date(date.getTime() + CAFE_UTC_OFFSET_MS).toISOString().slice(0, 10);
}

/** Момент времени как UTC-строка для сравнения с колонкой timestamp без часового пояса. */
function sqlTimestamp(ms: number): string {
  return new Date(ms).toISOString().replace('T', ' ').replace('Z', '');
}
