import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { DishesService } from '../dishes/dishes.service';
import { CategoriesService } from '../categories/categories.service';
import { setCafeId } from '../tenant/tenant-context';
import { assertCafeActive } from '../platform/cafe-status';
import { QrMenuService } from './qr-menu.service';
import { ONLINE_MENU_SLUG_RE } from './qr-menu.dto';

const CHANNEL = 'online' as const;
const SLUG_MAX = 40;
const SLUG_MIN = 3;
const SLUG_ATTEMPTS = 6;
/** Что переносится из QR-меню при первом подключении. */
const COPIED_FIELDS = [
  'displayName', 'logoData', 'accentColor', 'language', 'phone', 'email', 'address', 'city', 'postalCode', 'country',
  'instagram', 'facebook', 'tiktok', 'telegram', 'twitter', 'youtube',
] as const;

/** Буквы названия заведения → латиница для адреса страницы. */
const TRANSLIT: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm',
  н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch',
  ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya', ң: 'n', ө: 'o', ү: 'u',
};

/**
 * Приложение «Онлайн-меню»: то же гостевое меню, что и по QR-коду стола, но по постоянной
 * ссылке /m/<адрес> — для профиля в соцсетях. Только просмотр: без стола, корзины и заказа.
 * Подключается владельцем бесплатно; оформление и меню настраиваются отдельно от QR-меню
 * (канал online в QrMenuService), при первом подключении копируются из него.
 */
@Injectable()
export class OnlineMenuService {
  constructor(
    private prisma: PrismaService,
    private settings: SettingsService,
    private dishes: DishesService,
    private categories: CategoriesService,
    private qrMenu: QrMenuService,
  ) {}

  // ---- Кабинет ----

  async status(cafeId: string) {
    const row = await this.row(cafeId);
    return { connected: !!row?.enabled, slug: row?.slug ?? null };
  }

  /** Кабинет онлайн-меню открыт только подключившему его заведению. */
  async assertConnected(cafeId: string) {
    const row = await this.row(cafeId);
    if (!row?.enabled) throw new ForbiddenException('Онлайн-меню не подключено');
  }

  /**
   * Подключение. В первый раз оформление, слайды, видимость и порядок блюд берутся из QR-меню,
   * чтобы не настраивать всё заново; повторное подключение возвращает прежние настройки и адрес.
   */
  async connect(cafeId: string) {
    const existing = await this.row(cafeId);
    if (existing) {
      const slug = existing.slug ?? await this.freeSlug(cafeId);
      if (!existing.enabled || !existing.slug) {
        await this.prisma.qrMenuSettings.update({ where: { id: existing.id }, data: { enabled: true, slug } });
      }
      return { connected: true, slug };
    }

    const [source, slides] = await Promise.all([
      this.prisma.qrMenuSettings.findUnique({ where: { cafeId_channel: { cafeId, channel: 'qr' } } }),
      this.prisma.qrMenuSlide.findMany({
        where: { cafeId, channel: 'qr' },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        select: { imageData: true, sortOrder: true },
      }),
    ]);
    // Wi-Fi и отзывы остаются только в меню стола.
    const design = source ? Object.fromEntries(COPIED_FIELDS.map((field) => [field, source[field]])) : {};

    for (let attempt = 0; ; attempt += 1) {
      const slug = await this.freeSlug(cafeId);
      try {
        await this.prisma.$transaction([
          this.prisma.qrMenuSettings.create({ data: { ...design, cafeId, channel: CHANNEL, enabled: true, slug } }),
          ...(slides.length > 0
            ? [this.prisma.qrMenuSlide.createMany({ data: slides.map((slide) => ({ ...slide, cafeId, channel: CHANNEL })) })]
            : []),
          this.prisma.$executeRaw`
            UPDATE categories SET online_visible = qr_visible, online_sort_order = qr_sort_order WHERE cafe_id = ${cafeId}`,
          this.prisma.$executeRaw`
            UPDATE dishes SET online_visible = qr_visible, online_sort_order = qr_sort_order WHERE cafe_id = ${cafeId}`,
        ]);
        return { connected: true, slug };
      } catch (error) {
        // Адрес успело занять другое заведение — подбираем следующий.
        if (!isUniqueViolation(error) || attempt >= SLUG_ATTEMPTS) throw error;
        // Подключили из другой вкладки — строка уже есть.
        const raced = await this.row(cafeId);
        if (raced) return { connected: raced.enabled, slug: raced.slug };
      }
    }
  }

  /** Отключение: ссылка перестаёт открываться, настройки и адрес сохраняются. */
  async disconnect(cafeId: string) {
    await this.prisma.qrMenuSettings.updateMany({ where: { cafeId, channel: CHANNEL }, data: { enabled: false } });
    return this.status(cafeId);
  }

  async updateSlug(cafeId: string, requested: string) {
    const slug = requested.trim().toLowerCase();
    const row = await this.row(cafeId);
    if (!row?.enabled) throw new ForbiddenException('Онлайн-меню не подключено');
    if (row.slug !== slug) {
      try {
        await this.prisma.qrMenuSettings.update({ where: { id: row.id }, data: { slug } });
      } catch (error) {
        if (isUniqueViolation(error)) throw new ConflictException('Этот адрес уже занят — выберите другой');
        throw error;
      }
    }
    return { connected: true, slug };
  }

  // ---- Гостевая страница ----

  /** Меню по адресу страницы: оформление, категории и блюда, которые владелец оставил видимыми. */
  async publicMenu(slug: string) {
    const cafeId = await this.resolveCafe(slug);
    const [settings, categories, dishes] = await Promise.all([
      this.settings.getPublic(),
      this.categories.findAll(),
      this.dishes.findAll({}),
    ]);
    const [view, shown] = await Promise.all([
      this.qrMenu.guestView(cafeId, settings.cafeName, CHANNEL),
      this.qrMenu.applyToMenu(categories, dishes, CHANNEL),
    ]);
    return {
      cafe: { name: settings.cafeName, address: view.info.address ?? '', phone: view.info.phone ?? '' },
      // Онлайн-меню не привязано к столу: гость только смотрит, заказа и геопроверки нет.
      table: null,
      geo: { required: false, radius: 0 },
      ...view,
      categories: shown.categories,
      dishes: shown.dishes,
    };
  }

  /** Оценка заведения и отзывы гостей — только просмотр: отзыв оставляют в меню стола. */
  async publicReviews(slug: string) {
    return this.qrMenu.guestReviews(await this.resolveCafe(slug));
  }

  async recordVisit(slug: string, guestKey?: string) {
    const cafeId = await this.resolveCafe(slug);
    return this.qrMenu.recordVisit(cafeId, null, guestKey, CHANNEL);
  }

  // ---- helpers ----

  private row(cafeId: string) {
    return this.prisma.qrMenuSettings.findUnique({
      where: { cafeId_channel: { cafeId, channel: CHANNEL } },
      select: { id: true, enabled: true, slug: true },
    });
  }

  /** Кафе по адресу страницы. Запрос без логина: дальше всё скоупится по найденному кафе. */
  private async resolveCafe(slug: string) {
    const key = slug.trim().toLowerCase();
    const row = ONLINE_MENU_SLUG_RE.test(key)
      ? await this.prisma.qrMenuSettings.findUnique({ where: { slug: key }, select: { cafeId: true, channel: true, enabled: true } })
      : null;
    if (!row || row.channel !== CHANNEL || !row.enabled) throw new NotFoundException('Меню не найдено или отключено');
    await assertCafeActive(this.prisma, row.cafeId);
    setCafeId(row.cafeId);
    return row.cafeId;
  }

  /** Свободный адрес из названия заведения: asman, asman-2, asman-3… */
  private async freeSlug(cafeId: string) {
    const [design, cafe] = await Promise.all([
      this.prisma.qrMenuSettings.findUnique({
        where: { cafeId_channel: { cafeId, channel: 'qr' } },
        select: { displayName: true },
      }),
      this.prisma.settings.findFirst({ where: { cafeId }, select: { cafeName: true } }),
    ]);
    const base = slugify(design?.displayName || cafe?.cafeName || '');
    // Адреса других заведений: сырой запрос, потому что обычные скоупятся текущим кафе.
    const taken = new Set(
      (await this.prisma.$queryRaw<{ slug: string }[]>`
        SELECT slug FROM qr_menu_settings WHERE slug LIKE ${`${base}%`} AND cafe_id <> ${cafeId}`).map((row) => row.slug),
    );
    if (!taken.has(base)) return base;
    for (let index = 2; ; index += 1) {
      const candidate = `${base.slice(0, SLUG_MAX - String(index).length - 1)}-${index}`;
      if (!taken.has(candidate)) return candidate;
    }
  }
}

function slugify(name: string): string {
  const latin = [...name.toLowerCase()].map((char) => TRANSLIT[char] ?? char).join('');
  const slug = latin.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, SLUG_MAX).replace(/-+$/, '');
  return slug.length >= SLUG_MIN ? slug : slug ? `${slug}-menu` : 'menu';
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}
