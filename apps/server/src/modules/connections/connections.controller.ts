import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { AuthGuard } from "../identity/auth.guard";
import { CurrentUser } from "../identity/current-user.decorator";
import { AuthUser } from "../identity/auth.types";
import { CreateAnnouncementDto } from "./dto/create-announcement.dto";
import { CreateConnectionDto } from "./dto/create-connection.dto";
import { DiscoverOrganizationsDto } from "./dto/discover-organizations.dto";
import { RespondConnectionDto } from "./dto/respond-connection.dto";
import { ConnectionsService } from "./connections.service";

@ApiTags("network")
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller("network")
export class ConnectionsController {
  constructor(private readonly connections: ConnectionsService) {}

  @Get("discover")
  @ApiOperation({ summary: "Search opt-in business directory listings" })
  discover(
    @CurrentUser() user: AuthUser,
    @Query() input: DiscoverOrganizationsDto,
  ) {
    return this.connections.discover(user.id, input);
  }

  @Get("organizations/:organizationId/connections")
  @ApiOperation({ summary: "List connection requests and partners" })
  listConnections(
    @CurrentUser() user: AuthUser,
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
  ) {
    return this.connections.listConnections(user.id, organizationId);
  }

  @Post("organizations/:organizationId/connections")
  @ApiOperation({
    summary: "Request a connection with a discoverable business",
  })
  createConnection(
    @CurrentUser() user: AuthUser,
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Body() input: CreateConnectionDto,
  ) {
    return this.connections.createConnection(user.id, organizationId, input);
  }

  @Patch("connections/:connectionId/respond")
  @ApiOperation({ summary: "Accept or decline an incoming connection request" })
  respond(
    @CurrentUser() user: AuthUser,
    @Param("connectionId", ParseUUIDPipe) connectionId: string,
    @Body() input: RespondConnectionDto,
  ) {
    return this.connections.respondToConnection(user.id, connectionId, input);
  }

  @Post("connections/:connectionId/cancel")
  @ApiOperation({ summary: "Cancel an outgoing pending request" })
  cancel(
    @CurrentUser() user: AuthUser,
    @Param("connectionId", ParseUUIDPipe) connectionId: string,
  ) {
    return this.connections.cancelConnection(user.id, connectionId);
  }

  @Post("connections/:connectionId/disconnect")
  @ApiOperation({ summary: "Disconnect from an accepted business" })
  disconnect(
    @CurrentUser() user: AuthUser,
    @Param("connectionId", ParseUUIDPipe) connectionId: string,
  ) {
    return this.connections.disconnect(user.id, connectionId);
  }

  @Get("organizations/:organizationId/activity")
  @ApiOperation({ summary: "List activity for the organization's network" })
  listActivity(
    @CurrentUser() user: AuthUser,
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
  ) {
    return this.connections.listActivity(user.id, organizationId);
  }

  @Post("connections/:connectionId/announcements")
  @ApiOperation({ summary: "Post an announcement to one connected business" })
  createAnnouncement(
    @CurrentUser() user: AuthUser,
    @Param("connectionId", ParseUUIDPipe) connectionId: string,
    @Body() input: CreateAnnouncementDto,
  ) {
    return this.connections.createAnnouncement(user.id, connectionId, input);
  }
}
