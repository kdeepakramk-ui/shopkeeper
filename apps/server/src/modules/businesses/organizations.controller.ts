import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiOperation,
  ApiTags,
} from "@nestjs/swagger";
import { CurrentUser } from "../identity/current-user.decorator";
import { AuthGuard } from "../identity/auth.guard";
import { AuthUser } from "../identity/auth.types";
import { AddMemberDto } from "./dto/add-member.dto";
import { CreateOrganizationDto } from "./dto/create-organization.dto";
import { UpdateMemberRoleDto } from "./dto/update-member-role.dto";
import { UpdateOrganizationDto } from "./dto/update-organization.dto";
import { OrganizationsService } from "./organizations.service";

@ApiTags("organizations")
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller("organizations")
export class OrganizationsController {
  constructor(private readonly organizations: OrganizationsService) {}

  @Get()
  @ApiOperation({ summary: "List organizations for the current account" })
  list(@CurrentUser() user: AuthUser) {
    return this.organizations.listForUser(user.id);
  }

  @Post()
  @ApiOperation({ summary: "Create an organization as its owner" })
  create(
    @CurrentUser() user: AuthUser,
    @Body() input: CreateOrganizationDto,
  ) {
    return this.organizations.create(user.id, input);
  }

  @Get(":organizationId")
  @ApiOperation({ summary: "Get an organization profile" })
  get(
    @CurrentUser() user: AuthUser,
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
  ) {
    return this.organizations.get(user.id, organizationId);
  }

  @Patch(":organizationId")
  @ApiOperation({ summary: "Update an organization profile" })
  update(
    @CurrentUser() user: AuthUser,
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Body() input: UpdateOrganizationDto,
  ) {
    return this.organizations.update(user.id, organizationId, input);
  }

  @Get(":organizationId/members")
  @ApiOperation({ summary: "List organization members" })
  listMembers(
    @CurrentUser() user: AuthUser,
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
  ) {
    return this.organizations.listMembers(user.id, organizationId);
  }

  @Post(":organizationId/members")
  @ApiOperation({ summary: "Add an existing account to an organization" })
  addMember(
    @CurrentUser() user: AuthUser,
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Body() input: AddMemberDto,
  ) {
    return this.organizations.addMember(user.id, organizationId, input);
  }

  @Patch(":organizationId/members/:userId")
  @ApiOperation({ summary: "Change a non-owner member role" })
  updateMemberRole(
    @CurrentUser() user: AuthUser,
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("userId", ParseUUIDPipe) targetUserId: string,
    @Body() input: UpdateMemberRoleDto,
  ) {
    return this.organizations.updateMemberRole(
      user.id,
      organizationId,
      targetUserId,
      input,
    );
  }

  @Delete(":organizationId/members/:userId")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Remove a non-owner member" })
  removeMember(
    @CurrentUser() user: AuthUser,
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("userId", ParseUUIDPipe) targetUserId: string,
  ): Promise<void> {
    return this.organizations.removeMember(
      user.id,
      organizationId,
      targetUserId,
    );
  }
}
