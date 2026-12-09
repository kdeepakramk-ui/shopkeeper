import { IsIn, IsOptional } from "class-validator";
import type { DocumentStatus, DocumentType } from "@shop-keeper/shared-types";
import { DOCUMENT_TYPES } from "./create-document.dto";

const DOCUMENT_STATUSES: DocumentStatus[] = [
  "draft",
  "sent",
  "delivered",
  "acknowledged",
  "rejected",
  "cancelled",
];

export class ListDocumentsDto {
  @IsOptional()
  @IsIn(["all", "sent", "received"])
  direction?: "all" | "sent" | "received";

  @IsOptional()
  @IsIn(DOCUMENT_STATUSES)
  status?: DocumentStatus;

  @IsOptional()
  @IsIn(DOCUMENT_TYPES)
  documentType?: DocumentType;
}
