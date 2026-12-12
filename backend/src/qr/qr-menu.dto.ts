import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Transform } from 'class-transformer';

/** Языки подписей гостевой страницы. */
export const QR_MENU_LANGUAGES = ['ru', 'ky', 'en'] as const;

/** Контакты, Wi-Fi и соцсети — необязательные текстовые поля настроек QR-меню. */
export const QR_MENU_TEXT_FIELDS = [
  'phone', 'email', 'address', 'city', 'postalCode', 'country', 'wifiName', 'wifiPassword',
  'instagram', 'facebook', 'tiktok', 'telegram', 'twitter', 'youtube',
] as const;
export type QrMenuTextField = (typeof QR_MENU_TEXT_FIELDS)[number];

/** Приходят только изменённые поля: вкладки кабинета не затирают друг друга. */
export class UpdateQrMenuSettingsDto {
  @IsOptional() @IsString() @MaxLength(80)
  displayName?: string;

  @IsOptional() @Matches(/^#[0-9a-fA-F]{6}$/, { message: 'Цвет укажите в формате #RRGGBB' })
  accentColor?: string;

  @IsOptional() @IsIn(QR_MENU_LANGUAGES)
  language?: string;

  @IsOptional() @IsBoolean()
  reviewsEnabled?: boolean;

  /** Новый логотип (data URL) или null, чтобы убрать. */
  @IsOptional() @IsString() @MaxLength(600_000)
  logo?: string | null;

  @IsOptional() @IsString() @MaxLength(40)
  phone?: string;

  @IsOptional() @IsString() @MaxLength(120)
  email?: string;

  @IsOptional() @IsString() @MaxLength(200)
  address?: string;

  @IsOptional() @IsString() @MaxLength(80)
  city?: string;

  @IsOptional() @IsString() @MaxLength(20)
  postalCode?: string;

  @IsOptional() @IsString() @MaxLength(80)
  country?: string;

  @IsOptional() @IsString() @MaxLength(64)
  wifiName?: string;

  @IsOptional() @IsString() @MaxLength(64)
  wifiPassword?: string;

  @IsOptional() @IsString() @MaxLength(200)
  instagram?: string;

  @IsOptional() @IsString() @MaxLength(200)
  facebook?: string;

  @IsOptional() @IsString() @MaxLength(200)
  tiktok?: string;

  @IsOptional() @IsString() @MaxLength(200)
  telegram?: string;

  @IsOptional() @IsString() @MaxLength(200)
  twitter?: string;

  @IsOptional() @IsString() @MaxLength(200)
  youtube?: string;
}

export class AddQrSlideDto {
  /** Картинка слайда — data URL; клиент сжимает её перед загрузкой. */
  @IsString() @MaxLength(1_500_000)
  image!: string;
}

export class OrderQrSlidesDto {
  @IsArray() @ArrayMaxSize(50) @IsString({ each: true })
  ids!: string[];
}

export class QrVisibleDto {
  @IsBoolean()
  visible!: boolean;
}

/** Новый порядок: id категорий либо id блюд одной категории в нужной последовательности. */
export class OrderQrMenuDto {
  @IsOptional() @IsArray() @ArrayMaxSize(2000) @IsString({ each: true })
  categoryIds?: string[];

  @IsOptional() @IsArray() @ArrayMaxSize(2000) @IsString({ each: true })
  dishIds?: string[];
}

/** Гость открыл меню — для статистики «Гости / Просмотры». */
export class QrVisitDto {
  @IsOptional() @IsString() @MaxLength(100)
  guestKey?: string;
}

export class QrReviewDto {
  @IsString() @MaxLength(100)
  guestKey!: string;

  @IsInt() @Min(1) @Max(5)
  rating!: number;

  @IsOptional() @IsString() @MaxLength(1000)
  text?: string;

  @IsOptional() @IsString() @MaxLength(60)
  authorName?: string;
}

/** Адрес страницы онлайн-меню: /m/<slug>. Латиница, цифры и дефис, 3–40 знаков. */
export const ONLINE_MENU_SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$/;

export class UpdateOnlineMenuLinkDto {
  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @Matches(ONLINE_MENU_SLUG_RE, { message: 'Адрес: 3–40 знаков — латинские буквы, цифры и дефис' })
  slug!: string;
}
