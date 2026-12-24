import type { AiEffort, AiInputItem, AiToolDef } from './ai-provider';
import type { EduAiConfig } from './edu-ai.config';

/**
 * Режим ответа, который выбирает пользователь. «Авто» — по умолчанию: отвечает быстрая модель, а сильная подключается
 * посреди ответа, только если данные уже собраны и вывод по ним действительно сложный (см. HANDOFF_TOOL).
 * «Максимум» сам не включается: он расходует лимит в несколько раз быстрее, поэтому его выбирает только пользователь.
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

/** Меньше стольких строк данных — разбирать нечего: вывод сделает и быстрая модель. */
export const HANDOFF_MIN_ROWS = 5;

/**
 * Передача ответа сильной модели в режиме «Авто». Решение принимается не по формулировке вопроса, а когда данные уже видны:
 * «почему упала выручка» при трёх чеках — простой вопрос, и дорогая модель для него не нужна.
 */
export const HANDOFF_TOOL: AiToolDef = {
  name: 'hand_to_expert',
  description: 'Передаёт ответ сильной, но дорогой модели: она увидит весь диалог и собранные данные. Вызывай редко и только когда выполнено всё сразу: '
    + 'пользователь просит найти причину, составить прогноз или план, найти нарушения или сделать большой разбор; данные ты уже собрал; '
    + 'вывод требует связать несколько показателей, и сам ты в нём не уверен.',
  parameters: {
    type: 'object',
    properties: { reason: { type: 'string', enum: ['cause', 'plan', 'audit', 'review'], description: 'cause — причина изменения, plan — прогноз или план, audit — поиск нарушений и потерь, review — большой разбор с советами.' } },
    required: ['reason'], additionalProperties: false,
  },
};

export const HANDOFF_RULE = [
  '',
  'Кто отвечает:',
  'Отвечай сам: почти все вопросы тебе по силам. Цифра, список, отчёт, «как дела», зарплата, остатки, топ, сравнение периодов, расчёт, любое действие, текст или совет — это всегда твоя работа, hand_to_expert для них не вызывай. '
    + 'Он нужен только для запутанного вывода по уже собранным данным. Сомневаешься — отвечай сам.',
].join('\n');

/**
 * Диалог для другой модели: чужие рассуждения зашифрованы, прочитать их она не может, а элементы с id без них сервер отклоняет.
 * Вызовы функций и их результаты остаются.
 */
export function forAnotherModel(input: AiInputItem[]): AiInputItem[] {
  return input.filter((item) => !('type' in item && item.type === 'reasoning')).map((item) => {
    if (!('id' in item)) return item;
    const { id: _id, ...rest } = item as Record<string, unknown>;
    return rest;
  });
}
