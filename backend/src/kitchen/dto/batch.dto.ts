import { IsArray, IsBoolean, IsInt, IsOptional, IsString, MaxLength, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

/** Частичное действие по количеству над позицией заказа. */
export class ItemQuantityDto {
  @IsString()
  itemId!: string;

  @IsInt()
  @Min(1)
  quantity!: number;
}

/** «Начать» по отдельным блюдам; без списка станция принимает весь заказ. */
export class AcceptItemsDto {
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  itemIds?: string[];

  /** «Принять»: блюда приняты, но готовку каждого повар начинает сам. Без флага заказ сразу уходит в готовку. */
  @IsOptional()
  @IsBoolean()
  acceptOnly?: boolean;
}

export class ReadyItemsDto {
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  itemIds?: string[];

  /** id блюд внутри сетов — кухня отмечает их по отдельности. */
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  setComponentIds?: string[];

  /** Частичная готовность обычной позиции: отметить готовыми `quantity` штук. */
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ItemQuantityDto)
  partial?: ItemQuantityDto[];
}

export class RejectItemsDto {
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  itemIds?: string[];

  /** id блюд внутри сетов — кухня отказывает их по отдельности. */
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  setComponentIds?: string[];

  /** Частичный отказ по количеству для обычных позиций (остаток остаётся активным). */
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ItemQuantityDto)
  partial?: ItemQuantityDto[];

  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  comment?: string;
}
