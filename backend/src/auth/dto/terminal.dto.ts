import { IsNotEmpty, IsString, IsUUID, Matches, MaxLength } from 'class-validator';

/** A locked register proves it belongs to a cafe with the token it got when it was locked. */
export class TerminalDeviceDto {
  @IsString()
  @IsNotEmpty()
  deviceToken: string;
}

/** A device signs in as a till with the till's own login and password, like a Poster register. */
export class TerminalRegisterLoginDto {
  @IsString()
  @IsNotEmpty({ message: 'Укажите логин кассы' })
  @MaxLength(64)
  login: string;

  @IsString()
  @IsNotEmpty({ message: 'Укажите пароль кассы' })
  @MaxLength(64)
  password: string;
}

export class TerminalPinDto extends TerminalDeviceDto {
  @IsUUID()
  userId: string;

  @Matches(/^\d{4}$/, { message: 'ПИН-код — 4 цифры' })
  pin: string;
}
