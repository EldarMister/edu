import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayUnique, IsArray, IsBoolean, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';

const PLAN_COLUMNS = 24;
const PLAN_MAX_ROWS = 600;
// The register's own plan: a landscape frame of fixed size.
const WIDE_COLUMNS = 48;
const WIDE_ROWS = 27;
const WIDE_MIN = 3;

export class FloorPlanWideDto {
  @IsInt() @Min(0) @Max(WIDE_COLUMNS - WIDE_MIN) x!: number;
  @IsInt() @Min(0) @Max(WIDE_ROWS - WIDE_MIN) y!: number;
  @IsInt() @Min(WIDE_MIN) @Max(WIDE_COLUMNS) width!: number;
  @IsInt() @Min(WIDE_MIN) @Max(WIDE_ROWS) height!: number;
}

export class FloorPlanPlacementDto {
  @IsInt() @Min(0) @Max(PLAN_COLUMNS - 4) x!: number;
  @IsInt() @Min(0) @Max(PLAN_MAX_ROWS - 4) y!: number;
  @IsInt() @Min(4) @Max(PLAN_COLUMNS) width!: number;
  @IsInt() @Min(4) @Max(PLAN_MAX_ROWS) height!: number;
  @IsIn(['rectangle', 'round']) shape!: 'rectangle' | 'round';
  @IsOptional() @IsString() @MaxLength(30) label?: string;
}

class FloorPlanTableDto extends FloorPlanPlacementDto {
  @IsString() @IsNotEmpty() @MaxLength(64) tableId!: string;
  @IsOptional() @ValidateNested() @Type(() => FloorPlanWideDto) wide?: FloorPlanWideDto;
}

export class TablePlanEditDto extends FloorPlanPlacementDto {
  @IsInt() @Min(0) @Max(2147483646) version!: number;
}

export class SaveFloorPlanDto {
  @IsInt() @Min(0) @Max(2147483646) version!: number;

  @IsArray() @ArrayMaxSize(300) @ArrayUnique((item: FloorPlanTableDto) => item?.tableId)
  @ValidateNested({ each: true }) @Type(() => FloorPlanTableDto)
  tables!: FloorPlanTableDto[];
}

export class SetFloorPlanModeDto {
  @IsBoolean() useFloorPlan!: boolean;
}

export function withinFloorPlan(table: FloorPlanPlacementDto & { wide?: FloorPlanWideDto }) {
  return table.x + table.width <= PLAN_COLUMNS && table.y + table.height <= PLAN_MAX_ROWS
    && (!table.wide || (table.wide.x + table.wide.width <= WIDE_COLUMNS && table.wide.y + table.wide.height <= WIDE_ROWS));
}
