import { IsBoolean, IsNumber, IsUUID, Max, Min, ValidateIf } from 'class-validator';

export class CategorySourceRuleDto {
  @IsUUID() sourceId: string;
  @IsBoolean() visible: boolean;
}

export class SourcePriceDto {
  @IsUUID() sourceId: string;
  @ValidateIf((_object, value) => value !== null)
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(99999999.99)
  price: number | null;
}

export class DishSourceRuleDto extends SourcePriceDto {
  @IsBoolean() visible: boolean;
}
