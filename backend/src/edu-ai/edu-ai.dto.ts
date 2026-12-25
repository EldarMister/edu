import { Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsObject, IsOptional, IsString, IsUUID, Max, MaxLength, Min, ValidateIf,
} from 'class-validator';

import { AI_MODES, type AiMode } from './ai-modes';
import { SPEECH_LANGUAGES, type SpeechLanguage } from './ai-speech.service';

export class SendAiMessageDto {
  @IsOptional() @IsUUID()
  conversationId?: string;

  @IsOptional() @IsString() @MaxLength(8000)
  text?: string;

  @IsOptional() @IsArray() @ArrayMaxSize(12) @IsUUID(undefined, { each: true })
  attachmentIds?: string[];

  /** Ключ сообщения с клиента: повторная отправка не создаёт второе сообщение. */
  @IsOptional() @IsString() @MaxLength(80)
  clientKey?: string;

  /** Режим ответа. Без него — «Авто»: сервер выбирает модель сам. */
  @IsOptional() @IsIn(AI_MODES)
  mode?: AiMode;

  /** Карточки, которые умеет рисовать приложение. Приложение прежней версии поля не шлёт — и новых карточек не получает. */
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(40, { each: true })
  cards?: string[];
}

export class AiVoiceDto {
  /** Язык речи; auto — определить по записи. */
  @IsOptional() @IsIn(SPEECH_LANGUAGES)
  language?: SpeechLanguage;

  /** Длина записи по часам клиента, мс: нужна, если сервис распознавания её не вернёт. */
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(3_600_000)
  durationMs?: number;
}

export class UpdateAiProposalDto {
  /** Содержимое превью после правки пользователя. Сервер проверяет его по типу предложения. */
  @IsObject()
  payload: Record<string, unknown>;
}

/** Тариф EDU AI в /platform. Цены моделей — $ за 1 млн токенов. */
export class UpdateAiTariffDto {
  @IsOptional() @IsObject()
  modelPrices?: Record<string, { input: number; cachedInput?: number; cacheWrite?: number; output: number }>;

  @IsOptional() @Type(() => Number) @IsNumber() @Min(1) @Max(100000)
  usdRate?: number;

  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(95)
  marginPercent?: number;

  /** Лимиты расходов на модели, $. */
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0.01) @Max(100000)
  budgetUsd?: number;

  @IsOptional() @Type(() => Number) @IsNumber() @Min(0.01) @Max(100000)
  proBudgetUsd?: number;

  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) @Max(100000)
  trialBudgetUsd?: number;

  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) @Max(100)
  feePercent?: number;

  @IsOptional() @Type(() => Number) @IsNumber() @Min(0.000001) @Max(100)
  speechMinuteUsd?: number;

  /** Цена «Базового» вручную: действует, когда автоцена выключена. */
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) @Max(10000000)
  priceMonthly?: number;

  @IsOptional() @IsBoolean()
  autoPrice?: boolean;

  @IsOptional() @IsBoolean()
  autoRates?: boolean;

  @IsOptional() @ValidateIf((_, value) => value !== null) @Type(() => Number) @IsNumber() @Min(0) @Max(10000000)
  proPriceMonthly?: number | null;
}

export class SubscribeAiDto {
  @IsOptional() @IsIn(['basic', 'pro'])
  plan?: 'basic' | 'pro';
}
