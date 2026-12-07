import { IsIn, IsUUID } from "class-validator";
import type { RelationshipType } from "@shop-keeper/shared-types";

const relationshipTypes: RelationshipType[] = [
  "supplier",
  "customer",
  "partner",
  "other",
];

export class CreateConnectionDto {
  @IsUUID()
  recipientOrganizationId!: string;

  @IsIn(relationshipTypes)
  relationshipType!: RelationshipType;
}
