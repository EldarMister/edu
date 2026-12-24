import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';

/** One line, without the characters that could turn a name in the till's list or on a receipt inside out. */
const name = Transform(({ value }) => (typeof value === 'string' ? value.replace(/[\p{C}\s]+/gu, ' ').trim() : value));

export class GoogleSignInDto {
  @IsString() @Length(20, 8000) idToken: string;
}

export class AppleSignInDto {
  @IsString() @Length(20, 8000) identityToken: string;
  /** Lets the server revoke the sign-in when the guest deletes the account. */
  @IsOptional() @IsString() @MaxLength(2000) authorizationCode?: string;
  /** Apple says the name only at the very first sign-in, and only to the phone. */
  @IsOptional() @name @IsString() @MaxLength(40) firstName?: string;
  @IsOptional() @name @IsString() @MaxLength(40) lastName?: string;
}

/** The way in for those who check the app in the stores. */
export class ReviewSignInDto {
  @IsString() @Length(1, 100) login: string;
  @IsString() @Length(1, 200) password: string;
}

export class GuestNameDto {
  @name @IsString() @Length(1, 40) firstName: string;
  @name @IsString() @MaxLength(40) lastName: string;
  /** Once: after that the date stays as it is. */
  @IsOptional() @Matches(/^(19|20)\d\d-\d\d-\d\d$/) @IsDateString({ strict: true }) birthday?: string;
}

export class GuestDeviceDto {
  /** Firebase on Android, Apple on iPhone. */
  @Matches(/^[\w:%.-]{20,4096}$/) token: string;
  @IsIn(['android', 'ios']) platform: 'android' | 'ios';
  @IsIn(['ru', 'ky']) language: 'ru' | 'ky';
}

export class ForgetDeviceDto {
  @IsString() @Length(20, 4096) token: string;
}

export class MembershipDto {
  @Type(() => Object) @IsBoolean() joined: boolean;
}

export class GuestHistoryDto {
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) from?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) to?: string;
}
