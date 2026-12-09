import { IsOptional, IsString, Matches, MaxLength, MinLength } from "class-validator";

export class DocumentActionNoteDto {
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}

export class RejectDocumentDto {
  @IsString()
  @MinLength(2)
  @MaxLength(1000)
  @Matches(/\S/)
  reason!: string;
}
