import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsEnum, IsString, IsNotEmpty, IsOptional, IsNumber, IsUUID, Min, ValidateNested } from 'class-validator';
import { PaymentMethod } from '@prisma/client';

export class PaymentPartDto {
  @IsEnum(PaymentMethod)
  method: PaymentMethod;

  @IsNumber()
  @Min(0)
  amount: number;
}

export class PayDto {
  @IsString()
  @IsNotEmpty()
  orderId: string;

  @IsEnum(PaymentMethod)
  method: PaymentMethod;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  expectedAmount?: number;

  // Суммы по способам смешанной оплаты (method = mixed).
  @IsOptional()
  @IsNumber()
  @Min(0)
  cashAmount?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  qrAmount?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  cardAmount?: number;

  // A promotion from «Маркетинг → Скидки и акции». Its size is worked out on the server; expectedAmount is then the check with it.
  @IsOptional()
  @IsUUID()
  promotionId?: string;

  // For a birthday promotion: the employee confirms it is the guest's birthday. A real boolean only, not «false» as text.
  @IsOptional()
  @Type(() => Object)
  @IsBoolean()
  birthdayConfirmed?: boolean;

  // Для раздельной оплаты: отдельные платежи гостей, сохраняются как split.
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PaymentPartDto)
  splitPayments?: PaymentPartDto[];
}
