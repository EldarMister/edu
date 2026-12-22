import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { AiBillingService } from './ai-billing.service';
import { acceptModelPrices, jump, MAX_PRICE_JUMP, MODEL_PRICES_URL, NBKR_DAILY_URL, parseNbkrUsd, pickModelPrices, pickSpeechPrice } from './ai-rates';
import { EDU_AI_CONFIG, type EduAiConfig } from './edu-ai.config';

const TIMEOUT_MS = 25_000;
/** Справочник цен весит несколько мегабайт; больше этого — не он. */
const MAX_BYTES = 30 * 1024 * 1024;

/**
 * Автообновление тарифа EDU AI: курс доллара Нацбанка КР и цены моделей OpenAI.
 * Ответы источников — данные: из них берутся только числа, проверенные на правдоподобие.
 */
@Injectable()
export class AiRatesService {
  private readonly logger = new Logger('AiRates');
  private running: Promise<unknown> | null = null;

  constructor(
    private readonly billing: AiBillingService,
    @Inject(EDU_AI_CONFIG) private readonly config: EduAiConfig,
  ) {}

  /** Загрузка источника; в тестах подменяется, чтобы не ходить в сеть. */
  protected async load(url: string): Promise<string> {
    const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { 'User-Agent': 'Mozilla/5.0 (rates-sync)' }, redirect: 'error' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > MAX_BYTES) throw new Error('слишком большой ответ');
    // Нужные поля в обоих источниках — латиница и цифры, поэтому кодировка XML Нацбанка (windows-1251) не мешает.
    return Buffer.from(buffer).toString('utf8');
  }

  @Cron('17 */6 * * *')
  async scheduled() {
    try {
      if ((await this.billing.ratesState()).auto) await this.refresh();
    } catch (error) {
      this.logger.warn(`Автообновление тарифа не удалось: ${error instanceof Error ? error.message : error}`);
    }
  }

  /** Сверить курс и цены сейчас. Одновременные вызовы ждут один и тот же запрос. */
  refresh() {
    this.running ??= this.run().finally(() => { this.running = null; });
    return this.running;
  }

  private async run() {
    const tariff = await this.billing.tariff();
    const state = await this.billing.ratesState();
    const now = new Date().toISOString();
    const errors: string[] = [];
    let usdRate: number | undefined;
    let modelPrices = tariff.modelPrices;
    let speechMinuteUsd = tariff.speechMinuteUsd;

    try {
      const { rate, date } = parseNbkrUsd(await this.load(NBKR_DAILY_URL));
      usdRate = rate;
      state.rateAt = now;
      state.rateDate = date;
    } catch (error) {
      errors.push(`Курс Нацбанка не получен: ${error instanceof Error ? error.message : 'ошибка'}`);
    }

    try {
      const models = [...new Set([...Object.keys(tariff.modelPrices), this.config.model, this.config.smartModel, this.config.invoiceFallbackModel])];
      const catalog: unknown = JSON.parse(await this.load(MODEL_PRICES_URL));
      const fresh = pickModelPrices(catalog, models);
      const speech = pickSpeechPrice(catalog, this.config.speech.model);
      if (speech == null) errors.push(`Нет в справочнике цен: ${this.config.speech.model} — цена осталась прежней`);
      else if (jump(speechMinuteUsd, speech) > MAX_PRICE_JUMP) errors.push(`Цена распознавания голоса изменилась слишком резко и не применена (${this.config.speech.model})`);
      else speechMinuteUsd = speech;
      const missing = models.filter((model) => !fresh[model]);
      const accepted = acceptModelPrices(tariff.modelPrices, fresh);
      modelPrices = accepted.prices;
      if (missing.length) errors.push(`Нет в справочнике цен: ${missing.join(', ')} — цена осталась прежней`);
      if (accepted.rejected.length) errors.push(`Цена изменилась слишком резко и не применена: ${accepted.rejected.join(', ')} — сверьте с прайсом OpenAI и введите вручную`);
      if (!missing.length && !accepted.rejected.length) state.pricesAt = now;
      else if (Object.keys(fresh).length > accepted.rejected.length) state.pricesAt = now;
    } catch (error) {
      errors.push(`Цены моделей не получены: ${error instanceof Error ? error.message : 'ошибка'}`);
    }

    state.errors = errors;
    if (errors.length) this.logger.warn(errors.join('; '));
    return this.billing.applyRates({ usdRate, modelPrices, speechMinuteUsd }, state);
  }
}
