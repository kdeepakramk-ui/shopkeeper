import { IsString, Matches, MaxLength, MinLength } from "class-validator";

export class CreateAnnouncementDto {
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  @Matches(/\S/)
  content!: string;
}
