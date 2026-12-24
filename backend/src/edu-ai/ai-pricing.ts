import type { AiUsageTokens } from './ai-provider';

/**
 * Цена модели OpenAI, $ за 1 млн токенов. Входные токены бывают трёх видов: обычные, прочитанные из кеша (дешевле)
 * и записанные в кеш (дороже обычных, у OpenAI — в 1,25 раза).
 */
export interface ModelPrice { input: number; cachedInput: number; cacheWrite: number; output: number }
export type ModelPrices = Record<string, ModelPrice>;

/**
 * Тариф EDU AI. Лимит кафе — сумма, которую можно потратить на модели за месяц: каждый ответ списывает из неё ровно столько,
 * сколько стоил. Поэтому кафе видит лимит в процентах, а цена считается от лимита без догадок о «среднем ответе».
 */
export interface AiTariff {
  modelPrices: ModelPrices;
  /** Распознавание голоса, $ за минуту записи. */
  speechMinuteUsd: number;
  /** Сом за 1 $. */
  usdRate: number;
  /** На сколько процентов доллар для оплаты OpenAI дороже курса: конвертация банка, комиссия, налог. */
  feePercent: number;
  /** Доля цены, которая остаётся платформе, %. */
  marginPercent: number;
  /** Лимит расходов на модели, $: в месяц на «Базовом» и «Про», на весь пробный период. */
  budgetUsd: number;
  proBudgetUsd: number;
  trialBudgetUsd: number;
  /** Цены считаются от лимитов. Без этого цены ставятся вручную, а лимиты считаются от цен. */
  autoPrice: boolean;
  /** Цена «Про», если она ставится вручную (null — по расчёту). Цена «Базового» хранится в каталоге. */
  proPriceMonthly: number | null;
}

/** Стандартные цены OpenAI на декабрь 2026; меняются в /platform → «EDU AI». */
export const DEFAULT_TARIFF: AiTariff = {
  modelPrices: {
    'gpt-6.1-terra': { input: 1, cachedInput: 0.05, cacheWrite: 1.25, output: 5 },
    'gpt-6.2-sol': { input: 2, cachedInput: 0.1, cacheWrite: 2.5, output: 10 },
  },
  speechMinuteUsd: 0.0045,
  usdRate: 87.5,
  feePercent: 0,
  marginPercent: 60,
  budgetUsd: 3,
  proBudgetUsd: 9,
  trialBudgetUsd: 0.6,
  autoPrice: true,
  proPriceMonthly: null,
};

/** Ключ в JSON цен моделей, под которым лежит цена минуты распознавания речи: моделью он не считается. */
export const SPEECH_PRICE_KEY = '$speech';

/** Платные планы EDU AI. «Базовый» — цена приложения в каталоге, «Про» — больший лимит за свою цену. */
export type AiPlan = 'basic' | 'pro';
export const AI_PLANS: AiPlan[] = ['basic', 'pro'];
export const AI_PLAN_NAMES: Record<AiPlan, string> = { basic: 'Базовый', pro: 'Про' };

export const isAiPlan = (value: unknown): value is AiPlan => value === 'basic' || value === 'pro';

/** Лимит расходов плана в месяц, $. */
export const planBudgetUsd = (tariff: Pick<AiTariff, 'budgetUsd' | 'proBudgetUsd'>, plan: AiPlan) => (plan === 'pro' ? tariff.proBudgetUsd : tariff.budgetUsd);

/** Цена «Про» в месяц, сом: при автоцене (или без ручной цены) — по той же формуле, что и «Базовый». */
export function proPriceSom(tariff: AiTariff): number {
  if (!tariff.autoPrice && tariff.proPriceMonthly != null) return tariff.proPriceMonthly;
  return priceForBudgetSom(tariff.proBudgetUsd, tariff);
}

/** Тариф из строки настроек платформы (пустая строка — значения по умолчанию). */
export function tariffFromRow(row: {
  modelPrices: unknown; usdRate: unknown; feePercent: unknown; marginPercent: number; budgetUsd: unknown; proBudgetUsd: unknown; trialBudgetUsd: unknown;
  autoPrice: boolean; proPriceMonthly: unknown;
} | null): AiTariff {
  if (!row) return { ...DEFAULT_TARIFF };
  return {
    modelPrices: normalizeModelPrices(row.modelPrices),
    speechMinuteUsd: readSpeechPrice(row.modelPrices),
    usdRate: Number(row.usdRate),
    feePercent: Number(row.feePercent),
    marginPercent: row.marginPercent,
    budgetUsd: Number(row.budgetUsd),
    proBudgetUsd: Number(row.proBudgetUsd),
    trialBudgetUsd: Number(row.trialBudgetUsd),
    autoPrice: row.autoPrice,
    proPriceMonthly: row.proPriceMonthly == null ? null : Number(row.proPriceMonthly),
  };
}

function readSpeechPrice(modelPrices: unknown): number {
  const value = modelPrices && typeof modelPrices === 'object' ? (modelPrices as Record<string, unknown>)[SPEECH_PRICE_KEY] : null;
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : DEFAULT_TARIFF.speechMinuteUsd;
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

/** Запрос длиннее 272 тыс. токенов OpenAI считает дороже целиком: ввод и кеш вдвое, вывод в полтора раза. */
const LONG_CONTEXT_TOKENS = 272_000;

/**
 * Стоимость одного вызова модели, $. inputTokens включает и прочитанные из кеша, и записанные в кеш токены:
 * первые стоят дешевле обычного ввода, вторые дороже.
 */
export function usageCostUsd(prices: ModelPrices, model: string, usage: AiUsageTokens): number {
  const price = modelPrice(prices, model);
  const input = Math.max(usage.inputTokens, 0);
  const cached = Math.min(Math.max(usage.cachedInputTokens, 0), input);
  const written = Math.min(Math.max(usage.cacheWriteTokens ?? 0, 0), input - cached);
  const long = input > LONG_CONTEXT_TOKENS;
  const cost = (((input - cached - written) * price.input + cached * price.cachedInput + written * (price.cacheWrite ?? cacheWriteOf(price.input))) * (long ? 2 : 1)
    + Math.max(usage.outputTokens, 0) * price.output * (long ? 1.5 : 1)) / 1_000_000;
  return Math.round(cost * 1_000_000) / 1_000_000;
}

const share = (tariff: Pick<AiTariff, 'marginPercent'>) => Math.min(95, Math.max(0, tariff.marginPercent)) / 100;

/** Во сколько сомов платформе обходится 1 $ расхода на OpenAI. */
export const somPerUsd = (tariff: Pick<AiTariff, 'usdRate' | 'feePercent'>) => tariff.usdRate * (1 + Math.max(0, tariff.feePercent) / 100);

/**
 * Цена в месяц за лимит, сом: лимит в сомах ÷ (1 − наша доля), вверх до 10 сом.
 * Меняется курс — меняется и цена. Цены OpenAI на неё не влияют: от них зависит, на сколько ответов хватит лимита.
 */
export function priceForBudgetSom(budgetUsd: number, tariff: Pick<AiTariff, 'usdRate' | 'feePercent' | 'marginPercent'>): number {
  return Math.ceil(budgetUsd * somPerUsd(tariff) / (1 - share(tariff)) / 10 - 1e-9) * 10;
}

/** Расчётная цена «Базового» — она же цена приложения в каталоге. */
export const tariffPriceSom = (tariff: AiTariff) => priceForBudgetSom(tariff.budgetUsd, tariff);

/**
 * Сколько $ кафе может израсходовать на модели за оплаченный месяц: цена за вычетом нашей доли.
 * Округляется вниз, поэтому доля платформы не уменьшается ни при каком наборе запросов.
 * У бесплатной цены (платформа подарила доступ) — лимит «Базового».
 */
export function spendCapUsd(priceSom: number, tariff: AiTariff): number {
  const cap = priceSom > 0 ? priceSom * (1 - share(tariff)) / somPerUsd(tariff) : tariff.budgetUsd;
  return Math.floor(cap * 10_000 + 1e-6) / 10_000;
}

/** Израсходованная часть лимита, %. Ровно 100 — только когда лимит действительно закончился. */
export function usedPercent(spentUsd: number, capUsd: number): number {
  if (spentUsd >= capUsd) return 100;
  return Math.min(99.9, Math.max(0, Math.floor(spentUsd / capUsd * 1000 + 1e-6) / 10));
}

/** Виды работы помощника, у которых заметно разная стоимость. */
export const AI_WORK_KINDS = ['fast', 'smart', 'deep', 'invoice'] as const;
export type AiWorkKind = typeof AI_WORK_KINDS[number];

/** С какого числа ответов средняя стоимость считается надёжной; пока их меньше, показывается оценка. */
export const COST_SAMPLE = 10;

const tokens = (inputTokens: number, cachedInputTokens: number, cacheWriteTokens: number, outputTokens: number): AiUsageTokens =>
  ({ inputTokens, cachedInputTokens, cacheWriteTokens, outputTokens });

/**
 * Обычный объём токенов на один ответ — для оценки, пока нет своих данных. Инструкция с функциями занимает около 12 тыс. токенов:
 * первый вызов записывает их в кеш, следующие читают оттуда и дописывают найденные данные. Быстрый ответ — примерно 3 вызова,
 * умный — 5, максимум — 9; накладная — быстрый ответ, сопоставление строк и перечитывание одной страницы.
 */
const TYPICAL_USAGE: Record<AiWorkKind, ['model' | 'smartModel' | 'invoiceFallbackModel', AiUsageTokens][]> = {
  fast: [['model', tokens(42_000, 26_000, 16_000, 1_200)]],
  smart: [['smartModel', tokens(90_000, 66_000, 24_000, 4_000)]],
  deep: [['smartModel', tokens(252_000, 208_000, 44_000, 12_000)]],
  invoice: [['model', tokens(42_000, 26_000, 16_000, 1_200)], ['model', tokens(3_000, 0, 0, 1_000)], ['invoiceFallbackModel', tokens(2_500, 0, 0, 3_000)]],
};

/** Оценка стоимости одного ответа по текущим ценам моделей, $. */
export function estimateCostUsd(kind: AiWorkKind, prices: ModelPrices, models: { model: string; smartModel: string; invoiceFallbackModel: string }): number {
  // Объём указан на весь ответ: каждый вызов по отдельности короче порога длинного контекста.
  return Math.round(TYPICAL_USAGE[kind].reduce((sum, [role, usage]) => sum + usageCostUsd(prices, models[role], usage), 0) * 1_000_000) / 1_000_000;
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
