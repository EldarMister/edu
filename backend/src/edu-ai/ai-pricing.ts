import type { AiUsageTokens } from './ai-provider';

/**
 * Цена модели OpenAI, $ за 1 млн токенов. Входные токены бывают трёх видов: обычные, прочитанные из кеша (дешевле)
 * и записанные в кеш (дороже обычных, у OpenAI — в 1,25 раза).
 */
export interface ModelPrice { input: number; cachedInput: number; cacheWrite: number; output: number }
export type ModelPrices = Record<string, ModelPrice>;

/** Тариф EDU AI: из него считается цена приложения и предел расходов кафе на модели. */
export interface AiTariff {
  modelPrices: ModelPrices;
  /** Сом за 1 $. */
  usdRate: number;
  /** Доля цены, которая остаётся платформе, %. */
  marginPercent: number;
  actionsPerMonth: number;
  trialActions: number;
  /** Расчётный расход на одно действие, $ (с запасом на накладные с резервной моделью). */
  actionCostUsd: number;
  /** Цена в каталоге пересчитывается из тарифа. */
  autoPrice: boolean;
  /** План «Про»: лимит действий в месяц и цена, если она ставится вручную (null — по расчёту). */
  proActionsPerMonth: number;
  proPriceMonthly: number | null;
}

/** Стандартные цены OpenAI на декабрь 2026; меняются в /platform → «EDU AI». */
export const DEFAULT_TARIFF: AiTariff = {
  modelPrices: {
    'gpt-6.1-terra': { input: 1, cachedInput: 0.05, cacheWrite: 1.25, output: 5 },
    'gpt-6.2-sol': { input: 2, cachedInput: 0.1, cacheWrite: 2.5, output: 10 },
  },
  usdRate: 87.5,
  marginPercent: 60,
  actionsPerMonth: 100,
  trialActions: 20,
  actionCostUsd: 0.03,
  autoPrice: true,
  proActionsPerMonth: 300,
  proPriceMonthly: null,
};

/** Платные планы EDU AI. «Базовый» — цена приложения в каталоге, «Про» — больше действий за свою цену. */
export type AiPlan = 'basic' | 'pro';
export const AI_PLANS: AiPlan[] = ['basic', 'pro'];
export const AI_PLAN_NAMES: Record<AiPlan, string> = { basic: 'Базовый', pro: 'Про' };

export const isAiPlan = (value: unknown): value is AiPlan => value === 'basic' || value === 'pro';

/** Лимит действий в месяц на плане. */
export function planActions(tariff: Pick<AiTariff, 'actionsPerMonth' | 'proActionsPerMonth'>, plan: AiPlan): number {
  return plan === 'pro' ? tariff.proActionsPerMonth : tariff.actionsPerMonth;
}

/** Цена «Про» в месяц, сом: при автоцене (или без ручной цены) — по той же формуле, что и «Базовый». */
export function proPriceSom(tariff: AiTariff): number {
  if (!tariff.autoPrice && tariff.proPriceMonthly != null) return tariff.proPriceMonthly;
  return tariffPriceSom({ ...tariff, actionsPerMonth: tariff.proActionsPerMonth });
}

/** Тариф из строки настроек платформы (пустая строка — значения по умолчанию). */
export function tariffFromRow(row: {
  modelPrices: unknown; usdRate: unknown; marginPercent: number; actionsPerMonth: number; trialActions: number; actionCostUsd: unknown;
  autoPrice: boolean; proActionsPerMonth: number; proPriceMonthly: unknown;
} | null): AiTariff {
  if (!row) return { ...DEFAULT_TARIFF };
  return {
    modelPrices: normalizeModelPrices(row.modelPrices),
    usdRate: Number(row.usdRate),
    marginPercent: row.marginPercent,
    actionsPerMonth: row.actionsPerMonth,
    trialActions: row.trialActions,
    actionCostUsd: Number(row.actionCostUsd),
    autoPrice: row.autoPrice,
    proActionsPerMonth: row.proActionsPerMonth,
    proPriceMonthly: row.proPriceMonthly == null ? null : Number(row.proPriceMonthly),
  };
}

const finite = (value: unknown, fallback: number) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback);

/** Запись в кеш у OpenAI стоит в 1,25 раза дороже обычного ввода: так считаем, если цена записи не задана. */
export const cacheWriteOf = (input: number) => Math.round(input * 1.25 * 10_000) / 10_000;

export function normalizeModelPrices(value: unknown): ModelPrices {
  const prices: ModelPrices = {};
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const [model, raw] of Object.entries(value as Record<string, unknown>)) {
      if (!model.trim() || !raw || typeof raw !== 'object') continue;
      const row = raw as Record<string, unknown>;
      const input = finite(row.input, NaN);
      const output = finite(row.output, NaN);
      if (!Number.isFinite(input) || !Number.isFinite(output)) continue;
      prices[model.trim()] = { input, cachedInput: finite(row.cachedInput, input), cacheWrite: finite(row.cacheWrite, cacheWriteOf(input)), output };
    }
  }
  // Модели, которых нет в сохранённом тарифе (например, новая модель после смены), считаются по стандартной цене, а не по чужой строке.
  return { ...DEFAULT_TARIFF.modelPrices, ...prices };
}

/**
 * Цена модели. API возвращает и датированные имена («gpt-6-luna-2026-10-01»), поэтому ищем по началу имени.
 * Для неизвестной модели берём самую дорогую из известных: расход лучше завысить, чем занизить.
 */
export function modelPrice(prices: ModelPrices, model: string): ModelPrice {
  if (prices[model]) return prices[model];
  const prefix = Object.keys(prices).filter((key) => model.startsWith(key)).sort((a, b) => b.length - a.length)[0];
  if (prefix) return prices[prefix];
  return Object.values(prices).reduce((worst, price) => ({
    input: Math.max(worst.input, price.input), cachedInput: Math.max(worst.cachedInput, price.cachedInput),
    cacheWrite: Math.max(worst.cacheWrite, price.cacheWrite), output: Math.max(worst.output, price.output),
  }), { input: 0, cachedInput: 0, cacheWrite: 0, output: 0 });
}

/**
 * Стоимость одного вызова модели, $. inputTokens включает и прочитанные из кеша, и записанные в кеш токены:
 * первые стоят дешевле обычного ввода, вторые дороже.
 */
export function usageCostUsd(prices: ModelPrices, model: string, usage: AiUsageTokens): number {
  const price = modelPrice(prices, model);
  const cached = Math.min(Math.max(usage.cachedInputTokens, 0), Math.max(usage.inputTokens, 0));
  const rest = Math.max(usage.inputTokens, 0) - cached;
  const written = Math.min(Math.max(usage.cacheWriteTokens ?? 0, 0), rest);
  const fresh = rest - written;
  const cost = (fresh * price.input + cached * price.cachedInput + written * (price.cacheWrite ?? cacheWriteOf(price.input))
    + Math.max(usage.outputTokens, 0) * price.output) / 1_000_000;
  return Math.round(cost * 1_000_000) / 1_000_000;
}

const share = (tariff: Pick<AiTariff, 'marginPercent'>) => Math.min(95, Math.max(0, tariff.marginPercent)) / 100;

/** Расход на модели за месяц при полностью выбранном лимите действий, $. */
export function monthlyCostUsd(tariff: Pick<AiTariff, 'actionsPerMonth' | 'actionCostUsd'>): number {
  return tariff.actionsPerMonth * tariff.actionCostUsd;
}

/**
 * Цена приложения в месяц, сом: расход на модели в сомах ÷ (1 − наша доля), вверх до 10 сом.
 * Меняются цены OpenAI или курс — меняется и цена.
 */
export function tariffPriceSom(tariff: AiTariff): number {
  const cost = monthlyCostUsd(tariff) * tariff.usdRate;
  return Math.ceil(cost / (1 - share(tariff)) / 10 - 1e-9) * 10;
}

/**
 * Сколько $ кафе может израсходовать на модели за оплаченный месяц. Это страховка от работы в минус:
 * даже если каждое действие окажется дороже расчётного, расход не превысит цену за вычетом нашей доли.
 * У бесплатной цены (платформа подарила доступ) предел — расчётный расход на лимит действий.
 */
export function spendCapUsd(priceSom: number, tariff: AiTariff): number {
  const cap = priceSom > 0 ? priceSom * (1 - share(tariff)) / tariff.usdRate : monthlyCostUsd(tariff);
  return Math.round(cap * 10_000) / 10_000;
}

/** Предел расходов пробного периода, $: пробные действия по расчётному расходу. */
export function trialCapUsd(tariff: AiTariff): number {
  return Math.round(tariff.trialActions * tariff.actionCostUsd * 10_000) / 10_000;
}

/** Окно лимита [from, to), в которое попадает now: месяцы отсчитываются от якоря в обе стороны. */
export function limitWindow(anchor: Date, now: Date): { from: Date; to: Date } {
  const shift = (months: number) => {
    const next = new Date(anchor);
    const day = next.getDate();
    next.setMonth(next.getMonth() + months);
    if (next.getDate() < day) next.setDate(0);
    return next;
  };
  let index = (now.getFullYear() - anchor.getFullYear()) * 12 + now.getMonth() - anchor.getMonth();
  while (shift(index).getTime() > now.getTime()) index--;
  while (shift(index + 1).getTime() <= now.getTime()) index++;
  return { from: shift(index), to: shift(index + 1) };
}
