import { IsOptional, IsString, MaxLength } from "class-validator";

export class RefreshDto {
  @IsOptional()
  @IsString()
  @MaxLength(128)
  refreshToken?: string;
}
