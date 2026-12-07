import { IsOptional, IsString, Matches, MaxLength } from "class-validator";

export class DiscoverOrganizationsDto {
  @IsOptional()
  @IsString()
  @Matches(/\S/)
  @MaxLength(100)
  q?: string;
}
