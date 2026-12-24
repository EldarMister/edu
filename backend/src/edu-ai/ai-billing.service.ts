import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { BillingInvoiceStatus, CafeProductStatus, Prisma } from '@prisma/client';
import { BillingService } from '../billing/billing.service';
import { PrismaService } from '../prisma/prisma.service';
import { EDU_AI_CONFIG, type EduAiConfig } from './edu-ai.config';
import { RATES_STATE_KEY, readRatesState, type AiRatesState } from './ai-rates';
import type { AiPurpose, AiUsageTokens } from './ai-provider';
import {
  AI_PLAN_NAMES, AI_PLANS, AI_WORK_KINDS, COST_SAMPLE, estimateCostUsd, limitWindow, normalizeModelPrices, planBudgetUsd, priceForBudgetSom, proPriceSom,
  somPerUsd, SPEECH_PRICE_KEY, spendCapUsd, tariffFromRow, tariffPriceSom, usageCostUsd, usedPercent, type AiPlan, type AiTariff, type AiWorkKind,
} from './ai-pricing';

export const EDU_AI_PRODUCT = 'edu_ai';
const DAY = 24 * 60 * 60 * 1000;

/**
 * not_connected — приложение не подключено; trial — пробный период; active — оплачено или бесплатно;
 * payment_required — пробный период кончился или оплата истекла; blocked — отключено платформой.
 */
export type AiAccessState = 'not_connected' | 'trial' | 'active' | 'payment_required' | 'blocked';

export interface AiAccessStatus {
  enabled: boolean;
  connected: boolean;
  state: AiAccessState;
  /** Можно ли сейчас отправить запрос помощнику, и если нет — почему. */
  allowed: boolean;
  reason: string | null;
  price: string;
  free: boolean;
  trialDays: number;
  trialEndsAt: Date | null;
  paidUntil: Date | null;
  /** Израсходованная часть лимита, 0–100 %. Лимит — это расход на модели, поэтому сложный ответ занимает больше простого. */
  usedPercent: number;
  resetsAt: Date | null;
  /**
   * То же для приложений, которые ещё показывают лимит числом: 100 единиц — месяц «Базового».
   * Число ответов здесь не считается.
   */
  used: number;
  limit: number;
  actionsPerMonth: number;
  trialActions: number;
  /** Оплаченный план, который действует сейчас; null — пробный период, не подключено или нужна оплата. */
  plan: AiPlan | null;
  /** Платные планы для этого кафе: цена в месяц и во сколько раз лимит больше, чем на «Базовом». */
  plans: { plan: AiPlan; name: string; price: string; times: number; actionsPerMonth: number }[];
  /** Неоплаченный счёт за EDU AI, если владелец уже перешёл на платное использование. */
  pendingInvoice: { id: string; number: number; total: string; dueDate: Date; plan: AiPlan } | null;
}

export interface AiUsageRecord {
  cafeId: string;
  userId?: string | null;
  conversationId?: string | null;
  messageId?: string | null;
  purpose: AiPurpose;
  model: string;
  reason?: string | null;
  pages?: number[];
  usage?: AiUsageTokens;
  /** Расход, который считается не по токенам (распознавание речи — по минутам). */
  costUsd?: number;
  durationMs: number;
  ok: boolean;
  error?: string | null;
}

/** Состояние доступа вместе с деньгами: наружу кафе суммы в долларах не отдаются. */
interface AiAccount { status: AiAccessStatus; capUsd: number; spentUsd: number; paidSom: number }

export interface UpdateAiTariffInput {
  modelPrices?: Record<string, { input: number; cachedInput?: number; cacheWrite?: number; output: number }>;
  speechMinuteUsd?: number;
  usdRate?: number;
  feePercent?: number;
  marginPercent?: number;
  budgetUsd?: number;
  proBudgetUsd?: number;
  trialBudgetUsd?: number;
  autoPrice?: boolean;
  /** Цена «Базового» вручную (при автоцене не нужна). */
  priceMonthly?: number;
  /** Цена «Про» вручную (при автоцене не нужна); null — по расчёту. */
  proPriceMonthly?: number | null;
  /** Подтягивать цены моделей и курс автоматически. */
  autoRates?: boolean;
}

const money = (value: Prisma.Decimal) => value.toFixed(2);
const round = (value: number, digits = 6) => Math.round(value * 10 ** digits) / 10 ** digits;
/** Лимит в единицах прежних приложений: 100 — месяц «Базового». */
const units = (budgetUsd: number, tariff: AiTariff) => Math.max(1, Math.round(budgetUsd / tariff.budgetUsd * 100));

/**
 * Платная сторона EDU AI: подключение приложения, пробный период и лимит расходов на модели.
 * Лимит считается от цены приложения — так кафе не может израсходовать на модели больше,
 * чем заплатило, за вычетом доли платформы. Кафе видит его в процентах.
 */
@Injectable()
export class AiBillingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly billing: BillingService,
    @Inject(EDU_AI_CONFIG) private readonly config: EduAiConfig,
  ) {}

  async tariff(): Promise<AiTariff> {
    return tariffFromRow(await this.prisma.platformAiSettings.findUnique({ where: { id: 'default' } }));
  }

  /** Состояние автообновления цен и курса. */
  async ratesState(): Promise<AiRatesState> {
    const row = await this.prisma.platformAiSettings.findUnique({ where: { id: 'default' }, select: { modelPrices: true } });
    return readRatesState(row?.modelPrices);
  }

  private async product() {
    const product = await this.prisma.billingProduct.findUnique({ where: { code: EDU_AI_PRODUCT } });
    if (!product) throw new NotFoundException('Приложение EDU AI не найдено в каталоге');
    return product;
  }

  async status(cafeId: string, now = new Date()): Promise<AiAccessStatus> {
    return (await this.account(cafeId, now)).status;
  }

  private async account(cafeId: string, now = new Date()): Promise<AiAccount> {
    const [product, settings, tariff] = await Promise.all([
      this.product(),
      this.prisma.aiCafeSettings.findUnique({ where: { cafeId } }),
      this.tariff(),
    ]);
    const row = await this.prisma.cafeBillingProduct.findUnique({ where: { cafeId_productId: { cafeId, productId: product.id } } });
    const price = row?.priceMonthly ?? product.priceMonthly;
    const free = price.lte(0);
    const proPrice = free ? price : new Prisma.Decimal(proPriceSom(tariff));
    const caps: Record<AiPlan, number> = { basic: spendCapUsd(Number(price), tariff), pro: spendCapUsd(Number(proPrice), tariff) };
    const plans = AI_PLANS.map((plan) => ({
      plan, name: AI_PLAN_NAMES[plan], price: money(plan === 'pro' ? proPrice : price), times: caps.basic > 0 ? round(caps[plan] / caps.basic, 1) : 1,
      actionsPerMonth: units(planBudgetUsd(tariff, plan), tariff),
    }));
    const connected = this.config.enabled && product.isAvailable && settings?.connected === true;
    const base = {
      enabled: this.config.enabled && product.isAvailable,
      connected,
      price: money(price),
      free,
      trialDays: product.trialDays,
      trialEndsAt: row?.trialEndsAt ?? null,
      paidUntil: row?.paidUntil ?? null,
      actionsPerMonth: units(tariff.budgetUsd, tariff),
      trialActions: units(tariff.trialBudgetUsd, tariff),
      plan: null as AiPlan | null,
      plans,
    };
    const closed = (state: AiAccessState, reason: string | null, pendingInvoice: AiAccessStatus['pendingInvoice'] = null): AiAccount =>
      ({ status: { ...base, state, allowed: false, reason, usedPercent: 0, used: 0, limit: 0, resetsAt: null, pendingInvoice }, capUsd: 0, spentUsd: 0, paidSom: 0 });
    if (!base.enabled) return closed('not_connected', 'EDU AI пока недоступен.');
    if (!connected || !row) return closed('not_connected', 'Подключите EDU AI в разделе «Приложения».');
    if (row.status === CafeProductStatus.disabled) return closed('blocked', 'EDU AI отключён. Обратитесь к менеджеру.');

    const pending = free ? null : await this.prisma.billingInvoice.findFirst({
      where: { cafeId, status: BillingInvoiceStatus.pending, lines: { some: { productId: product.id } } },
      orderBy: { issuedAt: 'desc' },
      select: { id: true, number: true, total: true, dueDate: true, lines: { where: { productId: product.id }, select: { variant: true }, take: 1 } },
    });
    const pendingInvoice = pending ? {
      id: pending.id, number: pending.number, total: money(pending.total), dueDate: pending.dueDate,
      plan: (pending.lines[0]?.variant === 'pro' ? 'pro' : 'basic') as AiPlan,
    } : null;

    let state: AiAccessState;
    let window: { from: Date; to: Date | null };
    let limit: number;
    let cap: number;
    let paidSom = 0;
    let plan: AiPlan | null = null;
    if (free) {
      state = 'active';
      plan = 'basic';
      window = limitWindow(row.startedAt, now);
      limit = base.actionsPerMonth;
      cap = spendCapUsd(0, tariff);
    } else if (row.paidUntil && row.paidUntil >= now) {
      state = 'active';
      // План и лимит — по оплаченному счёту, который действует сейчас (самый поздний по началу,
      // так переход на «Про» с середины месяца сразу даёт его лимит). Без такого счёта (срок продлён вручную) — «Базовый».
      const line = await this.prisma.billingInvoiceLine.findFirst({
        where: { productId: product.id, invoice: { cafeId, status: BillingInvoiceStatus.paid, periodStart: { lte: now }, periodEnd: { gt: now } } },
        orderBy: { invoice: { periodStart: 'desc' } },
        select: { variant: true, unitPrice: true },
      });
      plan = line?.variant === 'pro' ? 'pro' : 'basic';
      window = limitWindow(row.paidUntil, now);
      limit = units(planBudgetUsd(tariff, plan), tariff);
      paidSom = line ? Number(line.unitPrice) : Number(price);
      cap = spendCapUsd(paidSom, tariff);
    } else if (row.status === CafeProductStatus.trial && (!row.trialEndsAt || row.trialEndsAt >= now)) {
      state = 'trial';
      window = { from: row.startedAt, to: row.trialEndsAt };
      limit = base.trialActions;
      cap = tariff.trialBudgetUsd;
    } else {
      return closed('payment_required', pendingInvoice
        ? `Ожидается оплата счёта № ${pendingInvoice.number}. После оплаты EDU AI заработает снова.`
        : row.paidUntil ? 'Оплаченный период EDU AI закончился.' : row.trialEndsAt ? 'Пробный период EDU AI закончился.'
          : 'Пробный период EDU AI уже был использован. Выберите план.', pendingInvoice);
    }

    const spent = await this.prisma.aiUsage.aggregate({ where: { cafeId, createdAt: { gte: window.from } }, _sum: { costUsd: true } });
    const spentUsd = Number(spent._sum.costUsd ?? 0);
    const percent = usedPercent(spentUsd, cap);
    const sums = { capUsd: cap, spentUsd, paidSom };
    // Исчерпанный пробный лимит — это уже «нужна оплата», а не ожидание следующего месяца.
    if (state === 'trial' && percent >= 100) {
      return { ...sums, status: { ...closed('payment_required', 'Пробный лимит EDU AI исчерпан.', pendingInvoice).status, usedPercent: 100, used: limit, limit } };
    }
    const reason = percent >= 100 ? 'Лимит EDU AI на этот период исчерпан.' : null;
    return { ...sums, status: { ...base, plan, state, allowed: !reason, reason, usedPercent: percent, used: Math.floor(percent / 100 * limit), limit,
      resetsAt: window.to, pendingInvoice } };
  }

  /** Проверка перед каждым запросом к помощнику. leftUsd — сколько ещё можно потратить на модели в этом периоде. */
  async assertCanAct(cafeId: string) {
    const { status, capUsd, spentUsd } = await this.account(cafeId);
    if (!status.allowed) throw new ForbiddenException(status.reason ?? 'EDU AI недоступен');
    return { status, leftUsd: Math.max(0, capUsd - spentUsd) };
  }

  /**
   * Подключение приложения. Пробный период даётся кафе один раз: повторное подключение его не возобновляет,
   * даже если платформа сбросила настройки продукта у кафе (тогда сразу нужен план).
   */
  async connect(cafeId: string) {
    if (!this.config.enabled) throw new BadRequestException('EDU AI пока недоступен: на сервере не задан ключ OpenAI');
    const product = await this.product();
    if (!product.isAvailable) throw new BadRequestException('EDU AI пока недоступен');
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.aiCafeSettings.findUnique({ where: { cafeId }, select: { connectedAt: true } });
      await tx.aiCafeSettings.upsert({
        where: { cafeId },
        create: { cafeId, connected: true, connectedAt: now },
        update: { connected: true, connectedAt: now, disconnectedAt: null },
      });
      const row = await tx.cafeBillingProduct.findUnique({ where: { cafeId_productId: { cafeId, productId: product.id } } });
      if (row) return;
      const trial = product.priceMonthly.gt(0) && product.trialDays > 0 && !before?.connectedAt;
      await tx.cafeBillingProduct.create({
        data: {
          cafeId, productId: product.id,
          status: trial ? CafeProductStatus.trial : CafeProductStatus.active,
          trialEndsAt: trial ? new Date(now.getTime() + product.trialDays * DAY) : null,
        },
      });
    });
    return this.status(cafeId);
  }

  async disconnect(cafeId: string) {
    await this.prisma.aiCafeSettings.upsert({
      where: { cafeId },
      create: { cafeId, connected: false, disconnectedAt: new Date() },
      update: { connected: false, disconnectedAt: new Date() },
    });
    return this.status(cafeId);
  }

  /**
   * Счёт за месяц EDU AI на выбранном плане. Оплаченным его отмечает платформа, после этого действует лимит плана.
   * Переход с «Базового» на «Про» начинается сразу после оплаты; с «Про» на «Базовый» — после оплаченного периода.
   */
  async subscribe(cafeId: string, createdBy?: string, plan: AiPlan = 'basic') {
    const status = await this.status(cafeId);
    if (!status.connected) throw new BadRequestException('Сначала подключите EDU AI в разделе «Приложения»');
    if (status.state === 'blocked') throw new BadRequestException('EDU AI отключён. Обратитесь к менеджеру.');
    if (status.free) throw new BadRequestException('EDU AI для вашего заведения бесплатный');
    if (status.state === 'active' && status.plan === plan) throw new BadRequestException(`План «${AI_PLAN_NAMES[plan]}» уже оплачен`);
    const terms = status.plans.find((item) => item.plan === plan)!;
    const invoice = await this.billing.createProductInvoice(cafeId, EDU_AI_PRODUCT, createdBy, {
      variant: plan, unitPrice: Number(terms.price), title: `EDU AI · ${AI_PLAN_NAMES[plan]}`,
      startNow: status.state === 'active' && status.plan === 'basic' && plan === 'pro',
    });
    return { invoice, status: await this.status(cafeId) };
  }

  /** Метрика одного вызова модели: модель, токены, стоимость по тарифу и причина вызова резервной модели. */
  async record(entry: AiUsageRecord, tariff?: AiTariff) {
    const prices = (tariff ?? await this.tariff()).modelPrices;
    const usage = entry.usage ?? { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 };
    const costUsd = entry.costUsd ?? usageCostUsd(prices, entry.model, usage);
    await this.prisma.aiUsage.create({
      data: {
        cafeId: entry.cafeId,
        userId: entry.userId ?? null,
        conversationId: entry.conversationId ?? null,
        messageId: entry.messageId ?? null,
        purpose: entry.purpose,
        model: entry.model,
        reason: entry.reason ?? null,
        pages: entry.pages?.length ? entry.pages.join(',') : null,
        inputTokens: usage.inputTokens,
        cachedInputTokens: usage.cachedInputTokens,
        cacheWriteTokens: usage.cacheWriteTokens ?? 0,
        outputTokens: usage.outputTokens,
        costUsd: new Prisma.Decimal(costUsd),
        durationMs: Math.max(0, Math.round(entry.durationMs)),
        ok: entry.ok,
        error: entry.error ? entry.error.slice(0, 500) : null,
      },
    });
    return costUsd;
  }

  // ---------- Платформа ----------

  /** Тариф, расчёт цены и фактические расходы за 30 дней — для /platform → «EDU AI». */
  async platformOverview() {
    const [tariff, product] = await Promise.all([this.tariff(), this.product()]);
    const since = new Date(Date.now() - 30 * DAY);
    const price = Number(product.priceMonthly);
    const [byModel, costs, cafes, rates] = await Promise.all([
      this.prisma.aiUsage.groupBy({
        by: ['model', 'purpose'], where: { createdAt: { gte: since } },
        _count: { _all: true }, _sum: { inputTokens: true, cachedInputTokens: true, cacheWriteTokens: true, outputTokens: true, costUsd: true },
      }),
      this.measureCosts(since, tariff),
      this.cafeAccounts(since, tariff),
      this.ratesState(),
    ]);
    const answers = costs.kinds.reduce((sum, kind) => sum + kind.count, 0);
    return {
      tariff,
      rates,
      models: { main: this.config.model, smart: this.config.smartModel, invoiceFallback: this.config.invoiceFallbackModel, speech: this.config.speech.model,
        keyConfigured: this.config.enabled },
      product: { id: product.id, isAvailable: product.isAvailable, trialDays: product.trialDays, price: money(product.priceMonthly) },
      calculation: {
        somPerUsd: round(somPerUsd(tariff), 4),
        basic: this.planView(price, tariff.budgetUsd, tariff),
        pro: this.planView(proPriceSom(tariff), tariff.proBudgetUsd, tariff),
        trial: { capUsd: tariff.trialBudgetUsd, costSom: round(tariff.trialBudgetUsd * somPerUsd(tariff), 2) },
      },
      last30Days: {
        answers,
        costUsd: costs.totalUsd,
        costSom: round(costs.totalUsd * somPerUsd(tariff), 2),
        /** Полная стоимость ответа: вместе с голосом, выбором режима и запросами, которые не удались. */
        averageAnswerUsd: answers ? round(costs.totalUsd / answers) : null,
        sample: COST_SAMPLE,
        kinds: costs.kinds,
        voice: costs.voice,
        failed: costs.failed,
        otherUsd: costs.otherUsd,
        models: byModel.map((group) => ({
          model: group.model, purpose: group.purpose, calls: group._count._all,
          inputTokens: group._sum.inputTokens ?? 0, cachedInputTokens: group._sum.cachedInputTokens ?? 0, cacheWriteTokens: group._sum.cacheWriteTokens ?? 0,
          outputTokens: group._sum.outputTokens ?? 0, costUsd: Number(group._sum.costUsd ?? 0),
        })).sort((x, y) => y.costUsd - x.costUsd),
      },
      cafes,
    };
  }

  /** План глазами платформы: цена, лимит и что останется, если кафе выберет лимит целиком. */
  private planView(priceSom: number, budgetUsd: number, tariff: AiTariff) {
    const capUsd = spendCapUsd(priceSom, tariff);
    const costSom = round(capUsd * somPerUsd(tariff), 2);
    return {
      price: priceSom, recommendedPrice: priceForBudgetSom(budgetUsd, tariff), capUsd, costSom, profitSom: round(priceSom - costSom, 2),
      marginPercent: priceSom > 0 ? round((1 - costSom / priceSom) * 100, 1) : 0,
    };
  }

  /**
   * Сколько на самом деле стоят ответы разных видов. Стоимость ответа — все вызовы моделей ради него: выбор режима, поиск данных,
   * сам ответ, чтение накладной. Виды, голос, неудачные запросы и остаток в сумме дают весь расход за период.
   */
  private async measureCosts(since: Date, tariff: AiTariff) {
    const from = since.toISOString().slice(0, 23).replace('T', ' ');
    const smart = `${this.config.smartModel}%`;
    const [rows, [voice], total] = await Promise.all([
      this.prisma.$queryRaw<{ kind: string; count: number; cost: number; p90: number }[]>`
        WITH answers AS (
          SELECT u.message_id, SUM(u.cost_usd)::float8 AS cost, BOOL_OR(u.purpose LIKE 'invoice%' OR u.purpose = 'menu_read') AS invoice,
            BOOL_OR(u.ok AND u.purpose = 'chat') AS spoke, BOOL_OR(u.purpose = 'chat' AND u.model LIKE ${smart}) AS smart
          FROM ai_usage u
          WHERE u.created_at >= ${from}::timestamp AND u.message_id IS NOT NULL AND u.purpose <> 'voice'
          GROUP BY u.message_id
        ), kinds AS (
          SELECT a.cost, CASE
            WHEN m.status = 'running' THEN 'running'
            WHEN (m.id IS NULL AND NOT a.spoke) OR (m.id IS NOT NULL AND NOT m.billable) THEN 'failed'
            WHEN a.invoice THEN 'invoice'
            ELSE COALESCE(
              (SELECT b->>'mode' FROM jsonb_array_elements(CASE WHEN jsonb_typeof(m.blocks) = 'array' THEN m.blocks ELSE '[]'::jsonb END) b WHERE b->>'type' = 'meta' LIMIT 1),
              CASE WHEN a.smart THEN 'smart' ELSE 'fast' END)
          END AS kind
          FROM answers a LEFT JOIN ai_messages m ON m.id = a.message_id
        )
        SELECT kind, COUNT(*)::int AS count, SUM(cost)::float8 AS cost, (PERCENTILE_CONT(0.9) WITHIN GROUP (ORDER BY cost))::float8 AS p90 FROM kinds GROUP BY kind`,
      this.prisma.$queryRaw<{ count: number; cost: number; heard: number }[]>`
        SELECT (COUNT(*) FILTER (WHERE u.ok AND COALESCE(u.reason, '') <> 'polish'))::int AS count, COALESCE(SUM(u.cost_usd), 0)::float8 AS cost,
          COALESCE(SUM(u.cost_usd) FILTER (WHERE COALESCE(u.reason, '') <> 'polish'), 0)::float8 AS heard
        FROM ai_usage u WHERE u.created_at >= ${from}::timestamp AND u.purpose = 'voice'`,
      this.prisma.aiUsage.aggregate({ where: { createdAt: { gte: since } }, _sum: { costUsd: true } }),
    ]);
    const found = new Map(rows.map((row) => [row.kind, row]));
    const kinds = AI_WORK_KINDS.map((kind: AiWorkKind) => {
      const row = found.get(kind);
      const estimateUsd = estimateCostUsd(kind, tariff.modelPrices, this.config);
      const averageUsd = row?.count ? round(row.cost / row.count) : null;
      const measured = (row?.count ?? 0) >= COST_SAMPLE && averageUsd != null && averageUsd > 0;
      return { kind, count: row?.count ?? 0, costUsd: round(row?.cost ?? 0), averageUsd, p90Usd: row?.count ? round(row.p90) : null, estimateUsd,
        /** Чем пользуется расчёт: своими данными, если ответов достаточно, иначе оценкой по токенам. */
        usd: measured ? averageUsd : estimateUsd, measured };
    });
    const totalUsd = Number(total._sum.costUsd ?? 0);
    const failed = { count: found.get('failed')?.count ?? 0, costUsd: round(found.get('failed')?.cost ?? 0) };
    // Исправление кыргызского текста идёт отдельным вызовом: минута голоса стоит дороже самого распознавания.
    const minute = voice.heard > 0 ? round(tariff.speechMinuteUsd * voice.cost / voice.heard) : null;
    const known = kinds.reduce((sum, kind) => sum + kind.costUsd, 0) + failed.costUsd + voice.cost;
    return {
      kinds, failed, totalUsd: round(totalUsd), otherUsd: round(Math.max(0, totalUsd - known)),
      voice: { count: voice.count, costUsd: round(voice.cost), minuteUsd: voice.count >= COST_SAMPLE && minute ? minute : tariff.speechMinuteUsd, measured: voice.count >= COST_SAMPLE && !!minute },
    };
  }

  /** Кафе с подключённым EDU AI (и те, у кого есть расход): план, израсходованный лимит и что остаётся платформе в текущем периоде. */
  private async cafeAccounts(since: Date, tariff: AiTariff) {
    const [usage, answers, connected] = await Promise.all([
      this.prisma.aiUsage.groupBy({ by: ['cafeId'], where: { createdAt: { gte: since } }, _sum: { costUsd: true } }),
      this.prisma.aiMessage.groupBy({ by: ['cafeId'], where: { billable: true, createdAt: { gte: since } }, _count: { _all: true } }),
      this.prisma.aiCafeSettings.findMany({ where: { connected: true }, select: { cafeId: true } }),
    ]);
    const cost = new Map(usage.map((group) => [group.cafeId, Number(group._sum.costUsd ?? 0)]));
    const count = new Map(answers.map((group) => [group.cafeId, group._count._all]));
    const ids = [...new Set([...connected.map((row) => row.cafeId), ...cost.keys()])];
    const names = new Map((await this.prisma.cafe.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((cafe) => [cafe.id, cafe.name]));
    const accounts = new Map<string, AiAccount>();
    // Небольшими порциями: у каждого кафе свой период и свой счёт, а соединений с базой немного.
    for (let at = 0; at < ids.length; at += 5) {
      await Promise.all(ids.slice(at, at + 5).map(async (id) => { accounts.set(id, await this.account(id)); }));
    }
    return ids.map((cafeId) => {
      const { status, capUsd, spentUsd, paidSom } = accounts.get(cafeId)!;
      const costUsd = round(cost.get(cafeId) ?? 0);
      return {
        cafeId, name: names.get(cafeId) ?? '—', state: status.state, plan: status.plan, free: status.free, usedPercent: status.usedPercent, resetsAt: status.resetsAt,
        capUsd, spentUsd: round(spentUsd), paidSom, profitSom: round(paidSom - spentUsd * somPerUsd(tariff), 2),
        answers: count.get(cafeId) ?? 0, costUsd, costSom: round(costUsd * somPerUsd(tariff), 2),
      };
    }).sort((x, y) => y.costUsd - x.costUsd);
  }

  /** Тариф меняет супер-админ. При автоцене цена приложения в каталоге пересчитывается сразу. */
  async updateTariff(input: UpdateAiTariffInput) {
    const current = await this.tariff();
    const state = await this.ratesState();
    if (input.autoRates !== undefined) state.auto = input.autoRates;
    const next: AiTariff = {
      modelPrices: input.modelPrices ? normalizeModelPrices(input.modelPrices) : current.modelPrices,
      speechMinuteUsd: input.speechMinuteUsd ?? current.speechMinuteUsd,
      usdRate: input.usdRate ?? current.usdRate,
      feePercent: input.feePercent ?? current.feePercent,
      marginPercent: input.marginPercent ?? current.marginPercent,
      budgetUsd: input.budgetUsd ?? current.budgetUsd,
      proBudgetUsd: input.proBudgetUsd ?? current.proBudgetUsd,
      trialBudgetUsd: input.trialBudgetUsd ?? current.trialBudgetUsd,
      autoPrice: input.autoPrice ?? current.autoPrice,
      proPriceMonthly: input.proPriceMonthly !== undefined ? input.proPriceMonthly : current.proPriceMonthly,
    };
    const price = next.autoPrice ? undefined : input.priceMonthly;
    if (!next.autoPrice) {
      // Цены заданы вручную: лимиты следуют за ними, чтобы подаренный доступ и возврат к автоцене давали те же суммы.
      const basic = price ?? Number((await this.product()).priceMonthly);
      if (basic > 0) next.budgetUsd = Math.max(0.01, spendCapUsd(basic, next));
      if (next.proPriceMonthly) next.proBudgetUsd = Math.max(0.01, spendCapUsd(next.proPriceMonthly, next));
    }
    await this.writeTariff(next, state, price);
    return this.platformOverview();
  }

  /** Курс и цены от автообновления; остальной тариф не трогается. */
  async applyRates(rates: { usdRate?: number; modelPrices: AiTariff['modelPrices']; speechMinuteUsd?: number }, state: AiRatesState) {
    const current = await this.tariff();
    await this.writeTariff({ ...current, modelPrices: rates.modelPrices, usdRate: rates.usdRate ?? current.usdRate,
      speechMinuteUsd: rates.speechMinuteUsd ?? current.speechMinuteUsd }, state);
    return this.platformOverview();
  }

  private async writeTariff(next: AiTariff, state: AiRatesState, priceMonthly?: number) {
    const data = {
      modelPrices: { ...next.modelPrices, [SPEECH_PRICE_KEY]: next.speechMinuteUsd, [RATES_STATE_KEY]: state } as unknown as Prisma.InputJsonValue,
      usdRate: new Prisma.Decimal(next.usdRate),
      feePercent: new Prisma.Decimal(next.feePercent),
      marginPercent: next.marginPercent,
      budgetUsd: new Prisma.Decimal(next.budgetUsd),
      proBudgetUsd: new Prisma.Decimal(next.proBudgetUsd),
      trialBudgetUsd: new Prisma.Decimal(next.trialBudgetUsd),
      autoPrice: next.autoPrice,
      proPriceMonthly: next.proPriceMonthly == null ? null : new Prisma.Decimal(next.proPriceMonthly),
    };
    const price = next.autoPrice ? tariffPriceSom(next) : priceMonthly;
    await this.prisma.$transaction(async (tx) => {
      await tx.platformAiSettings.upsert({ where: { id: 'default' }, create: { id: 'default', ...data }, update: data });
      if (price !== undefined) await tx.billingProduct.update({ where: { code: EDU_AI_PRODUCT }, data: { priceMonthly: new Prisma.Decimal(price) } });
    });
  }
}
