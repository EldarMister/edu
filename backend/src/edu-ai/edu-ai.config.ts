/** Настройки EDU AI из окружения и жёсткие ограничения одного действия. */
export interface EduAiConfig {
  /**
   * Сервер может работать с OpenAI: задан ключ. Включает и выключает EDU AI для кафе супер-админ
   * (доступность приложения в /platform), отдельной переменной окружения для этого нет.
   */
  enabled: boolean;
  apiKey: string;
  /** Основная модель: чат, поиск, подготовка изменений, сопоставление позиций, объяснение отчётов. */
  model: string;
  /** Резервная модель: только проблемные страницы накладной после штатного распознавания. */
  invoiceFallbackModel: string;
  limits: {
    /** Вложение: размер файла и сколько файлов в одном сообщении. */
    maxFileBytes: number;
    maxFilesPerMessage: number;
    /** Сколько страниц одной накладной можно отправить резервной модели. */
    maxFallbackPages: number;
    /** Сколько раз за одно действие можно вызвать модель (все модели вместе). */
    maxModelCallsPerAction: number;
    /** Время на всё действие и на один вызов модели. */
    actionTimeoutMs: number;
    modelTimeoutMs: number;
    maxOutputTokens: number;
    /** Сколько последних сообщений диалога уходит в модель и сколько символов текста пользователя. */
    historyMessages: number;
    maxMessageChars: number;
  };
}

const int = (value: string | undefined, fallback: number, min: number, max: number) => {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
};

export function readEduAiConfig(env: NodeJS.ProcessEnv = process.env): EduAiConfig {
  const apiKey = (env.OPENAI_API_KEY ?? '').trim();
  return {
    enabled: apiKey.length > 0,
    apiKey,
    // Базовая модель — чат и сопоставление строк; сложная — перечитывание страниц накладной по картинке.
    model: (env.OPENAI_MODEL ?? '').trim() || 'gpt-6.1-terra',
    invoiceFallbackModel: (env.OPENAI_INVOICE_FALLBACK_MODEL ?? '').trim() || 'gpt-6.2-sol',
    limits: {
      maxFileBytes: int(env.EDU_AI_MAX_FILE_MB, 10, 1, 12) * 1024 * 1024,
      maxFilesPerMessage: 2,
      maxFallbackPages: int(env.EDU_AI_MAX_FALLBACK_PAGES, 4, 1, 12),
      maxModelCallsPerAction: int(env.EDU_AI_MAX_MODEL_CALLS, 8, 2, 20),
      actionTimeoutMs: int(env.EDU_AI_ACTION_TIMEOUT_SEC, 240, 30, 600) * 1000,
      modelTimeoutMs: int(env.EDU_AI_MODEL_TIMEOUT_SEC, 60, 10, 180) * 1000,
      maxOutputTokens: int(env.EDU_AI_MAX_OUTPUT_TOKENS, 4000, 500, 16000),
      historyMessages: 12,
      maxMessageChars: 4000,
    },
  };
}

export const EDU_AI_CONFIG = Symbol('EDU_AI_CONFIG');
