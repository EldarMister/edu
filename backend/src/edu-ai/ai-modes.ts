import type { AiEffort } from './ai-provider';
import type { EduAiConfig } from './edu-ai.config';

/**
 * Режим ответа, который выбирает пользователь. «Авто» — по умолчанию: сервер сам решает, хватит ли быстрой модели
 * или нужен глубокий разбор.
 */
export const AI_MODES = ['auto', 'fast', 'smart', 'deep'] as const;
export type AiMode = typeof AI_MODES[number];
export type AiLevel = Exclude<AiMode, 'auto'>;

/** Чем и в каких пределах готовится один ответ. */
export interface AiProfile {
  level: AiLevel;
  model: string;
  effort: AiEffort;
  maxCalls: number;
  /** Включает рассуждения модели: при малом пределе она молча обрывается, не дойдя до ответа. */
  maxOutputTokens: number;
  modelTimeoutMs: number;
  actionTimeoutMs: number;
  /** Сколько таблиц можно показать в одном ответе. */
  maxReports: number;
}

export function profileFor(level: AiLevel, config: EduAiConfig): AiProfile {
  const { model, smartModel, limits } = config;
  const scaled = (times: number) => ({
    maxCalls: Math.min(40, limits.maxModelCallsPerAction * times),
    maxOutputTokens: Math.min(64_000, limits.maxOutputTokens * times),
    modelTimeoutMs: Math.min(300_000, limits.modelTimeoutMs * times),
    actionTimeoutMs: Math.min(900_000, limits.actionTimeoutMs * times),
  });
  if (level === 'deep') return { level, model: smartModel, effort: 'high', ...scaled(3), maxReports: 5 };
  if (level === 'smart') return { level, model: smartModel, effort: 'medium', ...scaled(2), maxReports: 4 };
  return { level, model, effort: 'medium', ...scaled(1), maxReports: 3 };
}

/** «gpt-6.2-sol» → «6.2 Sol»: как модель подписана в переключателе. */
export function modelLabel(model: string) {
  const [, version, name] = /^gpt-([\d.]+)-?([a-z]+)?/i.exec(model) ?? [];
  return version ? `${version}${name ? ` ${name[0].toUpperCase()}${name.slice(1)}` : ''}` : model;
}

/** Режимы для переключателя в чате: подписи моделей берутся из настроек сервера. */
export function modesFor(config: EduAiConfig) {
  return [
    { mode: 'auto' as const, model: null },
    ...(['fast', 'smart', 'deep'] as const).map((level) => ({ mode: level, model: modelLabel(profileFor(level, config).model) })),
  ];
}

export const ROUTE_SCHEMA = {
  name: 'route',
  schema: { type: 'object', properties: { level: { type: 'string', enum: ['fast', 'smart', 'deep'] } }, required: ['level'], additionalProperties: false },
};

export const ROUTE_PROMPT = [
  'Ты выбираешь, какой модели отдать запрос пользователя кассовой системы кафе. Запрос может быть на русском, кыргызском или вперемешку. На сам запрос не отвечай.',
  'fast — приветствие, простой вопрос, одно действие с карточкой (блюдо, цена, склад, списание, расход), накладная, один готовый отчёт или одна цифра.',
  'smart — нужно найти конкретные чеки, транзакции или смены, сравнить периоды или сотрудников, посчитать по своим условиям, объяснить причину, дать совет по работе заведения.',
  'deep — многошаговый разбор: прогноз, план закупок, поиск нарушений и потерь, расчёт сценариев «что если», стратегия, несколько связанных вопросов сразу.',
  'Сомневаешься между двумя — бери более сильный.',
].join('\n');

const SMALL_TALK = /^(привет|здравствуй(те)?|салам(атсызбы|атсыңбы)?|добрый (день|вечер)|доброе утро|спасибо|рахмат|чоң рахмат|ок|окей|хорошо|понятно|ясно|жакшы|макул)[\s!.,)]*$/i;

/**
 * Короткие реплики и накладные выбора не требуют: лишний вызов модели только задержал бы ответ.
 * Короткое продолжение («да», «за месяц») остаётся на том же уровне, что и прошлый ответ.
 */
export function obviousLevel(text: string, hasAttachments: boolean, previous: AiLevel | null = null): AiLevel | null {
  if (hasAttachments) return 'fast';
  const clean = text.trim();
  if (!clean || SMALL_TALK.test(clean)) return 'fast';
  return clean.length <= 14 && !/[?？]/.test(clean) && clean.split(/\s+/).length <= 2 ? previous ?? 'fast' : null;
}

export function readLevel(text: string): AiLevel {
  try {
    const { level } = JSON.parse(text) as { level?: unknown };
    if (level === 'fast' || level === 'smart' || level === 'deep') return level;
  } catch { /* модель ответила не по схеме */ }
  return 'smart';
}
