import { Inject, Injectable, Logger } from '@nestjs/common';
import OpenAI from 'openai';
import { EDU_AI_CONFIG, type EduAiConfig } from './edu-ai.config';

export type AiPurpose = 'chat' | 'voice' | 'invoice_structure' | 'invoice_fallback' | 'menu_read';
/** Сколько модель рассуждает перед ответом. */
export type AiEffort = 'low' | 'medium' | 'high';

/** Функция EDU POS, которую модель может вызвать. Схема строгая: лишних и пропущенных полей не бывает. */
export interface AiToolDef {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export type AiContentPart =
  | { type: 'input_text'; text: string }
  | { type: 'input_image'; image_url: string; detail: 'high' | 'low' | 'auto' };

/** Элементы входа Responses API. Ответы модели прошлого шага возвращаются как есть (output). */
export type AiInputItem =
  | { role: 'user' | 'assistant'; content: string | AiContentPart[] }
  /** Результат функции: текст или, если модель попросила посмотреть вложение, текст вместе с картинками. */
  | { type: 'function_call_output'; call_id: string; output: string | AiContentPart[] }
  | Record<string, unknown>;

export interface AiRequest {
  purpose: AiPurpose;
  model: string;
  instructions: string;
  input: AiInputItem[];
  tools?: AiToolDef[];
  /** Structured Outputs: ответ строго по схеме. */
  schema?: { name: string; schema: Record<string, unknown> };
  effort?: AiEffort;
  maxOutputTokens: number;
  timeoutMs: number;
  /** Обезличенный идентификатор пользователя для систем безопасности OpenAI. */
  safetyKey?: string;
}

export interface AiToolCall { callId: string; name: string; arguments: string }

/** inputTokens включает cachedInputTokens (прочитано из кеша) и cacheWriteTokens (записано в кеш). */
export interface AiUsageTokens { inputTokens: number; cachedInputTokens: number; cacheWriteTokens?: number; outputTokens: number }

export interface AiResponse {
  model: string;
  text: string;
  toolCalls: AiToolCall[];
  /** Элементы ответа для следующего вызова: с store: false сервер OpenAI диалог не помнит. */
  output: Record<string, unknown>[];
  /** Ответ оборван пределом вывода: рассуждения входят в него, поэтому текста может не быть совсем. */
  truncated?: boolean;
  usage: AiUsageTokens;
}

export interface AiProvider {
  respond(request: AiRequest): Promise<AiResponse>;
}

export const EDU_AI_PROVIDER = Symbol('EDU_AI_PROVIDER');

/** Ошибка провайдера с текстом, который можно показать пользователю. */
export class AiProviderError extends Error {
  constructor(message: string, readonly userMessage: string, readonly retryable = false) {
    super(message);
  }
}

/** Официальный SDK OpenAI, Responses API. Диалог не хранится у OpenAI (store: false). */
@Injectable()
export class OpenAiProvider implements AiProvider {
  private readonly logger = new Logger('EduAiOpenAi');
  private client?: OpenAI;
  /** Модели, которым нельзя вернуть зашифрованные рассуждения: запрос к ним идёт без include. */
  private readonly withoutReasoning = new Set<string>();

  constructor(@Inject(EDU_AI_CONFIG) private readonly config: EduAiConfig) {}

  private api() {
    if (!this.config.apiKey) {
      throw new AiProviderError('OPENAI_API_KEY is not set', 'EDU AI не настроен: на сервере нет ключа OpenAI. Обратитесь в поддержку.');
    }
    this.client ??= new OpenAI({ apiKey: this.config.apiKey, maxRetries: 1 });
    return this.client;
  }

  async respond(request: AiRequest): Promise<AiResponse> {
    const client = this.api();
    const call = (reasoning: boolean) => client.responses.create({
      model: request.model,
      instructions: request.instructions,
      input: request.input as OpenAI.Responses.ResponseInput,
      store: false,
      max_output_tokens: request.maxOutputTokens,
      ...(request.tools?.length ? {
        tools: request.tools.map((tool) => ({ type: 'function' as const, name: tool.name, description: tool.description, parameters: tool.parameters, strict: true })),
        parallel_tool_calls: true,
      } : {}),
      ...(request.schema ? { text: { format: { type: 'json_schema' as const, name: request.schema.name, schema: request.schema.schema, strict: true } } } : {}),
      ...(reasoning ? { include: ['reasoning.encrypted_content' as const], ...(request.effort ? { reasoning: { effort: request.effort } } : {}) } : {}),
      ...(request.safetyKey ? { safety_identifier: request.safetyKey } : {}),
    }, { timeout: request.timeoutMs });
    try {
      let response: OpenAI.Responses.Response;
      const reasoning = !this.withoutReasoning.has(request.model);
      try {
        response = await call(reasoning);
      } catch (error) {
        // Модель без рассуждений может отклонить include и effort — повторяем без них и больше их не шлём.
        if (!reasoning || !(error instanceof OpenAI.BadRequestError) || !/include|reasoning|encrypted|effort/i.test(error.message)) throw error;
        this.withoutReasoning.add(request.model);
        response = await call(false);
      }
      const output = (response.output ?? []) as unknown as Record<string, unknown>[];
      return {
        model: response.model ?? request.model,
        text: response.output_text ?? '',
        toolCalls: output.filter((item) => item.type === 'function_call')
          .map((item) => ({ callId: String(item.call_id), name: String(item.name), arguments: String(item.arguments ?? '{}') })),
        // Рассуждения без зашифрованного содержимого вернуть нельзя: сервер их не хранит.
        output: output.filter((item) => item.type !== 'reasoning' || typeof item.encrypted_content === 'string'),
        truncated: response.status === 'incomplete' && response.incomplete_details?.reason === 'max_output_tokens',
        usage: {
          inputTokens: response.usage?.input_tokens ?? 0,
          cachedInputTokens: response.usage?.input_tokens_details?.cached_tokens ?? 0,
          cacheWriteTokens: response.usage?.input_tokens_details?.cache_write_tokens ?? 0,
          outputTokens: response.usage?.output_tokens ?? 0,
        },
      };
    } catch (error) {
      if (error instanceof AiProviderError) throw error;
      const status = error instanceof OpenAI.APIError ? error.status : undefined;
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`${request.purpose} ${request.model}: ${status ?? ''} ${message}`.slice(0, 500));
      if (error instanceof OpenAI.APIConnectionTimeoutError) {
        throw new AiProviderError(message, 'Модель отвечает слишком долго. Повторите запрос.', true);
      }
      if (status === 401 || status === 403) {
        throw new AiProviderError(message, 'EDU AI не настроен: ключ OpenAI отклонён. Обратитесь в поддержку.');
      }
      if (status === 404) {
        throw new AiProviderError(message, `EDU AI не настроен: модель «${request.model}» недоступна. Обратитесь в поддержку.`);
      }
      if (status === 429) {
        throw new AiProviderError(message, 'Сервис моделей перегружен или исчерпан его лимит. Повторите запрос позже.', true);
      }
      throw new AiProviderError(message, 'Не удалось получить ответ модели. Повторите запрос.', true);
    }
  }
}
