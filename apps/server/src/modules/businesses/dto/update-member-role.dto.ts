import { IsIn } from "class-validator";
import { OrganizationRole } from "../organization.types";

export class UpdateMemberRoleDto {
  @IsIn(["admin", "member", "viewer"])
  role!: Exclude<OrganizationRole, "owner">;
}
