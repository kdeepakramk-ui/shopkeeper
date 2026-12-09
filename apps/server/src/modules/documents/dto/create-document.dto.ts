import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from "class-validator";
import type { DocumentType } from "@shop-keeper/shared-types";

export const DOCUMENT_TYPES: DocumentType[] = [
  "invoice",
  "purchase_order",
  "quotation",
  "receipt",
  "credit_note",
];

const DECIMAL_REGEX = /^\d+(?:\.\d{1,4})?$/;

export class DocumentLineItemDto {
  @IsString()
  @MinLength(1)
  @MaxLength(300)
  @Matches(/\S/)
  description!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  sku?: string;

  @IsString()
  @Matches(DECIMAL_REGEX, {
    message: "quantity must be a non-negative decimal with up to 4 decimals.",
  })
  quantity!: string;

  @IsString()
  @Matches(DECIMAL_REGEX, {
    message: "unitPrice must be a non-negative decimal with up to 4 decimals.",
  })
  unitPrice!: string;

  @IsOptional()
  @IsString()
  @Matches(DECIMAL_REGEX, {
    message: "taxAmount must be a non-negative decimal with up to 4 decimals.",
  })
  taxAmount?: string;

  @IsOptional()
  @IsString()
  @Matches(DECIMAL_REGEX, {
    message:
      "discountAmount must be a non-negative decimal with up to 4 decimals.",
  })
  discountAmount?: string;
}

export class CreateDocumentDto {
  @IsIn(DOCUMENT_TYPES)
  documentType!: DocumentType;

  @IsString()
  @MinLength(1)
  @MaxLength(80)
  @Matches(/\S/)
  documentNumber!: string;

  @IsUUID()
  recipientOrganizationId!: string;

  @IsDateString()
  issueDate!: string;

  @IsOptional()
  @IsDateString()
  dueDate?: string;

  @IsString()
  @Matches(/^[A-Z]{3}$/, {
    message: "currency must be a 3-letter uppercase ISO 4217 code.",
  })
  currency!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => DocumentLineItemDto)
  items!: DocumentLineItemDto[];
}
