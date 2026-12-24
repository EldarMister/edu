import type { AiProvider, AiPurpose, AiRequest, AiResponse } from './ai-provider';
import { AiProviderError } from './ai-provider';
import type { AiBillingService } from './ai-billing.service';
import type { EduAiConfig } from './edu-ai.config';
import { profileFor, type AiProfile } from './ai-modes';
import type { AiTariff } from './ai-pricing';

/** Действие упёрлось в ограничение: число вызовов модели или время обработки. */
export class AiLimitError extends Error {
  constructor(readonly userMessage: string) { super(userMessage); }
}

const MAX_EXTRA_MS = 8 * 60 * 1000;

export interface AiRunContext { cafeId: string; userId: string; conversationId: string; messageId: string }

/**
 * Одно действие помощника: ответ на одно сообщение пользователя. Все вызовы моделей идут через него,
 * поэтому лимит вызовов, общее время и учёт токенов соблюдаются в одном месте.
 */
export class AiRun {
  calls = 0;
  costUsd = 0;
  private readonly started = Date.now();
  /** Добавка к пределам действия: чтение меню на десять страниц — это десять вызовов, а не один ответ. */
  private extra = { calls: 0, ms: 0 };
  /** Пределы действия. Пока режим не выбран — как у быстрого. */
  profile: AiProfile;

  constructor(
    readonly context: AiRunContext,
    private readonly provider: AiProvider,
    private readonly billing: Pick<AiBillingService, 'record'>,
    config: EduAiConfig,
    private readonly tariff: AiTariff,
    private readonly onStatus: (text: string) => Promise<void>,
    /** Сколько $ осталось у кафе до конца лимита на начало ответа. */
    private readonly budgetUsd = Infinity,
  ) {
    this.profile = profileFor('fast', config);
  }

  /** Фактический шаг сервера — его видит пользователь, пока ответ готовится. */
  status(text: string) { return this.onStatus(text).catch(() => undefined); }

  /** Работа, объём которой известен заранее (страницы документа), получает свои вызовы и время поверх обычных. */
  allow(calls: number, ms: number) { this.extra = { calls: this.extra.calls + calls, ms: Math.min(MAX_EXTRA_MS, this.extra.ms + ms) }; }

  get timeLeftMs() { return this.started + this.profile.actionTimeoutMs + this.extra.ms - Date.now(); }
  /** Лимит кафе закончился посреди ответа: новых данных помощник не собирает и отвечает по тому, что уже нашёл. */
  get outOfBudget() { return this.costUsd >= this.budgetUsd; }
  get callsLeft() {
    const left = this.profile.maxCalls + this.extra.calls - this.calls;
    return this.outOfBudget ? Math.min(left, 1) : left;
  }

  async call(request: Omit<AiRequest, 'timeoutMs' | 'maxOutputTokens' | 'safetyKey'> & { maxOutputTokens?: number; timeoutMs?: number },
    meta: { reason?: string; pages?: number[] } = {}): Promise<AiResponse> {
    if (this.callsLeft <= 0) throw new AiLimitError('Запрос оказался слишком сложным для одного действия. Разбейте его на части.');
    if (this.timeLeftMs <= 1000) throw new AiLimitError('Обработка заняла слишком много времени. Попробуйте ещё раз.');
    this.calls++;
    const started = Date.now();
    const record = (purpose: AiPurpose, model: string, response: AiResponse | null, error?: string) => this.billing.record({
      ...this.context, purpose, model, reason: meta.reason ?? null, pages: meta.pages, usage: response?.usage,
      durationMs: Date.now() - started, ok: !!response, error,
    }, this.tariff).then((cost) => { this.costUsd += cost; }).catch(() => undefined);
    try {
      const response = await this.provider.respond({
        ...request,
        maxOutputTokens: request.maxOutputTokens ?? this.profile.maxOutputTokens,
        timeoutMs: Math.max(1000, Math.min(request.timeoutMs ?? this.profile.modelTimeoutMs, this.timeLeftMs)),
        // Обезличенный ключ: OpenAI не получает ни телефон, ни имя пользователя.
        safetyKey: `edu-${this.context.userId}`,
      });
      await record(request.purpose, response.model || request.model, response);
      return response;
    } catch (error) {
      await record(request.purpose, request.model, null, error instanceof Error ? error.message : String(error));
      if (error instanceof AiProviderError) throw error;
      throw new AiProviderError(error instanceof Error ? error.message : String(error), 'Не удалось получить ответ помощника. Попробуйте ещё раз.', true);
    }
  }
}
