import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { BillingInvoiceStatus, CafeProductStatus, Prisma } from '@prisma/client';
import { BillingService } from '../billing/billing.service';
import { PrismaService } from '../prisma/prisma.service';
import { EDU_AI_CONFIG, type EduAiConfig } from './edu-ai.config';
import { RATES_STATE_KEY, readRatesState, type AiRatesState } from './ai-rates';
import type { AiPurpose, AiUsageTokens } from './ai-provider';
import {
  AI_PLAN_NAMES, AI_PLANS, limitWindow, monthlyCostUsd, normalizeModelPrices, planActions, proPriceSom, spendCapUsd, tariffFromRow, tariffPriceSom,
  trialCapUsd, usageCostUsd, type AiPlan, type AiTariff,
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
  used: number;
  limit: number;
  resetsAt: Date | null;
  actionsPerMonth: number;
  trialActions: number;
  /** Оплаченный план, который действует сейчас; null — пробный период, не подключено или нужна оплата. */
  plan: AiPlan | null;
  /** Платные планы для этого кафе: цена в месяц и лимит действий. */
  plans: { plan: AiPlan; name: string; actionsPerMonth: number; price: string }[];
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

export interface UpdateAiTariffInput {
  modelPrices?: Record<string, { input: number; cachedInput?: number; cacheWrite?: number; output: number }>;
  usdRate?: number;
  marginPercent?: number;
  actionsPerMonth?: number;
  trialActions?: number;
  actionCostUsd?: number;
  autoPrice?: boolean;
  proActionsPerMonth?: number;
  /** Цена «Про» вручную (при автоцене не нужна); null — по расчёту. */
  proPriceMonthly?: number | null;
  /** Подтягивать цены моделей и курс автоматически. */
  autoRates?: boolean;
}

const money = (value: Prisma.Decimal) => value.toFixed(2);

/**
 * Платная сторона EDU AI: подключение приложения, пробный период, лимит действий и предел расходов на модели.
 * Предел расходов считается от цены приложения — так кафе не может израсходовать на модели больше,
 * чем заплатило, за вычетом доли платформы.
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
    const [product, settings, tariff] = await Promise.all([
      this.product(),
      this.prisma.aiCafeSettings.findUnique({ where: { cafeId } }),
      this.tariff(),
    ]);
    const row = await this.prisma.cafeBillingProduct.findUnique({ where: { cafeId_productId: { cafeId, productId: product.id } } });
    const price = row?.priceMonthly ?? product.priceMonthly;
    const free = price.lte(0);
    const proPrice = free ? price : new Prisma.Decimal(proPriceSom(tariff));
    const plans = AI_PLANS.map((plan) => ({
      plan, name: AI_PLAN_NAMES[plan], actionsPerMonth: planActions(tariff, plan), price: money(plan === 'pro' ? proPrice : price),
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
      actionsPerMonth: tariff.actionsPerMonth,
      trialActions: tariff.trialActions,
      plan: null as AiPlan | null,
      plans,
    };
    const closed = (state: AiAccessState, reason: string | null, pendingInvoice: AiAccessStatus['pendingInvoice'] = null): AiAccessStatus =>
      ({ ...base, state, allowed: false, reason, used: 0, limit: 0, resetsAt: null, pendingInvoice });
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
    let plan: AiPlan | null = null;
    if (free) {
      state = 'active';
      plan = 'basic';
      window = limitWindow(row.startedAt, now);
      limit = tariff.actionsPerMonth;
      cap = spendCapUsd(0, tariff);
    } else if (row.paidUntil && row.paidUntil >= now) {
      state = 'active';
      // План и предел расходов — по оплаченному счёту, который действует сейчас (самый поздний по началу,
      // так переход на «Про» с середины месяца сразу даёт его лимит). Без такого счёта (срок продлён вручную) — «Базовый».
      const line = await this.prisma.billingInvoiceLine.findFirst({
        where: { productId: product.id, invoice: { cafeId, status: BillingInvoiceStatus.paid, periodStart: { lte: now }, periodEnd: { gt: now } } },
        orderBy: { invoice: { periodStart: 'desc' } },
        select: { variant: true, unitPrice: true },
      });
      plan = line?.variant === 'pro' ? 'pro' : 'basic';
      window = limitWindow(row.paidUntil, now);
      limit = planActions(tariff, plan);
      cap = spendCapUsd(line ? Number(line.unitPrice) : Number(price), tariff);
    } else if (row.status === CafeProductStatus.trial && (!row.trialEndsAt || row.trialEndsAt >= now)) {
      state = 'trial';
      window = { from: row.startedAt, to: row.trialEndsAt };
      limit = tariff.trialActions;
      cap = trialCapUsd(tariff);
    } else {
      return closed('payment_required', pendingInvoice
        ? `Ожидается оплата счёта № ${pendingInvoice.number}. После оплаты EDU AI заработает снова.`
        : row.paidUntil ? 'Оплаченный период EDU AI закончился.' : row.trialEndsAt ? 'Пробный период EDU AI закончился.'
          : 'Пробный период EDU AI уже был использован. Выберите план.', pendingInvoice);
    }

    const [used, spent] = await Promise.all([
      this.prisma.aiMessage.count({ where: { cafeId, billable: true, createdAt: { gte: window.from } } }),
      this.prisma.aiUsage.aggregate({ where: { cafeId, createdAt: { gte: window.from } }, _sum: { costUsd: true } }),
    ]);
    const spentUsd = Number(spent._sum.costUsd ?? 0);
    const outOfActions = used >= limit;
    const outOfBudget = spentUsd >= cap;
    // Исчерпанный пробный лимит — это уже «нужна оплата», а не ожидание следующего месяца.
    if (state === 'trial' && (outOfActions || outOfBudget)) {
      return { ...closed('payment_required', 'Пробный лимит EDU AI исчерпан.', pendingInvoice), used, limit };
    }
    const reason = outOfActions ? 'Лимит действий на этот период исчерпан.'
      : outOfBudget ? 'Лимит EDU AI на этот период исчерпан: запросы оказались тяжелее обычных.' : null;
    return { ...base, plan, state, allowed: !reason, reason, used: outOfBudget ? limit : used, limit, resetsAt: window.to, pendingInvoice };
  }

  /** Проверка перед каждым действием помощника. */
  async assertCanAct(cafeId: string) {
    const status = await this.status(cafeId);
    if (!status.allowed) throw new ForbiddenException(status.reason ?? 'EDU AI недоступен');
    return status;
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
    const [byModel, byCafe, actions, cafes] = await Promise.all([
      this.prisma.aiUsage.groupBy({
        by: ['model', 'purpose'], where: { createdAt: { gte: since } },
        _count: { _all: true }, _sum: { inputTokens: true, cachedInputTokens: true, outputTokens: true, costUsd: true },
      }),
      this.prisma.aiUsage.groupBy({ by: ['cafeId'], where: { createdAt: { gte: since } }, _sum: { costUsd: true }, _count: { _all: true } }),
      this.prisma.aiMessage.groupBy({ by: ['cafeId'], where: { billable: true, createdAt: { gte: since } }, _count: { _all: true } }),
      this.prisma.aiCafeSettings.findMany({ where: { connected: true }, select: { cafeId: true, cafe: { select: { name: true } } } }),
    ]);
    const actionsByCafe = new Map(actions.map((group) => [group.cafeId, group._count._all]));
    const names = new Map(cafes.map((row) => [row.cafeId, row.cafe.name]));
    const missing = byCafe.map((group) => group.cafeId).filter((id) => !names.has(id));
    if (missing.length) {
      for (const cafe of await this.prisma.cafe.findMany({ where: { id: { in: missing } }, select: { id: true, name: true } })) names.set(cafe.id, cafe.name);
    }
    const totalCost = byCafe.reduce((sum, group) => sum + Number(group._sum.costUsd ?? 0), 0);
    const totalActions = actions.reduce((sum, group) => sum + group._count._all, 0);
    const price = Number(product.priceMonthly);
    const recommended = tariffPriceSom(tariff);
    return {
      tariff,
      rates: await this.ratesState(),
      models: { main: this.config.model, invoiceFallback: this.config.invoiceFallbackModel, keyConfigured: this.config.enabled },
      product: { id: product.id, isAvailable: product.isAvailable, trialDays: product.trialDays, price: money(product.priceMonthly) },
      calculation: {
        monthlyCostUsd: monthlyCostUsd(tariff),
        monthlyCostSom: Math.round(monthlyCostUsd(tariff) * tariff.usdRate * 100) / 100,
        recommendedPrice: recommended,
        spendCapUsd: spendCapUsd(price, tariff),
        trialCapUsd: trialCapUsd(tariff),
        /** Какая доля цены остаётся платформе, если кафе выберет весь предел расходов. */
        guaranteedMarginPercent: price > 0 ? Math.round((1 - spendCapUsd(price, tariff) * tariff.usdRate / price) * 100) : 0,
        priceBelowRecommended: price < recommended,
      },
      pro: {
        actionsPerMonth: tariff.proActionsPerMonth,
        price: proPriceSom(tariff),
        recommendedPrice: tariffPriceSom({ ...tariff, actionsPerMonth: tariff.proActionsPerMonth }),
        monthlyCostUsd: monthlyCostUsd({ ...tariff, actionsPerMonth: tariff.proActionsPerMonth }),
        spendCapUsd: spendCapUsd(proPriceSom(tariff), tariff),
      },
      last30Days: {
        actions: totalActions,
        costUsd: Math.round(totalCost * 1_000_000) / 1_000_000,
        averageActionCostUsd: totalActions ? Math.round(totalCost / totalActions * 1_000_000) / 1_000_000 : null,
        models: byModel.map((group) => ({
          model: group.model, purpose: group.purpose, calls: group._count._all,
          inputTokens: group._sum.inputTokens ?? 0, cachedInputTokens: group._sum.cachedInputTokens ?? 0,
          outputTokens: group._sum.outputTokens ?? 0, costUsd: Number(group._sum.costUsd ?? 0),
        })).sort((a, b) => b.costUsd - a.costUsd),
        cafes: byCafe.map((group) => {
          const cost = Number(group._sum.costUsd ?? 0);
          const count = actionsByCafe.get(group.cafeId) ?? 0;
          return { cafeId: group.cafeId, name: names.get(group.cafeId) ?? '—', actions: count, modelCalls: group._count._all,
            costUsd: cost, costSom: Math.round(cost * tariff.usdRate * 100) / 100 };
        }).sort((a, b) => b.costUsd - a.costUsd),
      },
    };
  }

  /** Тариф меняет супер-админ. При автоцене цена приложения в каталоге пересчитывается сразу. */
  async updateTariff(input: UpdateAiTariffInput) {
    const current = await this.tariff();
    const state = await this.ratesState();
    if (input.autoRates !== undefined) state.auto = input.autoRates;
    const next: AiTariff = {
      modelPrices: input.modelPrices ? normalizeModelPrices(input.modelPrices) : current.modelPrices,
      usdRate: input.usdRate ?? current.usdRate,
      marginPercent: input.marginPercent ?? current.marginPercent,
      actionsPerMonth: input.actionsPerMonth ?? current.actionsPerMonth,
      trialActions: input.trialActions ?? current.trialActions,
      actionCostUsd: input.actionCostUsd ?? current.actionCostUsd,
      autoPrice: input.autoPrice ?? current.autoPrice,
      proActionsPerMonth: input.proActionsPerMonth ?? current.proActionsPerMonth,
      proPriceMonthly: input.proPriceMonthly !== undefined ? input.proPriceMonthly : current.proPriceMonthly,
    };
    await this.writeTariff(next, state);
    return this.platformOverview();
  }

  /** Курс и цены от автообновления; остальной тариф не трогается. */
  async applyRates(rates: { usdRate?: number; modelPrices: AiTariff['modelPrices'] }, state: AiRatesState) {
    const current = await this.tariff();
    await this.writeTariff({ ...current, modelPrices: rates.modelPrices, usdRate: rates.usdRate ?? current.usdRate }, state);
    return this.platformOverview();
  }

  private async writeTariff(next: AiTariff, state: AiRatesState) {
    const data = {
      modelPrices: { ...next.modelPrices, [RATES_STATE_KEY]: state } as unknown as Prisma.InputJsonValue,
      usdRate: new Prisma.Decimal(next.usdRate),
      marginPercent: next.marginPercent,
      actionsPerMonth: next.actionsPerMonth,
      trialActions: next.trialActions,
      actionCostUsd: new Prisma.Decimal(next.actionCostUsd),
      autoPrice: next.autoPrice,
      proActionsPerMonth: next.proActionsPerMonth,
      proPriceMonthly: next.proPriceMonthly == null ? null : new Prisma.Decimal(next.proPriceMonthly),
    };
    await this.prisma.$transaction(async (tx) => {
      await tx.platformAiSettings.upsert({ where: { id: 'default' }, create: { id: 'default', ...data }, update: data });
      if (next.autoPrice) {
        await tx.billingProduct.update({ where: { code: EDU_AI_PRODUCT }, data: { priceMonthly: new Prisma.Decimal(tariffPriceSom(next)) } });
      }
    });
  }
}
