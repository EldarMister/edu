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

  @IsOptional() @IsArray() @ArrayMaxSize(4) @IsUUID(undefined, { each: true })
  attachmentIds?: string[];

  /** Ключ сообщения с клиента: повторная отправка не создаёт второе сообщение. */
  @IsOptional() @IsString() @MaxLength(80)
  clientKey?: string;

  /** Режим ответа. Без него — «Авто»: сервер выбирает модель сам. */
  @IsOptional() @IsIn(AI_MODES)
  mode?: AiMode;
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

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100000)
  actionsPerMonth?: number;

  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(100000)
  trialActions?: number;

  @IsOptional() @Type(() => Number) @IsNumber() @Min(0.0001) @Max(100)
  actionCostUsd?: number;

  @IsOptional() @IsBoolean()
  autoPrice?: boolean;

  @IsOptional() @IsBoolean()
  autoRates?: boolean;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100000)
  proActionsPerMonth?: number;

  @IsOptional() @ValidateIf((_, value) => value !== null) @Type(() => Number) @IsNumber() @Min(0) @Max(10000000)
  proPriceMonthly?: number | null;
}

export class SubscribeAiDto {
  @IsOptional() @IsIn(['basic', 'pro'])
  plan?: 'basic' | 'pro';
}
