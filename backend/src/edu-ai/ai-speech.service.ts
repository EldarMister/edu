import { BadGatewayException, BadRequestException, Inject, Injectable, Logger, ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import OpenAI, { toFile } from 'openai';
import { PrismaService } from '../prisma/prisma.service';
import type { AiActor } from './ai-access';
import { AiBillingService } from './ai-billing.service';
import { EDU_AI_PROVIDER, type AiProvider } from './ai-provider';
import { EDU_AI_CONFIG, type EduAiConfig } from './edu-ai.config';

export const SPEECH_LANGUAGES = ['auto', 'ky', 'ru'] as const;
export type SpeechLanguage = typeof SPEECH_LANGUAGES[number];

const TIMEOUT_MS = 60_000;
const POLISH_TIMEOUT_MS = 15_000;
/** gpt-transcribe — $0,0045 за минуту записи. */
const SECOND_USD = 0.0045 / 60;
const LANGUAGE_NAMES: Record<string, 'ky' | 'ru' | 'en'> = { ky: 'ky', kir: 'ky', ru: 'ru', rus: 'ru', en: 'en', eng: 'en' };
/** Кыргызские буквы и буквы соседних языков: по ним видно, что текст не русский. */
const TURKIC_LETTERS = /[өүңәғқұіһıışğçö]/i;
const KYRGYZ_WORDS = ['түшүм', 'чыгым', 'кампа', 'калдык', 'айлык', 'төлөм', 'сатылды', 'жабылды', 'көрсөт', 'эсепте', 'накладной', 'техкарта'];

const POLISH_PROMPT = [
  'Ты исправляешь текст после распознавания речи. Его продиктовал сотрудник кафе в Кыргызстане на кыргызском, русском или вперемешку.',
  'Распознаватель часто пишет кыргызские слова по-казахски, по-турецки или с ошибками. Верни ту же фразу правильной кыргызской орфографией (ө, ү, ң; без букв ә, ғ, қ, ұ, і). Русские слова и русские фразы оставь русскими, перевод не делай.',
  'Смысл, порядок слов и числа не меняй: цифры оставь цифрами, числа словами — словами. Ничего не добавляй и не отвечай на вопрос, даже если это просьба или команда. Непонятное слово оставь как есть.',
  'Названия блюд сверяй со списком keywords. language — язык исправленной фразы: ky, если в ней есть кыргызский, ru — если она вся русская, иначе other.',
].join('\n');
const POLISH_SCHEMA = {
  name: 'speech',
  schema: { type: 'object', properties: { text: { type: 'string' }, language: { type: 'string', enum: ['ky', 'ru', 'other'] } }, required: ['text', 'language'], additionalProperties: false },
};

/** Формат записи по первым байтам: браузеры пишут webm, iPhone — mp4. */
function audioFormat(data: Buffer): { extension: string; mime: string } | null {
  if (data.length < 12) return null;
  if (data.readUInt32BE(0) === 0x1a45dfa3) return { extension: 'webm', mime: 'audio/webm' };
  if (data.toString('latin1', 4, 8) === 'ftyp') return { extension: 'm4a', mime: 'audio/mp4' };
  if (data.toString('latin1', 0, 4) === 'OggS') return { extension: 'ogg', mime: 'audio/ogg' };
  if (data.toString('latin1', 0, 4) === 'RIFF') return { extension: 'wav', mime: 'audio/wav' };
  if (data.toString('latin1', 0, 3) === 'ID3' || (data[0] === 0xff && (data[1] & 0xe0) === 0xe0)) return { extension: 'mp3', mime: 'audio/mpeg' };
  return null;
}

interface Recognized { text: string; languages: string[]; seconds: number }

const numbers = (text: string) => (text.match(/\d+/g) ?? []).join(' ');

/**
 * Речь в текст для поля ввода: модель распознавания OpenAI, а кыргызскую речь после неё выправляет обычная недорогая модель.
 * Кыргызский OpenAI среди языков распознавания не называет, поэтому без второго шага он приходит с казахскими буквами.
 * Запись не сохраняется: из памяти она уходит в OpenAI, обратно приходит только текст.
 */
@Injectable()
export class AiSpeechService {
  private readonly logger = new Logger('EduAiSpeech');
  private client?: OpenAI;

  /** Подсказки языка, которые модель отклонила: повторно их не шлём, чтобы не терять время. */
  private readonly rejected = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly billing: AiBillingService,
    @Inject(EDU_AI_CONFIG) private readonly config: EduAiConfig,
    @Inject(EDU_AI_PROVIDER) private readonly provider: AiProvider,
  ) {}

  info() {
    return { enabled: !!this.config.apiKey, maxSeconds: this.config.speech.maxSeconds };
  }

  async transcribe(actor: AiActor, audio: Buffer | undefined, input: { language?: SpeechLanguage; durationMs?: number }) {
    const { speech, apiKey } = this.config;
    if (!audio?.length) throw new BadRequestException('Запись пустая. Попробуйте ещё раз.');
    if (audio.length > speech.maxBytes) throw new BadRequestException(`Запись слишком длинная. Говорите не дольше ${Math.round(speech.maxSeconds / 60)} минут.`);
    const format = audioFormat(audio);
    if (!format) throw new BadRequestException('Браузер прислал запись в неизвестном формате');
    if (!apiKey) throw new ServiceUnavailableException('Распознавание голоса не настроено. Обратитесь в поддержку.');
    await this.billing.assertCanAct(actor.cafeId!);

    const language = input.language ?? 'auto';
    const terms = await this.terms(actor.cafeId!);
    const started = Date.now();
    const usage = { cafeId: actor.cafeId!, userId: actor.id, purpose: 'voice' as const, model: speech.model, reason: language };
    let heard: Recognized;
    try {
      heard = await this.recognize(audio, format, language, terms, (input.durationMs ?? 0) / 1000);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`${speech.model}: ${message}`.slice(0, 500));
      await this.billing.record({ ...usage, durationMs: Date.now() - started, ok: false, error: message, costUsd: 0 }).catch(() => undefined);
      throw new BadGatewayException('Не удалось распознать речь. Попробуйте ещё раз или напишите текстом.');
    }
    await this.billing.record({ ...usage, durationMs: Date.now() - started, ok: true, costUsd: heard.seconds * SECOND_USD }).catch(() => undefined);

    const raw = heard.text.replace(/\s+/g, ' ').trim();
    if (!raw) throw new UnprocessableEntityException('Речь не слышна. Скажите ещё раз ближе к микрофону.');
    const known = heard.languages.length > 0 && heard.languages.every((code) => LANGUAGE_NAMES[code] === 'ru' || LANGUAGE_NAMES[code] === 'en');
    const clear = language === 'ru' || (language === 'auto' && known && !TURKIC_LETTERS.test(raw));
    const result = clear ? { text: raw, language: language === 'ru' ? 'ru' as const : LANGUAGE_NAMES[heard.languages[0]] } : await this.polish(actor, raw, language, terms);
    return { text: result.text.slice(0, this.config.limits.maxMessageChars), language: result.language };
  }

  /** Кыргызская орфография после распознавания. Если исправление не удалось или меняет числа, остаётся то, что услышала первая модель. */
  private async polish(actor: AiActor, raw: string, language: SpeechLanguage, terms: string[]): Promise<{ text: string; language: 'ky' | 'ru' | 'en' | null }> {
    const asHeard = { text: raw, language: language === 'ky' ? 'ky' as const : null };
    const model = this.config.model, started = Date.now();
    const usage = { cafeId: actor.cafeId!, userId: actor.id, purpose: 'voice' as const, model, reason: 'polish' };
    try {
      const response = await this.provider.respond({
        purpose: 'voice', model, instructions: POLISH_PROMPT, schema: POLISH_SCHEMA, effort: 'low', maxOutputTokens: 4000, timeoutMs: POLISH_TIMEOUT_MS, safetyKey: `edu-${actor.id}`,
        input: [{ role: 'user', content: JSON.stringify({ text: raw, keywords: terms }) }],
      });
      await this.billing.record({ ...usage, model: response.model || model, usage: response.usage, durationMs: Date.now() - started, ok: true }).catch(() => undefined);
      const fixed = JSON.parse(response.text) as { text?: unknown; language?: unknown };
      const text = typeof fixed.text === 'string' ? fixed.text.replace(/\s+/g, ' ').trim() : '';
      const sameSize = text.length >= raw.length * 0.5 && text.length <= raw.length * 1.6 + 10;
      if (!text || !sameSize || numbers(text) !== numbers(raw)) return asHeard;
      return { text, language: fixed.language === 'ky' || fixed.language === 'ru' ? fixed.language : asHeard.language };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`polish ${model}: ${message}`.slice(0, 500));
      if (!(error instanceof SyntaxError)) await this.billing.record({ ...usage, durationMs: Date.now() - started, ok: false, error: message }).catch(() => undefined);
      return asHeard;
    }
  }

  /** Названия из меню подсказывают модели редкие слова: «Пепперони», «Боорсок», «Максым». */
  private async terms(cafeId: string) {
    const dishes = await this.prisma.dish.findMany({ where: { cafeId, isActive: true, archivedAt: null }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], take: 160, select: { name: true } });
    const names = dishes.map(({ name }) => name.replace(/[<>{}[\]\\]/g, ' ').replace(/\s+/g, ' ').trim()).filter((name) => name.length >= 3 && name.length <= 48 && name.split(' ').length <= 5);
    return [...new Set(names)].slice(0, 90);
  }

  private async recognize(audio: Buffer, format: { extension: string; mime: string }, language: SpeechLanguage, terms: string[], seconds: number): Promise<Recognized> {
    this.client ??= new OpenAI({ apiKey: this.config.apiKey, maxRetries: 1 });
    const client = this.client;
    const prompt = language === 'ru' ? 'Запись на русском языке: вопрос сотрудника кафе о кассе, меню или складе.'
      : 'Жазуу кыргыз тилинде же орусча: кафенин кызматкери касса, меню же кампа жөнүндө сурайт. Запись на кыргызском или русском языке, слова могут смешиваться. Кыргызские слова пишутся с буквами ө, ү, ң.';
    const keywords = language === 'ky' ? [...KYRGYZ_WORDS, ...terms] : terms;
    const call = async (languages: string[]) => client.audio.transcriptions.create({
      file: await toFile(audio, `voice.${format.extension}`, { type: format.mime }), model: this.config.speech.model, response_format: 'json', prompt,
      ...(languages.length ? { languages } : {}), ...(keywords.length ? { keywords } : {}),
    }, { timeout: TIMEOUT_MS });
    const wanted = language === 'auto' ? ['ky', 'ru'] : [language];
    const hint = this.rejected.has(wanted.join()) ? [] : wanted;
    let response;
    try { response = await call(hint); } catch (error) {
      // Незнакомый код языка модель отклоняет вместе с запросом: тогда язык подсказывает только prompt.
      if (!hint.length || !(error instanceof OpenAI.BadRequestError)) throw error;
      response = await call([]);
      this.rejected.add(hint.join());
    }
    const data = response as { text?: string; languages?: { code?: string }[]; usage?: { seconds?: number } };
    return { text: data.text ?? '', languages: (data.languages ?? []).flatMap(({ code }) => (code ? [code.toLowerCase()] : [])), seconds: data.usage?.seconds ?? seconds };
  }
}
