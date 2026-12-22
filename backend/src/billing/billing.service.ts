import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  BillingInvoiceStatus, CafeOwnership, CafeProductStatus, CafeStatus, Prisma,
  type BillingInvoice, type BillingInvoiceLine, type BillingProduct, type Cafe, type CafeBillingProduct,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AI_PLAN_NAMES, proPriceSom, tariffFromRow } from '../edu-ai/ai-pricing';
import type {
  CreateBillingInvoiceDto, PayBillingInvoiceDto, UpdateBillingPayerDto, UpdateBillingProductDto,
  UpdateBillingSettingsDto, UpdateCafePlanDto, UpdateCafeProductDto, CreateBillingProductDto,
} from './billing.dto';

/** Основной продукт платформы: строка «EDU POS» в подписках и счетах. */
export const MAIN_PRODUCT_NAME = 'EDU POS';

/**
 * Статус основного тарифа: lifetime — лицензия навсегда; trial / trial_ended — пробный период идёт или кончился,
 * а оплаты ещё не было; active — оплачено (или биллинг для кафе не заведён); expired — «оплачено до» прошло;
 * suspended — кафе приостановлено.
 */
export type PlanState = 'lifetime' | 'trial' | 'trial_ended' | 'active' | 'expired' | 'suspended';

/** Статус доп. продукта у кафе; soon — продукт в каталоге «скоро», подключить его пока нельзя. */
export type ProductState = 'trial' | 'trial_ended' | 'active' | 'disabled' | 'not_connected' | 'soon';

type InvoiceWithLines = BillingInvoice & { lines: BillingInvoiceLine[] };
type DraftLine = {
  kind: 'plan' | 'product' | 'custom'; productId: string | null; title: string; months: number; unitPrice: Prisma.Decimal; amount: Prisma.Decimal;
  /** План продукта с планами (EDU AI: basic | pro). */
  variant?: string | null;
};

/** Продукт EDU AI: у него два плана, «Базовый» (цена каталога) и «Про». */
const AI_PRODUCT = 'edu_ai';

/** Счёт за продукт с выбранным планом: своя цена, своё название строки, начало периода. */
export interface ProductInvoiceOptions {
  variant?: string;
  unitPrice?: number;
  title?: string;
  /** Период начинается сейчас, а не после уже оплаченного (переход на план дороже). */
  startNow?: boolean;
}

const ZERO = new Prisma.Decimal(0);
const DAY = 24 * 60 * 60 * 1000;

function addMonths(date: Date, months: number): Date {
  const next = new Date(date);
  const day = next.getDate();
  next.setMonth(next.getMonth() + months);
  // 31 января + 1 месяц → последний день февраля, а не 3 марта.
  if (next.getDate() < day) next.setDate(0);
  return next;
}

const later = (a: Date | null | undefined, b: Date) => (a && a.getTime() > b.getTime() ? a : b);
const money = (value: Prisma.Decimal) => value.toFixed(2);
const optionalText = (value: string | null | undefined) => (value == null ? value : value.trim() || null);

export function planState(cafe: Pick<Cafe, 'ownership' | 'status' | 'paidUntil' | 'trialEndsAt'>, now = new Date()): PlanState {
  if (cafe.ownership === CafeOwnership.lifetime) return 'lifetime';
  if (cafe.status === CafeStatus.suspended) return 'suspended';
  if (cafe.paidUntil && cafe.paidUntil >= now) return 'active';
  if (cafe.trialEndsAt && cafe.trialEndsAt >= now) return 'trial';
  if (cafe.paidUntil) return 'expired';
  if (cafe.trialEndsAt) return 'trial_ended';
  return 'active';
}

/**
 * Оплата подписки: тариф кафе, доп. продукты, счета и реквизиты для оплаты.
 * Владелец видит и печатает счета; выставляет их и отмечает оплаченными супер-админ (/platform).
 * Все запросы скоупятся явным cafeId: таблицы биллинга не входят в авто-скоуп арендатора.
 */
@Injectable()
export class BillingService {
  constructor(private readonly prisma: PrismaService) {}

  private async requireCafe(cafeId: string) {
    const cafe = await this.prisma.cafe.findUnique({ where: { id: cafeId } });
    if (!cafe) throw new NotFoundException('Кафе не найдено');
    return cafe;
  }

  /** Какие приложения раздела «Приложения» подключены у кафе: qr | online | atlas | queue | ai | ordo. */
  private async connectedApps(cafeId: string): Promise<Set<string>> {
    const [menus, settings, atlas, ai, loyalty] = await Promise.all([
      this.prisma.qrMenuSettings.findMany({ where: { cafeId, enabled: true }, select: { channel: true } }),
      this.prisma.settings.findFirst({ where: { cafeId }, select: { queueDisplayEnabled: true } }),
      this.prisma.atlasLink.findUnique({ where: { cafeId }, select: { id: true } }),
      this.prisma.aiCafeSettings.findUnique({ where: { cafeId }, select: { connected: true } }),
      this.prisma.loyaltySettings.findUnique({ where: { cafeId }, select: { connected: true } }),
    ]);
    const apps = new Set<string>(menus.map((menu) => (menu.channel === 'online' ? 'online' : 'qr')));
    if (settings?.queueDisplayEnabled) apps.add('queue');
    if (atlas) apps.add('atlas');
    if (ai?.connected) apps.add('ai');
    if (loyalty?.connected) apps.add('ordo');
    return apps;
  }

  /** Весь каталог глазами кафе: подключён ли продукт, его статус и цена для этого кафе. */
  private async cafeProducts(cafeId: string, now: Date) {
    const [catalog, rows, apps] = await Promise.all([
      this.prisma.billingProduct.findMany({ orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] }),
      this.prisma.cafeBillingProduct.findMany({ where: { cafeId } }),
      this.connectedApps(cafeId),
    ]);
    const byProduct = new Map(rows.map((row) => [row.productId, row]));
    return this.withPlans(cafeId, catalog.map((product) => this.productView(product, byProduct.get(product.id), apps, now)));
  }

  /**
   * EDU AI продлевается на том плане, который оплачен последним: у «Про» в обычном счёте своя цена и название.
   * Своя цена кафе задаёт цену «Базового»; бесплатному кафе счёт за EDU AI не нужен вовсе.
   */
  private async withPlans(cafeId: string, products: ReturnType<BillingService['productView']>[]) {
    const ai = products.find((product) => product.code === AI_PRODUCT);
    if (!ai || ai.free) return products;
    const last = await this.prisma.billingInvoiceLine.findFirst({
      where: { productId: ai.id, invoice: { cafeId, status: { not: BillingInvoiceStatus.cancelled } } },
      orderBy: { invoice: { periodEnd: 'desc' } },
      select: { variant: true },
    });
    if (last?.variant !== 'pro') return products;
    const tariff = tariffFromRow(await this.prisma.platformAiSettings.findUnique({ where: { id: 'default' } }));
    const price = new Prisma.Decimal(proPriceSom(tariff));
    return products.map((product) => product === ai
      ? { ...product, name: `${product.name} · ${AI_PLAN_NAMES.pro}`, price: money(price), free: price.lte(0), variant: 'pro', billable: product.billable && price.gt(0) }
      : product);
  }

  private productView(product: BillingProduct, row: CafeBillingProduct | undefined, apps: Set<string>, now: Date) {
    // Продукт-приложение подключено, только пока приложение подключено в «Приложениях»;
    // остальные (EDU AI, лояльность) — когда платформа завела им строку у кафе.
    const connected = product.appKey ? apps.has(product.appKey) : !!row;
    const price = row?.priceMonthly ?? product.priceMonthly;
    let state: ProductState;
    if (!connected) state = product.isAvailable ? 'not_connected' : 'soon';
    else if (row?.status === CafeProductStatus.disabled) state = 'disabled';
    else if (row?.status === CafeProductStatus.trial) state = row.trialEndsAt && row.trialEndsAt < now ? 'trial_ended' : 'trial';
    else state = 'active';
    return {
      id: product.id,
      code: product.code,
      name: product.name,
      description: product.description,
      appKey: product.appKey,
      isAvailable: product.isAvailable,
      trialDays: product.trialDays,
      catalogPrice: money(product.priceMonthly),
      customPrice: row?.priceMonthly != null ? money(row.priceMonthly) : null,
      price: money(price),
      free: price.lte(0),
      state,
      connected: state === 'trial' || state === 'trial_ended' || state === 'active',
      // Идёт ли продукт в счёт: подключён, платный и пробный период не идёт.
      billable: (state === 'active' || state === 'trial_ended') && price.gt(0),
      trialEndsAt: row?.trialEndsAt ?? null,
      paidUntil: row?.paidUntil ?? null,
      overridden: !!row,
      variant: null as string | null,
    };
  }

  /**
   * До какой даты период уже покрыт неотменёнными обычными счетами кафе (оплаченными и ждущими оплаты).
   * Счёт владельца за один продукт (scope = product) период обычных счетов не сдвигает.
   */
  private async billedUntil(cafeId: string) {
    const last = await this.prisma.billingInvoice.aggregate({
      where: { cafeId, scope: 'regular', status: { not: BillingInvoiceStatus.cancelled } },
      _max: { periodEnd: true },
    });
    return last._max.periodEnd ?? null;
  }

  /**
   * Позиции следующего счёта: основной тариф (только у подписки) и платные подключённые продукты.
   * Новый период продолжает уже выставленный или оплаченный: два счёта подряд не берут один месяц дважды.
   */
  private draftInvoice(cafe: Cafe, products: Awaited<ReturnType<BillingService['cafeProducts']>>, months: number, now: Date, billedUntil: Date | null) {
    const subscription = cafe.ownership === CafeOwnership.subscription;
    const periodStart = later(billedUntil, subscription ? later(cafe.paidUntil, now) : now);
    const periodEnd = addMonths(periodStart, months);
    const lines: DraftLine[] = [];
    if (subscription && cafe.planPrice.gt(0)) {
      lines.push({
        kind: 'plan', productId: null, title: `${MAIN_PRODUCT_NAME} · Тариф ${cafe.planName}`, months,
        unitPrice: cafe.planPrice, amount: cafe.planPrice.mul(months),
      });
    }
    for (const product of products) {
      if (!product.billable) continue;
      // Продукт уже оплачен дальше начала периода (владелец оплатил его отдельным счётом) — второй раз не берём.
      if (product.paidUntil && product.paidUntil.getTime() > periodStart.getTime()) continue;
      const unitPrice = new Prisma.Decimal(product.price);
      lines.push({ kind: 'product', productId: product.id, title: product.name, months, unitPrice, amount: unitPrice.mul(months), variant: product.variant });
    }
    const total = lines.reduce((sum, line) => sum.add(line.amount), ZERO);
    return { periodStart, periodEnd, lines, total };
  }

  private invoiceView(invoice: InvoiceWithLines, now = new Date()) {
    return {
      id: invoice.id,
      number: invoice.number,
      status: invoice.status,
      overdue: invoice.status === BillingInvoiceStatus.pending && invoice.dueDate < now,
      issuedAt: invoice.issuedAt,
      dueDate: invoice.dueDate,
      periodStart: invoice.periodStart,
      periodEnd: invoice.periodEnd,
      total: money(invoice.total),
      comment: invoice.comment,
      paidAt: invoice.paidAt,
      paymentNote: invoice.paymentNote,
      cancelledAt: invoice.cancelledAt,
      lines: [...invoice.lines].sort((a, b) => a.sortOrder - b.sortOrder).map((line) => ({
        id: line.id, kind: line.kind, title: line.title, months: line.months, variant: line.variant,
        unitPrice: money(line.unitPrice), amount: money(line.amount),
      })),
    };
  }

  private payerView(cafe: Cafe) {
    return {
      name: cafe.billingPayerName,
      inn: cafe.billingPayerInn,
      address: cafe.billingPayerAddress,
      email: cafe.billingEmail,
      phone: cafe.billingPhone,
    };
  }

  /** Реквизиты для оплаты. Пока супер-админ их не заполнил — пустые поля и срок оплаты 5 дней. */
  async paymentSettings() {
    const row = await this.prisma.platformBillingSettings.findUnique({ where: { id: 'default' } });
    return {
      recipientName: row?.recipientName ?? null,
      recipientInn: row?.recipientInn ?? null,
      bankName: row?.bankName ?? null,
      bankBik: row?.bankBik ?? null,
      bankAccount: row?.bankAccount ?? null,
      qrImage: row?.qrImage ?? null,
      managerName: row?.managerName ?? null,
      managerPhone: row?.managerPhone ?? null,
      paymentNote: row?.paymentNote ?? null,
      dueDays: row?.dueDays ?? 5,
    };
  }

  /** «Обзор»: тариф, продукты, текущий счёт, реквизиты для оплаты и плательщик. */
  async overview(cafeId: string) {
    const now = new Date();
    const cafe = await this.requireCafe(cafeId);
    const [products, invoices, payment, billedUntil] = await Promise.all([
      this.cafeProducts(cafeId, now),
      this.prisma.billingInvoice.findMany({
        where: { cafeId, status: { not: BillingInvoiceStatus.cancelled } },
        include: { lines: true },
        orderBy: { issuedAt: 'desc' },
        take: 50,
      }),
      this.paymentSettings(),
      this.billedUntil(cafeId),
    ]);
    const pending = invoices.filter((invoice) => invoice.status === BillingInvoiceStatus.pending)
      .sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime());
    // На «Обзоре» — самый срочный неоплаченный счёт, а без долгов — последний оплаченный.
    const current = pending[0] ?? invoices.find((invoice) => invoice.status === BillingInvoiceStatus.paid) ?? null;
    const subscription = cafe.ownership === CafeOwnership.subscription;
    const draft = this.draftInvoice(cafe, products, 1, now, billedUntil);
    return {
      cafe: { id: cafe.id, name: cafe.name, status: cafe.status, suspendedReason: cafe.suspendedReason },
      ownership: cafe.ownership,
      plan: {
        product: MAIN_PRODUCT_NAME,
        name: cafe.planName,
        // У лицензии навсегда цена основного тарифа не показывается и не берётся.
        price: subscription ? money(cafe.planPrice) : null,
        state: planState(cafe, now),
        trialEndsAt: cafe.trialEndsAt,
        paidUntil: subscription ? cafe.paidUntil : null,
      },
      products,
      // Сколько стоит месяц: тариф подписки и платные подключённые продукты.
      monthlyTotal: money(draft.total),
      nextInvoice: {
        periodStart: draft.periodStart,
        periodEnd: draft.periodEnd,
        total: money(draft.total),
        lines: draft.lines.map((line) => ({ ...line, unitPrice: money(line.unitPrice), amount: money(line.amount) })),
      },
      currentInvoice: current ? this.invoiceView(current, now) : null,
      pendingCount: pending.length,
      pendingTotal: money(pending.reduce((sum, invoice) => sum.add(invoice.total), ZERO)),
      payer: this.payerView(cafe),
      payment,
    };
  }

  /** Счета кафе, новые сверху. Отменённые видит только платформа. */
  async invoices(cafeId: string, withCancelled = false) {
    const now = new Date();
    const rows = await this.prisma.billingInvoice.findMany({
      where: { cafeId, ...(withCancelled ? {} : { status: { not: BillingInvoiceStatus.cancelled } }) },
      include: { lines: true },
      orderBy: { issuedAt: 'desc' },
    });
    return rows.map((invoice) => this.invoiceView(invoice, now));
  }

  async updatePayer(cafeId: string, dto: UpdateBillingPayerDto) {
    await this.requireCafe(cafeId);
    const cafe = await this.prisma.cafe.update({
      where: { id: cafeId },
      data: {
        billingPayerName: optionalText(dto.name),
        billingPayerInn: optionalText(dto.inn),
        billingPayerAddress: optionalText(dto.address),
        billingEmail: optionalText(dto.email),
        billingPhone: optionalText(dto.phone),
      },
    });
    return this.payerView(cafe);
  }

  // ---------- Платформа ----------

  /** Карточка оплаты кафе для супер-админа: обзор и все счета, включая отменённые. */
  async platformCafe(cafeId: string) {
    const [overview, invoices] = await Promise.all([this.overview(cafeId), this.invoices(cafeId, true)]);
    return { ...overview, invoices };
  }

  /** Вид владения, тариф, цена и пробный период основного тарифа. */
  async updatePlan(cafeId: string, dto: UpdateCafePlanDto) {
    await this.requireCafe(cafeId);
    await this.prisma.cafe.update({
      where: { id: cafeId },
      data: {
        ...(dto.ownership ? { ownership: dto.ownership } : {}),
        ...(dto.planName !== undefined ? { planName: dto.planName.trim() || 'Стандарт' } : {}),
        ...(dto.planPrice !== undefined ? { planPrice: new Prisma.Decimal(dto.planPrice) } : {}),
        ...(dto.trialEndsAt !== undefined ? { trialEndsAt: dto.trialEndsAt ? new Date(dto.trialEndsAt) : null } : {}),
      },
    });
    return this.platformCafe(cafeId);
  }

  /** Статус, своя цена и пробный период доп. продукта у кафе. */
  async updateCafeProduct(cafeId: string, productId: string, dto: UpdateCafeProductDto) {
    await this.requireCafe(cafeId);
    const product = await this.prisma.billingProduct.findUnique({ where: { id: productId } });
    if (!product) throw new NotFoundException('Продукт не найден');
    const existing = await this.prisma.cafeBillingProduct.findUnique({ where: { cafeId_productId: { cafeId, productId } } });
    const status = dto.status ?? existing?.status ?? CafeProductStatus.active;
    let trialEndsAt = dto.trialEndsAt !== undefined ? (dto.trialEndsAt ? new Date(dto.trialEndsAt) : null) : existing?.trialEndsAt ?? null;
    if (status === CafeProductStatus.trial && !trialEndsAt) {
      trialEndsAt = new Date(Date.now() + (product.trialDays || 14) * DAY);
    }
    const priceMonthly = dto.priceMonthly !== undefined
      ? (dto.priceMonthly == null ? null : new Prisma.Decimal(dto.priceMonthly))
      : existing?.priceMonthly ?? null;
    const disabledAt = status === CafeProductStatus.disabled ? existing?.disabledAt ?? new Date() : null;
    await this.prisma.cafeBillingProduct.upsert({
      where: { cafeId_productId: { cafeId, productId } },
      create: { cafeId, productId, status, priceMonthly, trialEndsAt, disabledAt },
      update: { status, priceMonthly, trialEndsAt, disabledAt },
    });
    return this.platformCafe(cafeId);
  }

  /** Убрать настройки продукта у кафе: снова цена каталога и статус по подключению приложения. */
  async resetCafeProduct(cafeId: string, productId: string) {
    await this.prisma.cafeBillingProduct.deleteMany({ where: { cafeId, productId } });
    return this.platformCafe(cafeId);
  }

  /** Выставить счёт на N месяцев по текущему тарифу и платным продуктам (плюс разовая позиция). */
  async createInvoice(cafeId: string, dto: CreateBillingInvoiceDto, adminName?: string) {
    const now = new Date();
    const cafe = await this.requireCafe(cafeId);
    const months = dto.months ?? 1;
    const [products, billedUntil] = await Promise.all([this.cafeProducts(cafeId, now), this.billedUntil(cafeId)]);
    const draft = this.draftInvoice(cafe, products, months, now, billedUntil);
    const lines = [...draft.lines];
    const customTitle = dto.customTitle?.trim();
    if (customTitle && dto.customAmount != null && dto.customAmount > 0) {
      const amount = new Prisma.Decimal(dto.customAmount);
      lines.push({ kind: 'custom', productId: null, title: customTitle, months: 1, unitPrice: amount, amount });
    }
    const total = lines.reduce((sum, line) => sum.add(line.amount), ZERO);
    if (!lines.length || total.lte(0)) {
      throw new BadRequestException(cafe.ownership === CafeOwnership.lifetime
        ? 'Нечего выставлять: у лицензии навсегда в счёт идут только платные доп. продукты, а их нет'
        : 'Нечего выставлять: цена тарифа 0 и платных доп. продуктов нет');
    }
    const { dueDays } = await this.paymentSettings();
    const dueDate = dto.dueDate ? new Date(dto.dueDate) : new Date(now.getTime() + dueDays * DAY);
    const invoice = await this.prisma.billingInvoice.create({
      data: {
        cafeId,
        dueDate,
        periodStart: draft.periodStart,
        periodEnd: draft.periodEnd,
        total,
        comment: optionalText(dto.comment) ?? null,
        createdBy: adminName ?? null,
        lines: {
          create: lines.map((line, index) => ({
            kind: line.kind, productId: line.productId, title: line.title, months: line.months,
            unitPrice: line.unitPrice, amount: line.amount, sortOrder: index, variant: line.variant ?? null,
          })),
        },
      },
      include: { lines: true },
    });
    return this.invoiceView(invoice, now);
  }

  /**
   * Счёт владельца за один платный продукт на месяц (EDU AI: «Перейти на платное использование»).
   * Повторный запрос возвращает уже выставленный неоплаченный счёт, а не создаёт второй.
   */
  async createProductInvoice(cafeId: string, productCode: string, createdBy?: string, options: ProductInvoiceOptions = {}) {
    const now = new Date();
    await this.requireCafe(cafeId);
    const product = await this.prisma.billingProduct.findUnique({ where: { code: productCode } });
    if (!product || !product.isAvailable) throw new NotFoundException('Продукт не найден');
    const row = await this.prisma.cafeBillingProduct.findUnique({ where: { cafeId_productId: { cafeId, productId: product.id } } });
    if (row?.status === CafeProductStatus.disabled) throw new BadRequestException('Продукт отключён. Обратитесь к менеджеру.');
    const price = options.unitPrice != null ? new Prisma.Decimal(options.unitPrice) : row?.priceMonthly ?? product.priceMonthly;
    if (price.lte(0)) throw new BadRequestException('Продукт бесплатный, счёт не нужен');
    const variant = options.variant ?? null;
    const pending = await this.prisma.billingInvoice.findFirst({
      where: { cafeId, scope: 'product', status: BillingInvoiceStatus.pending, lines: { some: { productId: product.id } } },
      include: { lines: true },
      orderBy: { issuedAt: 'desc' },
    });
    if (pending) {
      // Тот же план — тот же счёт. Выбран другой план — прежний неоплаченный счёт отменяется, чтобы не платить за оба.
      if ((pending.lines.find((line) => line.productId === product.id)?.variant ?? null) === variant) return this.invoiceView(pending, now);
      await this.prisma.billingInvoice.update({ where: { id: pending.id }, data: { status: BillingInvoiceStatus.cancelled, cancelledAt: now } });
    }
    const periodStart = options.startNow ? now : later(row?.paidUntil, now);
    const { dueDays } = await this.paymentSettings();
    const invoice = await this.prisma.billingInvoice.create({
      data: {
        cafeId,
        scope: 'product',
        dueDate: new Date(now.getTime() + dueDays * DAY),
        periodStart,
        periodEnd: addMonths(periodStart, 1),
        total: price,
        createdBy: createdBy ?? null,
        lines: { create: [{ kind: 'product', productId: product.id, title: options.title ?? product.name, months: 1, unitPrice: price, amount: price, sortOrder: 0, variant }] },
      },
      include: { lines: true },
    });
    return this.invoiceView(invoice, now);
  }

  private async requireInvoice(invoiceId: string) {
    const invoice = await this.prisma.billingInvoice.findUnique({ where: { id: invoiceId }, include: { lines: true } });
    if (!invoice) throw new NotFoundException('Счёт не найден');
    return invoice;
  }

  /**
   * Отметить счёт оплаченным. Тариф в счёте продлевает «оплачено до» кафе до конца периода счёта
   * (и снимает приостановку), продукты в счёте — «оплачено до» продукта.
   */
  async payInvoice(invoiceId: string, dto: PayBillingInvoiceDto) {
    const invoice = await this.requireInvoice(invoiceId);
    if (invoice.status !== BillingInvoiceStatus.pending) throw new BadRequestException('Счёт уже оплачен или отменён');
    const paidAt = dto.paidAt ? new Date(dto.paidAt) : new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.billingInvoice.update({
        where: { id: invoice.id },
        data: { status: BillingInvoiceStatus.paid, paidAt, paymentNote: optionalText(dto.note) ?? null },
      });
      const cafe = await tx.cafe.findUniqueOrThrow({ where: { id: invoice.cafeId } });
      if (invoice.lines.some((line) => line.kind === 'plan') && cafe.ownership === CafeOwnership.subscription) {
        const paidUntil = later(cafe.paidUntil, invoice.periodEnd);
        const resume = paidUntil.getTime() > Date.now();
        await tx.cafe.update({
          where: { id: cafe.id },
          data: { paidUntil, ...(resume ? { status: CafeStatus.active, suspendedAt: null, suspendedReason: null } : {}) },
        });
      }
      for (const line of invoice.lines) {
        if (line.kind !== 'product' || !line.productId) continue;
        const row = await tx.cafeBillingProduct.findUnique({ where: { cafeId_productId: { cafeId: cafe.id, productId: line.productId } } });
        const paidUntil = later(row?.paidUntil, invoice.periodEnd);
        await tx.cafeBillingProduct.upsert({
          where: { cafeId_productId: { cafeId: cafe.id, productId: line.productId } },
          create: { cafeId: cafe.id, productId: line.productId, status: CafeProductStatus.active, paidUntil },
          // Оплаченный после пробного периода продукт становится активным.
          update: { paidUntil, ...(row?.status === CafeProductStatus.trial ? { status: CafeProductStatus.active } : {}) },
        });
      }
    });
    return this.invoiceView(await this.requireInvoice(invoiceId));
  }

  async cancelInvoice(invoiceId: string) {
    const invoice = await this.requireInvoice(invoiceId);
    if (invoice.status !== BillingInvoiceStatus.pending) throw new BadRequestException('Отменить можно только неоплаченный счёт');
    const updated = await this.prisma.billingInvoice.update({
      where: { id: invoice.id },
      data: { status: BillingInvoiceStatus.cancelled, cancelledAt: new Date() },
      include: { lines: true },
    });
    return this.invoiceView(updated);
  }

  // ---------- Каталог и реквизиты платформы ----------

  async catalog() {
    const [products, usage] = await Promise.all([
      this.prisma.billingProduct.findMany({ orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] }),
      this.prisma.cafeBillingProduct.groupBy({ by: ['productId'], _count: { _all: true } }),
    ]);
    const custom = new Map(usage.map((group) => [group.productId, group._count._all]));
    return products.map((product) => ({
      id: product.id,
      code: product.code,
      name: product.name,
      description: product.description,
      appKey: product.appKey,
      priceMonthly: money(product.priceMonthly),
      trialDays: product.trialDays,
      isAvailable: product.isAvailable,
      sortOrder: product.sortOrder,
      cafesWithSettings: custom.get(product.id) ?? 0,
    }));
  }

  async createProduct(dto: CreateBillingProductDto) {
    const code = dto.code.trim().toLowerCase();
    if (await this.prisma.billingProduct.findUnique({ where: { code } })) {
      throw new BadRequestException(`Продукт с кодом «${code}» уже есть`);
    }
    const last = await this.prisma.billingProduct.aggregate({ _max: { sortOrder: true } });
    await this.prisma.billingProduct.create({
      data: {
        code,
        name: dto.name.trim(),
        description: optionalText(dto.description) ?? null,
        priceMonthly: new Prisma.Decimal(dto.priceMonthly ?? 0),
        trialDays: dto.trialDays ?? 0,
        isAvailable: dto.isAvailable ?? true,
        sortOrder: (last._max.sortOrder ?? 0) + 10,
      },
    });
    return this.catalog();
  }

  async updateProduct(id: string, dto: UpdateBillingProductDto) {
    if (!(await this.prisma.billingProduct.findUnique({ where: { id } }))) throw new NotFoundException('Продукт не найден');
    await this.prisma.billingProduct.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.description !== undefined ? { description: optionalText(dto.description) ?? null } : {}),
        ...(dto.priceMonthly !== undefined ? { priceMonthly: new Prisma.Decimal(dto.priceMonthly) } : {}),
        ...(dto.trialDays !== undefined ? { trialDays: dto.trialDays } : {}),
        ...(dto.isAvailable !== undefined ? { isAvailable: dto.isAvailable } : {}),
      },
    });
    return this.catalog();
  }

  async updatePaymentSettings(dto: UpdateBillingSettingsDto) {
    const data = {
      ...(dto.recipientName !== undefined ? { recipientName: optionalText(dto.recipientName) } : {}),
      ...(dto.recipientInn !== undefined ? { recipientInn: optionalText(dto.recipientInn) } : {}),
      ...(dto.bankName !== undefined ? { bankName: optionalText(dto.bankName) } : {}),
      ...(dto.bankBik !== undefined ? { bankBik: optionalText(dto.bankBik) } : {}),
      ...(dto.bankAccount !== undefined ? { bankAccount: optionalText(dto.bankAccount) } : {}),
      ...(dto.qrImage !== undefined ? { qrImage: optionalText(dto.qrImage) } : {}),
      ...(dto.managerName !== undefined ? { managerName: optionalText(dto.managerName) } : {}),
      ...(dto.managerPhone !== undefined ? { managerPhone: optionalText(dto.managerPhone) } : {}),
      ...(dto.paymentNote !== undefined ? { paymentNote: optionalText(dto.paymentNote) } : {}),
      ...(dto.dueDays !== undefined ? { dueDays: dto.dueDays } : {}),
    };
    await this.prisma.platformBillingSettings.upsert({ where: { id: 'default' }, create: { id: 'default', ...data }, update: data });
    return this.paymentSettings();
  }

  /** Сводка для списка кафе на платформе: неоплаченные счета по кафе. */
  async pendingByCafe() {
    const groups = await this.prisma.billingInvoice.groupBy({
      by: ['cafeId'],
      where: { status: BillingInvoiceStatus.pending },
      _count: { _all: true },
      _sum: { total: true },
    });
    return new Map(groups.map((group) => [group.cafeId, { count: group._count._all, total: money(group._sum.total ?? ZERO) }]));
  }
}
