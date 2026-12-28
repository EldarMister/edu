import { Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsISO8601, IsNotEmpty, IsNumber, IsOptional, IsString, IsUUID, Matches, MaxLength, Min, ValidateNested,
} from 'class-validator';
import { PaymentMethod } from '@prisma/client';
import { PaymentPartDto } from '../payments/dto/pay.dto';
import { CreateOrderItemDto } from '../orders/dto/create-order.dto';

export class SoldModifierDto {
  @IsString() @IsNotEmpty() optionId: string;
  @IsInt() @Min(1) quantity: number;
  @IsString() @MaxLength(200) name: string;
  @IsNumber() @Min(0) price: number;
}

/** A dish as it was sold at the till: with its price and with an id of its own. */
export class OfflineItemDto extends CreateOrderItemDto {
  @IsUUID() declare id: string;
  @IsNumber() @Min(0) unit: number;
  @IsNumber() @Min(0) unitFinal: number;
  @IsOptional() @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => SoldModifierDto) soldModifiers?: SoldModifierDto[];
  @IsOptional() @IsArray() @ArrayMaxSize(100) @IsString({ each: true }) excludedNames?: string[];
}

export const OFFLINE_KINDS = ['create', 'add', 'served', 'cancel', 'cancel-item', 'pay'] as const;

export class OfflineOperationDto {
  /** The same operation keeps its id however many times it is sent. */
  @IsUUID() id: string;
  @IsIn(OFFLINE_KINDS) kind: typeof OFFLINE_KINDS[number];
  @IsISO8601() at: string;
  @IsString() @IsNotEmpty() @MaxLength(2000) pass: string;

  // A new order. The id of the order is its key against a repeated creation.
  @IsOptional() @IsString() tableId?: string;
  @IsOptional() @IsBoolean() delivery?: boolean;
  @IsOptional() @IsString() @MaxLength(100) orderSourceId?: string;
  @IsOptional() @IsString() @MaxLength(500) comment?: string;
  /** «№А5»: a letter of the till and a count of its own. */
  @IsOptional() @Matches(/^№[А-Я]{1,2}\d{1,5}$/) number?: string;
  @IsOptional() @IsBoolean() roundOrderTotal?: boolean;

  /** Added dishes may have reached the server with this key before the connection broke. */
  @IsOptional() @IsString() @MaxLength(100) key?: string;
  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(300) @ValidateNested({ each: true }) @Type(() => OfflineItemDto) items?: OfflineItemDto[];
  /** Dishes the till has printed a kitchen ticket about itself. */
  @IsOptional() @IsArray() @ArrayMaxSize(300) @IsUUID(undefined, { each: true }) told?: string[];

  @IsOptional() @IsUUID() itemId?: string;
  /** A part of the dish is cancelled: so many portions of those that were in the order. */
  @IsOptional() @IsInt() @Min(1) quantity?: number;
  @IsOptional() @IsInt() @Min(1) expectedQuantity?: number;
  @IsOptional() @IsString() @MaxLength(300) reason?: string;

  @IsOptional() @IsIn(Object.values(PaymentMethod)) method?: PaymentMethod;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) cashAmount?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) qrAmount?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) cardAmount?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => PaymentPartDto) splitPayments?: PaymentPartDto[];
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) expectedAmount?: number;
}

export class OfflineOrderDto {
  @IsUUID() orderId: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => OfflineOperationDto) operations: OfflineOperationDto[];
}

export class OfflineCashShiftDto {
  @IsISO8601() at: string;
  @IsString() @IsNotEmpty() @MaxLength(2000) pass: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) amount: number;
}
