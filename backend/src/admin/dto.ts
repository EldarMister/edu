import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Min,
  Max,
  MaxLength,
  IsArray,
  IsIn,
  ValidateNested,
} from 'class-validator';
import { Role, DiscountType, TableStatus, OrderStatus } from '@prisma/client';
import { CategorySourceRuleDto } from './catalog-source-rules.dto';
import { TablePlanEditDto } from './floor-plan.dto';

// ---------- Залы ----------
export class CreateHallDto {
  @IsString() @IsNotEmpty() @MaxLength(60)
  name: string;

  @IsOptional() @IsInt()
  sortOrder?: number;

  @IsOptional() @IsBoolean()
  useFloorPlan?: boolean | null;
}
export class UpdateHallDto {
  @IsOptional() @IsString() @MaxLength(60)
  name?: string;

  @IsOptional() @IsBoolean()
  isActive?: boolean;

  @IsOptional() @IsInt()
  sortOrder?: number;

  @IsOptional() @IsBoolean()
  useFloorPlan?: boolean | null;
}

// ---------- Столы ----------
export class CreateTableDto {
  @IsString() @IsNotEmpty()
  hallId: string;

  @IsOptional() @IsInt() @Min(1) @Max(2147483647)
  number?: number;

  @IsOptional() @IsString() @MaxLength(40)
  name?: string | null;

  @IsInt() @Min(1) @Max(2147483647)
  seats: number;

  @IsOptional() @ValidateNested() @Type(() => TablePlanEditDto)
  placement?: TablePlanEditDto;
}
export class UpdateTableDto {
  @IsOptional() @IsString()
  hallId?: string;

  @IsOptional() @IsInt() @Min(1) @Max(2147483647)
  number?: number;

  @IsOptional() @IsString() @MaxLength(40)
  name?: string | null;

  @IsOptional() @IsInt() @Min(1) @Max(2147483647)
  seats?: number;

  @IsOptional() @IsBoolean()
  isActive?: boolean;

  @IsOptional() @IsEnum(TableStatus)
  status?: TableStatus;

  @IsOptional() @ValidateNested() @Type(() => TablePlanEditDto)
  placement?: TablePlanEditDto;
}

// ---------- Категории ----------
class CategorySettingsDto {
  @IsOptional() @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => CategorySourceRuleDto)
  sourceRules?: CategorySourceRuleDto[];

  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(160)
  parentId?: string | null;

  @IsOptional() @IsIn(['inherit', 'none', 'explicit'])
  taxMode?: 'inherit' | 'none' | 'explicit';

  @IsOptional() @IsUUID()
  taxId?: string | null;

  @IsOptional() @IsIn(['#a1a1a1', '#e24747', '#f8a832', '#f4d81d', '#0bb73b', '#2981e4', '#2448bf', '#9d1d9b', '#333333', '#3bb990', '#47d41b', '#ff8b9d'])
  coverColor?: string;

  @IsOptional() @IsString() @MaxLength(1500000)
  imageUrl?: string;
}

export class CreateCategoryDto extends CategorySettingsDto {
  @IsString() @IsNotEmpty() @MaxLength(60)
  name: string;

  @IsOptional() @IsInt()
  sortOrder?: number;

  @IsOptional() @IsString() @MaxLength(64)
  prepStation?: string;
}
export class UpdateCategoryDto extends CategorySettingsDto {
  @IsOptional() @IsInt() @Min(1)
  position?: number;

  @IsOptional() @IsString() @MaxLength(60)
  name?: string;

  @IsOptional() @IsBoolean()
  isActive?: boolean;

  @IsOptional() @IsInt()
  sortOrder?: number;

  @IsOptional() @IsString() @MaxLength(64)
  prepStation?: string;
}

/** Удаление категории: что сделать с блюдами внутри. */
export class DeleteCategoryDto {
  // move — перенести блюда в другую категорию; delete — удалить вместе с блюдами.
  @IsOptional() @IsIn(['move', 'delete'])
  strategy?: 'move' | 'delete';

  @IsOptional() @IsString()
  targetCategoryId?: string;
}

/** Новый порядок категорий (массив id в нужной последовательности). */
export class ReorderCategoriesDto {
  @IsArray() @IsString({ each: true })
  ids: string[];
}

/** Массовый перенос блюд из одной категории в другую. */
export class MoveCategoryDishesDto {
  @IsString() @IsNotEmpty()
  fromCategoryId: string;

  @IsString() @IsNotEmpty()
  toCategoryId: string;
}

// ---------- Блюда ----------
export class DishVariantDto {
  @IsOptional() @IsString()
  id?: string;

  @IsString() @IsNotEmpty() @MaxLength(80)
  name: string;

  @IsNumber() @Min(0.01)
  price: number;

  @IsOptional() @IsInt() @Min(0)
  stock?: number;

  @IsOptional() @IsInt() @Min(0)
  initialStock?: number;

  @IsOptional() @IsString()
  unit?: string;
}

class MenuDishTaxDto {
  @IsOptional() @IsUUID()
  taxId?: string | null;

  @IsOptional() @IsBoolean()
  taxExempt?: boolean;
}

class MenuDishFieldsDto extends MenuDishTaxDto {
  @IsOptional() @IsInt() @Min(0) @Max(2147483647)
  cookingTime?: number | null;

  @IsOptional() @IsInt() @Min(0) @Max(59)
  cookingTimeSeconds?: number | null;

  // «Не участвует в скидках»: акции при оплате не действуют на это блюдо.
  @IsOptional() @IsBoolean()
  excludeFromDiscounts?: boolean;
}

// A minute-only write from an older client replaces the duration with whole minutes.
export function dishCookingTimeFields({ cookingTime, cookingTimeSeconds }: MenuDishFieldsDto) {
  if (cookingTime === undefined && cookingTimeSeconds === undefined) return {};
  return { cookingTime, cookingTimeSeconds: cookingTimeSeconds ?? 0 };
}

export class CreateDishDto extends MenuDishFieldsDto {
  @IsString() @IsNotEmpty() @MaxLength(120)
  name: string;

  @IsString() @IsNotEmpty()
  categoryId: string;

  @IsOptional() @IsNumber() @Min(0)
  price?: number;

  @IsOptional() @IsString() @MaxLength(300)
  description?: string;

  @IsOptional() @IsString()
  imageUrl?: string;

  @IsOptional() @IsEnum(DiscountType)
  discountType?: DiscountType;

  @IsOptional() @IsNumber() @Min(0)
  discountValue?: number;

  @IsOptional() @IsBoolean()
  isAvailable?: boolean;

  @IsOptional() @IsBoolean()
  isWeighted?: boolean;

  @IsOptional() @IsIn(['weight', 'volume'])
  weightedMeasure?: 'weight' | 'volume';

  @IsOptional() @IsInt() @IsIn([1, 100, 1000])
  weightedPriceBase?: number;

  @IsOptional() @IsBoolean()
  trackInventory?: boolean;

  @IsOptional() @IsInt() @Min(0)
  stock?: number;

  @IsOptional() @IsInt() @Min(0)
  initialStock?: number;

  @IsOptional() @IsString()
  unit?: string;

  // null = брать направление из категории; задано — приоритет блюда.
  @IsOptional() @IsString() @MaxLength(64)
  prepStation?: string | null;

  // Отдельное название для озвучки кухни (если задано — используется вместо name).
  @IsOptional() @IsString() @MaxLength(120)
  voiceName?: string | null;

  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => DishVariantDto)
  variants?: DishVariantDto[];
}
export class UpdateDishDto extends MenuDishFieldsDto {
  @IsOptional() @IsString() @MaxLength(120)
  name?: string;

  @IsOptional() @IsString()
  categoryId?: string;

  @IsOptional() @IsNumber() @Min(0)
  price?: number;

  @IsOptional() @IsString() @MaxLength(300)
  description?: string;

  @IsOptional() @IsString()
  imageUrl?: string;

  @IsOptional() @IsEnum(DiscountType)
  discountType?: DiscountType;

  @IsOptional() @IsNumber() @Min(0)
  discountValue?: number;

  @IsOptional() @IsBoolean()
  isAvailable?: boolean;

  @IsOptional() @IsBoolean()
  isWeighted?: boolean;

  @IsOptional() @IsIn(['weight', 'volume'])
  weightedMeasure?: 'weight' | 'volume';

  @IsOptional() @IsInt() @IsIn([1, 100, 1000])
  weightedPriceBase?: number;

  @IsOptional() @IsBoolean()
  isActive?: boolean;

  @IsOptional() @IsBoolean()
  trackInventory?: boolean;

  @IsOptional() @IsInt() @Min(0)
  stock?: number;

  @IsOptional() @IsInt() @Min(0)
  initialStock?: number;

  @IsOptional() @IsString()
  unit?: string;

  // null = брать направление из категории; задано — приоритет блюда.
  @IsOptional() @IsString() @MaxLength(64)
  prepStation?: string | null;

  // Отдельное название для озвучки кухни.
  @IsOptional() @IsString() @MaxLength(120)
  voiceName?: string | null;

  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => DishVariantDto)
  variants?: DishVariantDto[];
}

// ---------- Сеты ----------
export class SetComponentDto {
  @IsString() @IsNotEmpty()
  dishId: string;

  // Вариант блюда (например, «1 л»). Разные варианты одного блюда — разные строки сета.
  @IsOptional() @IsString()
  dishVariantId?: string;

  @IsOptional() @IsInt() @Min(1)
  quantity?: number;

  @IsOptional() @IsBoolean()
  removable?: boolean;

  @IsOptional() @IsBoolean()
  replaceable?: boolean;
}

export class CreateSetDto extends MenuDishTaxDto {
  @IsOptional() @IsString() @MaxLength(64)
  prepStation?: string | null;

  @IsString() @IsNotEmpty() @MaxLength(120)
  name: string;

  @IsNumber() @Min(0.01)
  price: number;

  @IsArray() @ArrayMinSize(1, { message: 'Добавьте хотя бы одно блюдо в состав' })
  @ValidateNested({ each: true }) @Type(() => SetComponentDto)
  components: SetComponentDto[];
}

export class UpdateSetDto extends MenuDishTaxDto {
  @IsOptional() @IsString() @MaxLength(64)
  prepStation?: string | null;

  @IsOptional() @IsString() @MaxLength(120)
  name?: string;

  @IsOptional() @IsNumber() @Min(0.01)
  price?: number;

  @IsOptional() @IsBoolean()
  isActive?: boolean;

  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => SetComponentDto)
  components?: SetComponentDto[];
}

export class SetPreviewDto extends MenuDishTaxDto {
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(160)
  dishId?: string;

  @IsOptional() @IsString() @MaxLength(64)
  prepStation?: string | null;

  @IsOptional() @IsNumber() @Min(0) @Max(99999999.99)
  price?: number | null;

  @IsArray() @ValidateNested({ each: true }) @Type(() => SetComponentDto)
  components: SetComponentDto[];
}

// ---------- Персонал ----------
export class CreateStaffDto {
  @IsOptional() @IsUUID()
  positionId?: string | null;

  @IsOptional() @IsString() @MaxLength(80)
  prepStation?: string | null;

  @IsString() @IsNotEmpty() @MaxLength(80)
  name: string;

  @IsString() @IsNotEmpty()
  phone: string;

  @IsOptional() @IsEnum(Role)
  role?: Role;

  @IsString() @IsNotEmpty()
  password: string;

  /** The PIN that opens a locked register. */
  @IsOptional() @Matches(/^(\d{4})?$/, { message: 'ПИН-код — 4 цифры' })
  pin?: string;
}
export class UpdateStaffDto {
  @IsOptional() @IsUUID()
  positionId?: string | null;

  @IsOptional() @IsString() @MaxLength(80)
  prepStation?: string | null;

  @IsOptional() @IsString() @MaxLength(80)
  name?: string;

  @IsOptional() @IsString()
  phone?: string;

  @IsOptional() @IsEnum(Role)
  role?: Role;

  @IsOptional() @IsBoolean()
  isActive?: boolean;

  @IsOptional() @IsString()
  password?: string;

  /** The PIN that opens a locked register; an empty string takes it away. */
  @IsOptional() @Matches(/^(\d{4})?$/, { message: 'ПИН-код — 4 цифры' })
  pin?: string;
}

// ---------- Отчёт по сменам: фиксация сдачи наличных ----------
export class SetCashHandedDto {
  @IsString() @IsNotEmpty()
  waiterId: string;

  // Дата смены (YYYY-MM-DD); по умолчанию — сегодня.
  @IsOptional() @IsString()
  date?: string;

  @IsNumber() @Min(0)
  cashHanded: number;
}

export class ShiftHistoryQueryDto {
  @IsOptional() @IsIn(['today', 'week', 'month', 'custom'])
  period?: 'today' | 'week' | 'month' | 'custom';

  @IsOptional() @IsString()
  from?: string;

  @IsOptional() @IsString()
  to?: string;

  @IsOptional() @IsString()
  employeeId?: string;

  @IsOptional() @IsEnum(Role)
  role?: Role;
}

export class WaiterOrdersReportQueryDto {
  @IsString() @IsNotEmpty()
  waiterId: string;

  @IsString() @IsNotEmpty()
  from: string;

  @IsString() @IsNotEmpty()
  to: string;
}

export class UpdateShiftHistoryDto {
  @IsOptional() @IsString()
  startedAt?: string;

  @IsOptional() @IsString()
  endedAt?: string | null;

  @IsOptional() @IsString() @MaxLength(40)
  expectedUpdatedAt?: string;

  @IsOptional() @IsString() @MaxLength(500)
  reason?: string;
}

// ---------- Заказы (фильтр/пагинация) ----------
export class OrderQueryDto {
  // all | active | paid | cancelled; several comma-separated ("active,cancelled").
  @IsOptional() @IsString() @MaxLength(60)
  tab?: string;

  // dine_in | delivery | pickup; several comma-separated.
  @IsOptional() @IsString() @MaxLength(60)
  orderType?: string;

  // Order source names; several comma-separated.
  @IsOptional() @IsString() @MaxLength(600)
  sourceName?: string;

  @IsOptional() @IsString()
  search?: string;

  @IsOptional() @IsIn(['default', 'date', 'amount', 'date_desc', 'date_asc', 'amount_desc', 'amount_asc'])
  sort?: 'default' | 'date' | 'amount' | 'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc';

  @IsOptional() @IsIn(['asc', 'desc'])
  sortDirection?: 'asc' | 'desc';

  @IsOptional() @IsString()
  dateFrom?: string;

  @IsOptional() @IsString()
  dateTo?: string;

  @IsOptional() @IsIn(['closed'])
  dateField?: 'closed';

  // Фильтр по способу оплаты (qr|cash|card|mixed), можно несколько через запятую.
  @IsOptional() @IsString() @MaxLength(60)
  paymentMethod?: string;

  @IsOptional() @IsIn(['with', 'without'])
  comments?: 'with' | 'without';

  // Фильтр по официанту, можно несколько id через запятую.
  @IsOptional() @IsString() @MaxLength(4000)
  waiterId?: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1)
  page?: number;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1)
  pageSize?: number;
}

export class OrderExportQueryDto extends OrderQueryDto {
  @IsOptional() @IsIn(['true', 'false'])
  includeDetails?: 'true' | 'false';
}

export class UpdateOrderStatusDto {
  @IsEnum(OrderStatus)
  status: OrderStatus;

  @IsOptional() @IsString() @MaxLength(240)
  reason?: string;
}

// ---------- Статистика ----------
export class StatsQueryDto {
  @IsOptional() @IsString()
  period?: 'today' | 'yesterday' | 'week' | 'month' | 'all' | 'custom';

  @IsOptional() @IsString()
  from?: string;

  @IsOptional() @IsString()
  to?: string;
}

export class AbcQueryDto {
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(10)
  from?: string;

  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(10)
  to?: string;

  @IsOptional() @IsString() @MaxLength(100)
  waiterId?: string;

  @IsOptional() @IsString() @MaxLength(100)
  categoryId?: string;
}
