import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsNumber, IsOptional, IsString, IsNotEmpty, Max, Min, ValidateNested } from 'class-validator';

export class PackagingChoiceDto {
  @IsString() @IsNotEmpty()
  ingredientId: string;

  /** Количество в единице упаковки (обычно штуки). */
  @IsNumber({ maxDecimalPlaces: 3 }) @Min(0.001) @Max(10000)
  quantity: number;
}

/** Упаковка заказа целиком (пакет на доставку). null — по умолчанию из карточек упаковок, [] — без упаковки. */
export class UpdateOrderPackagingDto {
  @IsOptional() @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => PackagingChoiceDto)
  packaging?: PackagingChoiceDto[] | null;
}

/** Обслуживание позиции из радиального меню: «С собой / В заведении» и «Упаковать». */
export class UpdateOrderItemServiceDto {
  @IsOptional() @IsBoolean()
  takeaway?: boolean;

  @IsOptional() @IsBoolean()
  packed?: boolean;

  /** Упаковки, выбранные официантом (вместе с packed: true). Списываются со склада. */
  @IsOptional() @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => PackagingChoiceDto)
  packaging?: PackagingChoiceDto[];
}

/** Те же действия для нескольких блюд сразу (панель «Изменить»). */
export class UpdateOrderItemsServiceDto extends UpdateOrderItemServiceDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @IsString({ each: true })
  itemIds: string[];
}

/** После оплаты: заявка администратору на «с собой / в заведении». */
export class RequestItemStatusDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @IsString({ each: true })
  itemIds: string[];

  @IsBoolean()
  takeaway: boolean;
}
