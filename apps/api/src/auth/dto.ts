import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

export class LoginDto {
  @IsEmail() email!: string;
  @IsString() @MinLength(12) @MaxLength(200) password!: string;
}

export class AcceptInvitationDto {
  @IsString() @MinLength(32) token!: string;
  @IsString() @MinLength(1) @MaxLength(120) name!: string;
  @IsString() @MinLength(12) @MaxLength(200) password!: string;
}

export class RefreshDto {
  @IsString() @MinLength(32) refreshToken!: string;
}

export class GoogleLoginDto {
  @IsString() @MinLength(20) idToken!: string;
}

export class ForgotPasswordDto {
  @IsEmail() email!: string;
}

export class ResetPasswordDto {
  @IsString() @MinLength(32) token!: string;
  @IsString() @MinLength(12) @MaxLength(200) password!: string;
}
