import { LoyaltyProgram } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayUnique, IsArray, IsBoolean, IsDateString, IsEnum, IsInt, IsLatitude, IsLongitude, IsNumber, IsOptional,
  IsString, IsUUID, Length, Matches, Max, MaxLength, Min, ValidateIf, ValidateNested } from 'class-validator';

const trim = Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));
const orNull = ValidateIf((_, value) => value !== null);

export class LoyaltyGroupDto {
  @trim @IsString() @Length(1, 60) name: string;
  @IsEnum(LoyaltyProgram) program: LoyaltyProgram;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) percent: number;
  @IsOptional() @Type(() => Object) @IsBoolean() isDefault?: boolean;
}

class LevelDto {
  @IsUUID() groupId: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(9_999_999_999) threshold: number;
}

/** «Программы лояльности». */
export class LoyaltyProgramsDto {
  @IsInt() @Min(0) @Max(100) maxBonusPercent: number;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(99_999_999) welcomeBonus: number;
  @Type(() => Object) @IsBoolean() bonusLevels: boolean;
  @Type(() => Object) @IsBoolean() discountLevels: boolean;
  @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => LevelDto) levels: LevelDto[];
}

/** «Исключения»: списки целиком. */
export class LoyaltyExclusionsDto {
  @IsArray() @ArrayUnique() @ArrayMaxSize(1000) @IsString({ each: true }) categoryIds: string[];
  @IsArray() @ArrayUnique() @ArrayMaxSize(5000) @IsString({ each: true }) dishIds: string[];
}

/** Карточка кафе у гостя. Приходит только изменённое: вкладки кабинета не затирают друг друга. Пусто — берётся из общих настроек кафе. */
export class LoyaltyCafeDto {
  @IsOptional() @trim @orNull @IsString() @MaxLength(80) displayName?: string | null;
  @IsOptional() @trim @orNull @IsString() @MaxLength(200) address?: string | null;
  @IsOptional() @orNull @IsLatitude() lat?: number | null;
  @IsOptional() @orNull @IsLongitude() lng?: number | null;
  @IsOptional() @trim @orNull @IsString() @MaxLength(40) phone?: string | null;
  @IsOptional() @trim @orNull @IsString() @MaxLength(120) email?: string | null;
  @IsOptional() @trim @orNull @IsString() @MaxLength(200) instagram?: string | null;
  @IsOptional() @trim @orNull @IsString() @MaxLength(200) facebook?: string | null;
  @IsOptional() @trim @orNull @IsString() @MaxLength(200) tiktok?: string | null;
  @IsOptional() @trim @orNull @IsString() @MaxLength(200) telegram?: string | null;
  @IsOptional() @trim @orNull @IsString() @MaxLength(200) twitter?: string | null;
  @IsOptional() @trim @orNull @IsString() @MaxLength(200) youtube?: string | null;
  /** data URL. */
  @IsOptional() @orNull @IsString() @MaxLength(600_000)
  @Matches(/^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/, { message: 'Логотип: картинка PNG, JPG или WEBP' })
  logoData?: string | null;
  /** Шапка, data URL. */
  @IsOptional() @orNull @IsString() @MaxLength(1_500_000)
  @Matches(/^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/, { message: 'Шапка: картинка PNG, JPG или WEBP' })
  coverData?: string | null;
}

export class LoyaltyClientDto {
  @trim @IsString() @Length(1, 100) name: string;
  @IsUUID() groupId: string;
  @IsOptional() @trim @orNull @IsString() @MaxLength(30) @Matches(/^$|^[\d\s-]{4,30}$/, { message: 'Номер карты состоит из цифр' })
  cardNumber?: string | null;
  @IsOptional() @orNull @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsDateString({ strict: true }) birthday?: string | null;
  @IsOptional() @trim @orNull @IsString() @MaxLength(500) comment?: string | null;
}

export class LoyaltyBonusDto {
  /** Начислить — больше нуля, списать — меньше. */
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(-99_999_999) @Max(99_999_999) amount: number;
  @trim @IsString() @Length(2, 200) comment: string;
}

export class LoyaltyArchiveDto {
  @Type(() => Object) @IsBoolean() archived: boolean;
}

class ImportRowDto {
  @trim @IsString() @Length(1, 100) name: string;
  @IsOptional() @trim @IsString() @MaxLength(30) @Matches(/^$|^[\d\s-]{4,30}$/, { message: 'Номер карты состоит из цифр' }) cardNumber?: string;
  @IsOptional() @trim @IsString() @MaxLength(60) group?: string;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(99_999_999) balance?: number;
}

export class LoyaltyImportDto {
  @IsArray() @ArrayMaxSize(2000) @ValidateNested({ each: true }) @Type(() => ImportRowDto) rows: ImportRowDto[];
}

export class LoyaltyPeriodDto {
  @IsOptional() @IsString() @MaxLength(10) from?: string;
  @IsOptional() @IsString() @MaxLength(10) to?: string;
}

export class LoyaltyIdentifyDto {
  @trim @IsString() @Length(4, 30) code: string;
}
