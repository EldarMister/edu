import { IsNotEmpty, IsString, IsUUID, Matches } from 'class-validator';

/** A locked register proves it belongs to a cafe with the token it got when it was locked. */
export class TerminalDeviceDto {
  @IsString()
  @IsNotEmpty()
  deviceToken: string;
}

export class TerminalPinDto extends TerminalDeviceDto {
  @IsUUID()
  userId: string;

  @Matches(/^\d{4}$/, { message: 'ПИН-код — 4 цифры' })
  pin: string;
}
