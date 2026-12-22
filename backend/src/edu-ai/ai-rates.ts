import { cacheWriteOf, type ModelPrice, type ModelPrices } from './ai-pricing';

/** Курс Нацбанка КР на сегодня: XML с курсами к сому. */
export const NBKR_DAILY_URL = 'https://www.nbkr.kg/XML/daily.xml';
/** Открытый справочник цен моделей (LiteLLM): у OpenAI нет API с прайсом. Цены там — $ за один токен. */
export const MODEL_PRICES_URL = 'https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json';

/** Ключ в JSON тарифа, под которым хранится состояние автообновления: моделью он не считается. */
export const RATES_STATE_KEY = '$sync';

export interface AiRatesState {
  /** Цены моделей и курс подтягиваются сами. */
  auto: boolean;
  /** Когда курс и цены последний раз удалось сверить (ISO). */
  rateAt: string | null;
  pricesAt: string | null;
  /** Дата курса по данным Нацбанка, «ДД.ММ.ГГГГ». */
  rateDate: string | null;
  /** Что не получилось при последней попытке — текстом для супер-админа. */
  errors: string[];
}

export const DEFAULT_RATES_STATE: AiRatesState = { auto: true, rateAt: null, pricesAt: null, rateDate: null, errors: [] };

const text = (value: unknown) => (typeof value === 'string' && value.length <= 40 ? value : null);

export function readRatesState(modelPrices: unknown): AiRatesState {
  const raw = modelPrices && typeof modelPrices === 'object' ? (modelPrices as Record<string, unknown>)[RATES_STATE_KEY] : null;
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_RATES_STATE };
  const row = raw as Record<string, unknown>;
  return {
    auto: row.auto !== false,
    rateAt: text(row.rateAt),
    pricesAt: text(row.pricesAt),
    rateDate: text(row.rateDate),
    errors: Array.isArray(row.errors) ? row.errors.filter((item): item is string => typeof item === 'string').slice(0, 6).map((item) => item.slice(0, 200)) : [],
  };
}

/** Курс доллара из XML Нацбанка. Ответ — чужие данные: берём только число и дату, остальное не читаем. */
export function parseNbkrUsd(xml: string): { rate: number; date: string | null } {
  const block = /<Currency\s+ISOCode="USD"\s*>([\s\S]{0,400}?)<\/Currency>/i.exec(xml);
  const value = block && /<Value>\s*([\d.,]{1,16})\s*<\/Value>/i.exec(block[1]);
  const nominal = block && /<Nominal>\s*(\d{1,6})\s*<\/Nominal>/i.exec(block[1]);
  const rate = value ? Number(value[1].replace(',', '.')) / (nominal ? Number(nominal[1]) || 1 : 1) : NaN;
  // Сом к доллару за пределами этого коридора — это не курс, а сбой источника.
  if (!Number.isFinite(rate) || rate < 20 || rate > 500) throw new Error('В ответе Нацбанка нет курса доллара');
  const date = /<CurrencyRates[^>]*\sDate="(\d{2}\.\d{2}\.\d{4})"/i.exec(xml);
  return { rate: Math.round(rate * 10_000) / 10_000, date: date ? date[1] : null };
}

const perMillion = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value * 1_000_000 * 10_000) / 10_000 : null);

/** Цены нужных моделей OpenAI из справочника, $ за 1 млн токенов. Модели, которых там нет, пропускаются. */
export function pickModelPrices(catalog: unknown, models: string[]): ModelPrices {
  const prices: ModelPrices = {};
  if (!catalog || typeof catalog !== 'object') throw new Error('Справочник цен моделей пришёл в неизвестном виде');
  for (const model of models) {
    const row = (catalog as Record<string, unknown>)[model];
    if (!row || typeof row !== 'object') continue;
    const entry = row as Record<string, unknown>;
    if (entry.litellm_provider !== 'openai') continue;
    const input = perMillion(entry.input_cost_per_token);
    const output = perMillion(entry.output_cost_per_token);
    if (input == null || output == null) continue;
    prices[model] = {
      input, cachedInput: perMillion(entry.cache_read_input_token_cost) ?? input,
      cacheWrite: perMillion(entry.cache_creation_input_token_cost) ?? cacheWriteOf(input), output,
    };
  }
  return prices;
}

/** Цена распознавания речи из справочника, $ за минуту; null — модели там нет или цена непохожа на настоящую. */
export function pickSpeechPrice(catalog: unknown, model: string): number | null {
  const row = catalog && typeof catalog === 'object' ? (catalog as Record<string, unknown>)[model] : null;
  if (!row || typeof row !== 'object' || (row as Record<string, unknown>).litellm_provider !== 'openai') return null;
  const second = (row as Record<string, unknown>).input_cost_per_second;
  return typeof second === 'number' && Number.isFinite(second) && second > 0 ? Math.round(second * 60 * 1_000_000) / 1_000_000 : null;
}

/** Во сколько раз цена может измениться за одно обновление. Больше — похоже на ошибку источника, а не на новый прайс. */
export const MAX_PRICE_JUMP = 3;

export const jump = (before: number, after: number) => (before > 0 && after > 0 ? Math.max(before / after, after / before) : 1);

/**
 * Что из новых цен можно принять. Источник цен ведут люди со стороны: заниженная цена означала бы, что расход кафе
 * считается меньше настоящего. Поэтому резкий скачок не применяется — его сверяет и вводит руками супер-админ.
 */
export function acceptModelPrices(current: ModelPrices, fresh: ModelPrices): { prices: ModelPrices; changed: string[]; rejected: string[] } {
  const prices: ModelPrices = { ...current };
  const changed: string[] = [];
  const rejected: string[] = [];
  for (const [model, next] of Object.entries(fresh)) {
    const before: ModelPrice | undefined = current[model];
    if (before && (jump(before.input, next.input) > MAX_PRICE_JUMP || jump(before.output, next.output) > MAX_PRICE_JUMP)) {
      rejected.push(model);
      continue;
    }
    if (!before || before.input !== next.input || before.output !== next.output || before.cachedInput !== next.cachedInput
      || before.cacheWrite !== next.cacheWrite) changed.push(model);
    prices[model] = next;
  }
  return { prices, changed, rejected };
}
