import { IsInt, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';

export class CancelOrderItemDto {
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  reason: string;

  /** How many portions of the dish; without it the whole line is cancelled. */
  @IsOptional()
  @IsInt()
  @Min(1)
  quantity?: number;

  /** How many portions the employee saw in the order: the same request sent again does not cancel one more. */
  @IsOptional()
  @IsInt()
  @Min(1)
  expectedQuantity?: number;
}
