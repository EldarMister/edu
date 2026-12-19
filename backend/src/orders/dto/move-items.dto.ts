import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsInt, IsNotEmpty, IsString, MaxLength, Min, ValidateNested } from 'class-validator';

class MoveOrderItemDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  itemId: string;

  @IsInt()
  @Min(1)
  quantity: number;
}

/** Перенос выбранных блюд заказа на другой стол. */
export class MoveOrderItemsDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  idempotencyKey: string;

  @IsString()
  @IsNotEmpty({ message: 'Укажите стол' })
  @MaxLength(100)
  targetTableId: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(150)
  @ValidateNested({ each: true })
  @Type(() => MoveOrderItemDto)
  items: MoveOrderItemDto[];
}
