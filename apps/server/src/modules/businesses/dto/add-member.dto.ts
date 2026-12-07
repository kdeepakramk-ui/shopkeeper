import { IsEmail, IsIn, MaxLength } from "class-validator";
import { OrganizationRole } from "../organization.types";

export class AddMemberDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsIn(["admin", "member", "viewer"])
  role!: Exclude<OrganizationRole, "owner">;
}
