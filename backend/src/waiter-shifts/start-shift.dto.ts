import { IsNumber, Max, Min, ValidateIf } from 'class-validator';

/** The device's location at «Начать смену»: sent only when the cafe checks where shifts start. */
export class StartWorkShiftDto {
  @ValidateIf((_object, value) => value !== undefined) @IsNumber() @Min(-90) @Max(90)
  latitude?: number;

  @ValidateIf((_object, value) => value !== undefined) @IsNumber() @Min(-180) @Max(180)
  longitude?: number;
}
