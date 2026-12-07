import { IsString, MaxLength, MinLength } from "class-validator";

export class PasswordResetCompleteDto {
  @IsString()
  @MinLength(32)
  @MaxLength(128)
  token!: string;

  @IsString()
  @MinLength(12)
  @MaxLength(128)
  newPassword!: string;
}
