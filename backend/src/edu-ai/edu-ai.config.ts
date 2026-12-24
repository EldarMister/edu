/** Настройки EDU AI из окружения и жёсткие ограничения одного действия. */
export interface EduAiConfig {
  /**
   * Сервер может работать с OpenAI: задан ключ. Включает и выключает EDU AI для кафе супер-админ
   * (доступность приложения в /platform), отдельной переменной окружения для этого нет.
   */
  enabled: boolean;
  apiKey: string;
  /** Основная модель: простые вопросы, подготовка изменений, сопоставление позиций, выбор режима. */
  model: string;
  /** Сильная модель: разбор данных, расчёты, прогнозы — режимы «Умный» и «Максимум». */
  smartModel: string;
  /** Резервная модель: только проблемные страницы накладной после штатного распознавания. */
  invoiceFallbackModel: string;
  /** Чтение меню с фото и PDF. Таблицы и текст читает основная модель. */
  menuModel: string;
  /** Распознавание голоса: модель OpenAI и предел одной записи. */
  speech: { model: string; maxSeconds: number; maxBytes: number };
  limits: {
    /** Вложение: размер файла и сколько файлов в одном сообщении. */
    maxFileBytes: number;
    maxFilesPerMessage: number;
    /** Сколько файлов принимает один запрос загрузки и сколько файлов бывает у одной накладной. */
    maxFilesPerUpload: number;
    /** Сколько страниц меню (фото, страниц PDF или частей таблицы) читается за один раз. */
    maxMenuPages: number;
    /** Сколько страниц одной накладной можно отправить резервной модели. */
    maxFallbackPages: number;
    /** Сколько раз за одно действие можно вызвать модель (все модели вместе). */
    maxModelCallsPerAction: number;
    /** Время на всё действие и на один вызов модели. */
    actionTimeoutMs: number;
    modelTimeoutMs: number;
    /** Вывод одного вызова вместе с рассуждениями модели. */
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
    smartModel: (env.OPENAI_SMART_MODEL ?? '').trim() || 'gpt-6.2-sol',
    invoiceFallbackModel: (env.OPENAI_INVOICE_FALLBACK_MODEL ?? '').trim() || 'gpt-6.2-sol',
    menuModel: (env.OPENAI_MENU_MODEL ?? '').trim() || (env.OPENAI_SMART_MODEL ?? '').trim() || 'gpt-6.2-sol',
    speech: {
      model: (env.OPENAI_TRANSCRIBE_MODEL ?? '').trim() || 'gpt-transcribe',
      maxSeconds: int(env.EDU_AI_MAX_VOICE_SEC, 180, 10, 600),
      maxBytes: 12 * 1024 * 1024,
    },
    limits: {
      maxFileBytes: int(env.EDU_AI_MAX_FILE_MB, 10, 1, 12) * 1024 * 1024,
      maxFilesPerMessage: 6,
      maxFilesPerUpload: 2,
      maxMenuPages: int(env.EDU_AI_MAX_MENU_PAGES, 12, 1, 24),
      maxFallbackPages: int(env.EDU_AI_MAX_FALLBACK_PAGES, 4, 1, 12),
      maxModelCallsPerAction: int(env.EDU_AI_MAX_MODEL_CALLS, 10, 2, 20),
      actionTimeoutMs: int(env.EDU_AI_ACTION_TIMEOUT_SEC, 240, 30, 600) * 1000,
      modelTimeoutMs: int(env.EDU_AI_MODEL_TIMEOUT_SEC, 60, 10, 180) * 1000,
      maxOutputTokens: int(env.EDU_AI_MAX_OUTPUT_TOKENS, 12000, 500, 32000),
      historyMessages: 20,
      maxMessageChars: 4000,
    },
  };
}

export const EDU_AI_CONFIG = Symbol('EDU_AI_CONFIG');
