import type { AiEffort } from './ai-provider';
import type { EduAiConfig } from './edu-ai.config';

/**
 * Режим ответа, который выбирает пользователь. «Авто» — по умолчанию: сервер сам решает, хватит ли быстрой модели
 * или вопрос требует рассуждений над данными.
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

/**
 * Вид запроса для «Авто». Модель называет вид, а не «сложность»: на вопрос «сложно ли это» она перестраховывается
 * и отдаёт дорогой модели даже «как дела сегодня». Сильная модель — только для того, где нужно думать над данными.
 */
const TASKS: Record<string, { level: 'fast' | 'smart'; about: string }> = {
  talk: { level: 'fast', about: 'разговор, общий вопрос, как что-то сделать в программе, текст, перевод, идея. «Что ты умеешь?», «Придумай описание для лагмана»' },
  action: { level: 'fast', about: 'создать, изменить, удалить или записать: блюдо, цену, техкарту, расход, списание, стол, накладную. «Поставь лагман 280 сом»' },
  look: { level: 'fast', about: 'узнать или показать то, что есть в данных: цифру, список, отчёт, топ, остатки, сравнение двух периодов по цифрам. '
    + '«Как дела сегодня?», «Сколько зарплаты я должен?», «Покажи все транзакции за неделю», «Кто продал больше всех?», «Выручка за месяц и за прошлый»' },
  count: { level: 'fast', about: 'посчитать в несколько действий: наценка, доля, средний чек, себестоимость порции, зарплата. «Какая маржа, если поднять цену до 300?»' },
  why: { level: 'smart', about: 'найти причину, почему показатель изменился. «Почему упала выручка на этой неделе?»' },
  plan: { level: 'smart', about: 'прогноз или план по данным заведения: закупки, графики, сценарии для всего меню. «Сколько сырья закупить на две недели?»' },
  audit: { level: 'smart', about: 'поиск нарушений, краж, потерь и ошибок среди множества записей. «Есть ли подозрительные отмены?»' },
  review: { level: 'smart', about: 'большой разбор заведения с выводами и советами или явная просьба подумать подробно. «Разбери бизнес за месяц и скажи, что улучшить»' },
};

export const ROUTE_SCHEMA = {
  name: 'route',
  schema: { type: 'object', properties: { task: { type: 'string', enum: Object.keys(TASKS) } }, required: ['task'], additionalProperties: false },
};

export const ROUTE_PROMPT = [
  'Определи вид последнего сообщения пользователя кассовой системы кафе. Оно может быть на русском, кыргызском или вперемешку. На само сообщение не отвечай.',
  ...Object.entries(TASKS).map(([task, { about }]) => `${task} — ${about}.`),
  'Оценивай только последнее сообщение; предыдущие нужны, чтобы понять, о чём речь. Сложность прошлых вопросов на выбор не влияет.',
  'why, plan, audit и review выбирай, только когда пользователь прямо просит об этом. Сомневаешься — бери look.',
].join('\n');

/** Что видит модель, выбирающая вид: последнее сообщение отдельно от того, что было до него. */
export function routeInput(before: string[], text: string) {
  return `${before.length ? `Предыдущие сообщения:\n${before.map((part) => part.slice(0, 400)).join('\n')}\n\n` : ''}Последнее сообщение:\n${text.slice(0, 1500)}`;
}

const SMALL_TALK = /^(привет|здравствуй(те)?|салам(атсызбы|атсыңбы)?|добрый (день|вечер)|доброе утро|спасибо|рахмат|чоң рахмат|ок|окей|хорошо|понятно|ясно|жакшы|макул)[\s!.,)]*$/i;

/**
 * Короткие реплики и накладные выбора не требуют: лишний вызов модели только задержал бы ответ.
 * Короткое продолжение («да», «за месяц») остаётся на том же уровне, что и прошлый ответ, но «Максимум» сам не включается:
 * он расходует лимит в несколько раз быстрее, поэтому его выбирает только пользователь.
 */
export function obviousLevel(text: string, hasAttachments: boolean, previous: AiLevel | null = null): AiLevel | null {
  if (hasAttachments) return 'fast';
  const clean = text.trim();
  if (!clean || SMALL_TALK.test(clean)) return 'fast';
  return clean.length <= 14 && !/[?？]/.test(clean) && clean.split(/\s+/).length <= 2 ? (previous === 'deep' ? 'smart' : previous ?? 'fast') : null;
}

export function readLevel(text: string): AiLevel {
  try {
    const { task } = JSON.parse(text) as { task?: unknown };
    if (typeof task === 'string' && Object.keys(TASKS).includes(task)) return TASKS[task].level;
  } catch { /* модель ответила не по схеме */ }
  return 'fast';
}
