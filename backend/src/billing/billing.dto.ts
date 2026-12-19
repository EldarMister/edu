import {
  IsBoolean, IsEmail, IsIn, IsInt, IsISO8601, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateIf,
} from 'class-validator';

const MAX_PRICE = 99_999_999.99;
const MAX_QR_IMAGE = 3_000_000; // data URL до ~2 МБ картинки

/** Плательщик в счетах: вкладка «Настройки» оплаты подписки у владельца. */
export class UpdateBillingPayerDto {
  @IsOptional() @IsString() @MaxLength(200) name?: string | null;
  @IsOptional() @IsString() @MaxLength(40) inn?: string | null;
  @IsOptional() @IsString() @MaxLength(300) address?: string | null;
  @IsOptional() @ValidateIf((_, value) => !!value) @IsEmail({}, { message: 'Неверный e-mail' }) @MaxLength(200) email?: string | null;
  @IsOptional() @IsString() @MaxLength(40) phone?: string | null;
}

/** Вид владения и основной тариф кафе (супер-админ). */
export class UpdateCafePlanDto {
  @IsOptional() @IsIn(['subscription', 'lifetime']) ownership?: 'subscription' | 'lifetime';
  @IsOptional() @IsString() @MaxLength(80) planName?: string;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(MAX_PRICE) planPrice?: number;
  @IsOptional() @IsISO8601() trialEndsAt?: string | null;
}

/** Доп. продукт у кафе: статус, своя цена (null — цена каталога) и конец пробного периода. */
export class UpdateCafeProductDto {
  @IsOptional() @IsIn(['trial', 'active', 'disabled']) status?: 'trial' | 'active' | 'disabled';
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(MAX_PRICE) priceMonthly?: number | null;
  @IsOptional() @IsISO8601() trialEndsAt?: string | null;
}

export class CreateBillingInvoiceDto {
  @IsOptional() @IsInt() @Min(1) @Max(12) months?: number;
  @IsOptional() @IsISO8601() dueDate?: string;
  @IsOptional() @IsString() @MaxLength(500) comment?: string;
  /** Разовая позиция: установка, обучение, долг прошлого периода. */
  @IsOptional() @IsString() @MaxLength(200) customTitle?: string;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(MAX_PRICE) customAmount?: number;
}

export class PayBillingInvoiceDto {
  @IsOptional() @IsISO8601() paidAt?: string;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}

export class CreateBillingProductDto {
  @IsString() @Matches(/^[a-z][a-z0-9_]{1,39}$/, { message: 'Код: латиница, цифры и «_», от 2 символов' }) code!: string;
  @IsString() @MinLength(2) @MaxLength(80) name!: string;
  @IsOptional() @IsString() @MaxLength(300) description?: string;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(MAX_PRICE) priceMonthly?: number;
  @IsOptional() @IsInt() @Min(0) @Max(365) trialDays?: number;
  @IsOptional() @IsBoolean() isAvailable?: boolean;
}

export class UpdateBillingProductDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(80) name?: string;
  @IsOptional() @IsString() @MaxLength(300) description?: string | null;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(MAX_PRICE) priceMonthly?: number;
  @IsOptional() @IsInt() @Min(0) @Max(365) trialDays?: number;
  @IsOptional() @IsBoolean() isAvailable?: boolean;
}

/** Реквизиты для оплаты счетов, которые видит владелец кафе в окне «Оплатить». */
export class UpdateBillingSettingsDto {
  @IsOptional() @IsString() @MaxLength(200) recipientName?: string | null;
  @IsOptional() @IsString() @MaxLength(40) recipientInn?: string | null;
  @IsOptional() @IsString() @MaxLength(200) bankName?: string | null;
  @IsOptional() @IsString() @MaxLength(40) bankBik?: string | null;
  @IsOptional() @IsString() @MaxLength(60) bankAccount?: string | null;
  @IsOptional() @ValidateIf((_, value) => !!value) @IsString() @Matches(/^data:image\/(png|jpeg|webp);base64,/, { message: 'QR-код: картинка PNG, JPG или WEBP' })
  @MaxLength(MAX_QR_IMAGE) qrImage?: string | null;
  @IsOptional() @IsString() @MaxLength(120) managerName?: string | null;
  @IsOptional() @IsString() @MaxLength(40) managerPhone?: string | null;
  @IsOptional() @IsString() @MaxLength(500) paymentNote?: string | null;
  @IsOptional() @IsInt() @Min(1) @Max(60) dueDays?: number;
}
