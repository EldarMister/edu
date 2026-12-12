import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { IngredientKind, PurchaseStatus } from '@prisma/client';
import { PurchasePaymentLineDto } from './purchase-settlement.dto';

// ---------- Сырьё (ингредиенты) ----------

export class PurchaseUnitDto {
  @IsString() @IsNotEmpty() @MaxLength(40)
  name: string;
  @IsNumber() @Min(0.000001)
  factor: number;
}

export class IngredientMetadataDto {
  @IsOptional() @IsObject()
  processingLosses?: Record<string, number>;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 3 }) @Min(0.001) @Max(99999999999.999)
  pieceWeightGrams?: number | null;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 3 }) @Min(0.001) @Max(99999999999.999)
  pieceVolumeMl?: number | null;
  @IsOptional() @IsBoolean()
  roundPieceWriteoff?: boolean;
  @IsOptional() @IsBoolean()
  leftoverPacking?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(100)
  orderPacking?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(99999999.99)
  chargePrice?: number | null;
  @IsOptional() @IsString() @MaxLength(160)
  supplierId?: string | null;
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => PurchaseUnitDto)
  purchaseUnits?: PurchaseUnitDto[];
  @IsOptional() @IsEnum(IngredientKind)
  kind?: IngredientKind;
  @IsOptional() @IsString() @MaxLength(120)
  category?: string | null;
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(160)
  categoryId?: string | null;
  /** Ignored for cached warehouse forms sent by older clients. */
  @IsOptional() @IsString() @MaxLength(80)
  barcode?: string | null;
  @IsOptional() @IsString() @MaxLength(160)
  supplier?: string | null;
  @IsOptional() @IsString() @MaxLength(40)
  purchaseUnit?: string | null;
  @IsOptional() @IsNumber() @Min(0.000001)
  purchaseFactor?: number | null;
  @IsOptional() @IsIn(['stocked', 'virtual'])
  preparationMode?: 'stocked' | 'virtual';
}

class IngredientOpeningSupplyDto {
  @IsString() @IsNotEmpty() @MaxLength(160)
  warehouseId: string;

  @IsNumber({ maxDecimalPlaces: 3 }) @Min(0.001)
  quantity: number;

  @IsNumber() @Min(0)
  unitPrice: number;

  @IsString() @IsNotEmpty() @MaxLength(80)
  requestKey: string;
}

export class CreateIngredientDto extends IngredientMetadataDto {
  @IsOptional() @IsObject() @ValidateNested() @Type(() => IngredientOpeningSupplyDto)
  initialSupply?: IngredientOpeningSupplyDto;

  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(160)
  warehouseId?: string;

  @IsString() @IsNotEmpty() @MaxLength(120)
  name: string;

  // display-единица: g | kg | ml | l | pcs (или кириллица). Тип выводится из неё.
  @IsString() @IsNotEmpty() @MaxLength(16)
  unit: string;

  // Все значения — в выбранной display-единице; backend конвертирует в базу.
  @IsOptional() @IsNumber() @Min(0)
  stock?: number;

  @IsOptional() @IsNumber() @Min(0)
  avgCost?: number; // себестоимость за display-единицу

  @IsOptional() @IsNumber() @Min(0)
  lowStockThreshold?: number;
}

export class UpdateIngredientDto extends IngredientMetadataDto {
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(160)
  warehouseId?: string;

  @IsOptional() @IsString() @MaxLength(120)
  name?: string;

  @IsOptional() @IsString() @MaxLength(16)
  unit?: string;

  @IsOptional() @IsNumber() @Min(0)
  stock?: number;

  @IsOptional() @IsNumber() @Min(0)
  avgCost?: number;

  @IsOptional() @IsNumber() @Min(0)
  lowStockThreshold?: number;

  @IsOptional() @IsBoolean()
  isActive?: boolean;
}

// ---------- Техкарта ----------

export class CreateRecipeItemDto {
  @IsOptional() @IsBoolean()
  fromCommonWarehouse?: boolean;

  @IsString() @IsNotEmpty()
  ingredientId: string;

  @IsNumber() @Min(0)
  amount: number;

  // Единица количества на порцию (g/kg/ml/l/pcs). Если не задана — берётся
  // display-единица ингредиента.
  @IsOptional() @IsString() @MaxLength(16)
  unit?: string;
}

export class UpdateRecipeItemDto {
  @IsOptional() @IsBoolean()
  fromCommonWarehouse?: boolean;

  @IsNumber() @Min(0)
  amount: number;

  @IsOptional() @IsString() @MaxLength(16)
  unit?: string;
}

// ---------- Закупки ----------

export class PurchaseItemInputDto {
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(160)
  taxId?: string | null;

  // PATCH can preserve the package and tax snapshots of this saved line.
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(160)
  purchaseItemId?: string;

  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(160)
  packageId?: string;
  @IsString() @IsNotEmpty()
  ingredientId: string;

  @IsNumber() @Min(0)
  quantity: number;

  // Единица закупки (g/kg/ml/l/pcs). Если не задана — display-единица ингредиента.
  @IsOptional() @IsString() @MaxLength(40)
  unit?: string;

  @IsOptional() @IsNumber() @Min(0)
  purchasePrice?: number; // цена за выбранную единицу

  // Фактическая сумма позиции. Если задана — авторитетна: цена за единицу
  // выводится из неё (total / quantity), и она идёт в расчёт себестоимости.
  @IsOptional() @IsNumber() @Min(0)
  total?: number;

  // Название строки в накладной, из которой заполнена позиция. При проведении
  // запоминается как подтверждённое соответствие этому товару.
  @IsOptional() @IsString() @MaxLength(240)
  sourceName?: string;
}

export class PurchaseMetadataDto {
  // Состояние редактора черновика: строки формы (в том числе несопоставленные и неполные)
  // и данные распознанной накладной. Сохраняется только у черновика.
  @IsOptional() @IsObject()
  draft?: Record<string, unknown> | null;

  @IsOptional() @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true })
  @Type(() => PurchasePaymentLineDto)
  payments?: PurchasePaymentLineDto[];

  @IsOptional() @IsString() @MaxLength(35)
  effectiveAt?: string | null;

  @IsOptional() @IsString() @MaxLength(160)
  supplierId?: string | null;
  @IsOptional() @IsString() @MaxLength(2000)
  note?: string | null;
  @IsOptional() @IsArray() @IsString({ each: true }) @MaxLength(2000, { each: true })
  attachments?: string[];
  @IsOptional() @IsNumber() @Min(0)
  discount?: number;
}

export class CreatePurchaseDto extends PurchaseMetadataDto {
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(160)
  requestKey?: string;
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(160)
  warehouseId?: string;

  @IsOptional() @IsString()
  date?: string;

  @IsOptional() @IsString() @MaxLength(160)
  supplier?: string;

  // Черновик с данными редактора может не содержать ни одной готовой позиции.
  @IsArray() @ValidateNested({ each: true })
  @Type(() => PurchaseItemInputDto)
  items: PurchaseItemInputDto[];

  // true — сразу провести закупку (обновить остатки и себестоимость).
  @IsOptional() @IsBoolean()
  complete?: boolean;
}

export class UpdatePurchaseDto extends PurchaseMetadataDto {
  @IsOptional() @IsString() @Matches(/^[a-zA-Z0-9_-]{1,65}$/)
  paymentRequestKey?: string;

  @IsOptional() @IsArray() @ArrayMaxSize(20) @ArrayUnique() @IsUUID(undefined, { each: true })
  reversePayments?: string[];

  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(40)
  expectedUpdatedAt?: string;

  @IsOptional() @IsString() @MaxLength(500)
  correctionReason?: string;

  @IsOptional() @IsBoolean()
  complete?: boolean;

  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(160)
  warehouseId?: string;

  @IsOptional() @IsString()
  date?: string;

  @IsOptional() @IsString() @MaxLength(160)
  supplier?: string;

  @IsOptional() @IsArray() @ValidateNested({ each: true })
  @Type(() => PurchaseItemInputDto)
  items?: PurchaseItemInputDto[];
}

// ---------- Фильтры движений ----------

export class ReturnSaleMovementDto {
  @Type(() => Number) @IsNumber() @Min(0.001) @Max(1000000)
  quantity: number;

  @IsString() @IsNotEmpty() @MaxLength(500)
  reason: string;
}

export class MovementsQueryDto {
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(160)
  warehouseId?: string;

  @IsOptional() @IsString()
  from?: string;

  @IsOptional() @IsString()
  to?: string;

  @IsOptional() @IsString()
  ingredientId?: string;

  @IsOptional() @IsString()
  type?: string;

  @IsOptional() @IsString()
  sourceType?: string;

  @IsOptional() @IsString()
  search?: string;
}

export class PurchaseStatusFilterDto {
  @IsOptional() @IsEnum(PurchaseStatus)
  status?: PurchaseStatus;
}
