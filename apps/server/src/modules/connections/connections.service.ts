import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type {
  BusinessConnection,
  BusinessDirectoryEntry,
  ConnectionStatus,
  NetworkActivity,
  OrganizationRole,
  RelationshipType,
} from "@shop-keeper/shared-types";
import { Pool, PoolClient, QueryResultRow } from "pg";
import { DATABASE_POOL } from "../../database/database.constants";
import { CreateAnnouncementDto } from "./dto/create-announcement.dto";
import { CreateConnectionDto } from "./dto/create-connection.dto";
import { DiscoverOrganizationsDto } from "./dto/discover-organizations.dto";
import { RespondConnectionDto } from "./dto/respond-connection.dto";

interface MembershipRow extends QueryResultRow {
  role: OrganizationRole;
}

interface ConnectionStateRow extends QueryResultRow {
  id: string;
  requester_organization_id: string;
  recipient_organization_id: string;
  status: ConnectionStatus;
}

interface ConnectionRow extends ConnectionStateRow {
  requester_organization_name: string;
  recipient_organization_name: string;
  requested_by_user_id: string;
  responded_by_user_id: string | null;
  relationship_type: RelationshipType;
  created_at: Date;
  updated_at: Date;
  responded_at: Date | null;
}

interface DirectoryRow extends QueryResultRow {
  id: string;
  name: string;
  industry: string | null;
  website: string | null;
}

interface ActivityRow extends QueryResultRow {
  id: string;
  connection_id: string;
  actor_organization_id: string;
  actor_organization_name: string;
  actor_display_name: string;
  event_type: NetworkActivity["type"];
  content: string | null;
  created_at: Date;
}

@Injectable()
export class ConnectionsService {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  async discover(
    userId: string,
    input: DiscoverOrganizationsDto,
  ): Promise<BusinessDirectoryEntry[]> {
    const search = input.q?.trim();
    const pattern = search ? `%${search}%` : null;
    const result = await this.pool.query<DirectoryRow>(
      `SELECT o.id, o.name, o.industry, o.website
       FROM organizations o
       WHERE o.is_discoverable = true
         AND ($1::text IS NULL OR o.name ILIKE $1 OR o.industry ILIKE $1)
         AND NOT EXISTS (
           SELECT 1 FROM organization_members m
           WHERE m.organization_id = o.id AND m.user_id = $2
         )
         AND EXISTS (
           SELECT 1
           FROM organization_members m
           JOIN users u ON u.id = m.user_id
           WHERE m.organization_id = o.id
             AND m.role IN ('owner', 'admin')
             AND u.disabled_at IS NULL
             AND u.email_verified_at IS NOT NULL
         )
       ORDER BY lower(o.name), o.id
       LIMIT 25`,
      [pattern, userId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      name: row.name,
      industry: row.industry,
      website: row.website,
    }));
  }

  async listConnections(
    userId: string,
    organizationId: string,
  ): Promise<BusinessConnection[]> {
    return this.withTransaction(async (client) => {
      await this.requireMembershipInTransaction(client, userId, organizationId);
      const result = await client.query<ConnectionRow>(
        `SELECT c.id, c.requester_organization_id,
                requester.name AS requester_organization_name,
                c.recipient_organization_id,
                recipient.name AS recipient_organization_name,
                c.requested_by_user_id, c.responded_by_user_id,
                c.relationship_type, c.status, c.created_at, c.updated_at,
                c.responded_at
         FROM organization_connections c
         JOIN organizations requester ON requester.id = c.requester_organization_id
         JOIN organizations recipient ON recipient.id = c.recipient_organization_id
         WHERE c.requester_organization_id = $1
            OR c.recipient_organization_id = $1
         ORDER BY c.updated_at DESC, c.id DESC`,
        [organizationId],
      );
      return result.rows.map(toBusinessConnection);
    });
  }

  async createConnection(
    userId: string,
    organizationId: string,
    input: CreateConnectionDto,
  ): Promise<BusinessConnection> {
    if (organizationId === input.recipientOrganizationId) {
      throw new BadRequestException(
        "An organization cannot connect to itself.",
      );
    }

    return this.withTransaction(async (client) => {
      const requesterRole = await this.requireMembershipInTransaction(
        client,
        userId,
        organizationId,
      );
      requireManagerRole(
        requesterRole,
        "Only organization owners and admins can send connection requests.",
      );

      const recipient = await client.query<{ id: string }>(
        `SELECT o.id FROM organizations o
         WHERE o.id = $1 AND o.is_discoverable = true
           AND EXISTS (
             SELECT 1
             FROM organization_members m
             JOIN users u ON u.id = m.user_id
             WHERE m.organization_id = o.id
               AND m.role IN ('owner', 'admin')
               AND u.disabled_at IS NULL
               AND u.email_verified_at IS NOT NULL
           )
         FOR SHARE`,
        [input.recipientOrganizationId],
      );
      if (!recipient.rows[0]) {
        throw new NotFoundException("Discoverable organization not found.");
      }

      let inserted: { rows: Array<{ id: string }> };
      try {
        inserted = await client.query<{ id: string }>(
          `INSERT INTO organization_connections
            (requester_organization_id, recipient_organization_id,
             requested_by_user_id, relationship_type)
           VALUES ($1, $2, $3, $4)
           RETURNING id`,
          [
            organizationId,
            input.recipientOrganizationId,
            userId,
            input.relationshipType,
          ],
        );
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new ConflictException(
            "A pending or accepted connection already exists between these organizations.",
          );
        }
        throw error;
      }

      const connectionId = inserted.rows[0]?.id;
      if (!connectionId) {
        throw new Error("Connection insert did not return its identifier.");
      }
      return this.getConnection(client, connectionId);
    });
  }

  async respondToConnection(
    userId: string,
    connectionId: string,
    input: RespondConnectionDto,
  ): Promise<BusinessConnection> {
    return this.withTransaction(async (client) => {
      const connection = await this.lockConnection(client, connectionId);
      const role = await this.requireMembershipInTransaction(
        client,
        userId,
        connection.recipient_organization_id,
      );
      requireManagerRole(
        role,
        "Only organization owners and admins can respond.",
      );
      if (connection.status !== "pending") {
        throw new ConflictException(
          "This connection request is no longer pending.",
        );
      }

      const status = input.action === "accept" ? "accepted" : "declined";
      await client.query(
        `UPDATE organization_connections
         SET status = $1, responded_by_user_id = $2,
             responded_at = now(), updated_at = now()
         WHERE id = $3`,
        [status, userId, connectionId],
      );
      if (status === "accepted") {
        await this.insertActivity(
          client,
          connectionId,
          connection.recipient_organization_id,
          userId,
          "connection_accepted",
          null,
        );
      }
      return this.getConnection(client, connectionId);
    });
  }

  async cancelConnection(
    userId: string,
    connectionId: string,
  ): Promise<BusinessConnection> {
    return this.withTransaction(async (client) => {
      const connection = await this.lockConnection(client, connectionId);
      const role = await this.requireMembershipInTransaction(
        client,
        userId,
        connection.requester_organization_id,
      );
      requireManagerRole(
        role,
        "Only organization owners and admins can cancel requests.",
      );
      if (connection.status !== "pending") {
        throw new ConflictException("Only pending requests can be cancelled.");
      }

      await client.query(
        `UPDATE organization_connections
         SET status = 'cancelled', updated_at = now()
         WHERE id = $1`,
        [connectionId],
      );
      return this.getConnection(client, connectionId);
    });
  }

  async disconnect(
    userId: string,
    connectionId: string,
  ): Promise<BusinessConnection> {
    return this.withTransaction(async (client) => {
      const connection = await this.lockConnection(client, connectionId);
      const { organizationId: actorOrganizationId, role } =
        await this.requireEitherMembershipInTransaction(
          client,
          userId,
          connection,
        );
      requireManagerRole(
        role,
        "Only organization owners and admins can disconnect.",
      );
      if (connection.status !== "accepted") {
        throw new ConflictException(
          "Only accepted connections can be disconnected.",
        );
      }

      await client.query(
        `UPDATE organization_connections
         SET status = 'disconnected', updated_at = now()
         WHERE id = $1`,
        [connectionId],
      );
      await this.insertActivity(
        client,
        connectionId,
        actorOrganizationId,
        userId,
        "connection_disconnected",
        null,
      );
      return this.getConnection(client, connectionId);
    });
  }

  async listActivity(
    userId: string,
    organizationId: string,
  ): Promise<NetworkActivity[]> {
    return this.withTransaction(async (client) => {
      await this.requireMembershipInTransaction(client, userId, organizationId);
      const result = await client.query<ActivityRow>(
        `SELECT a.id, a.connection_id, a.actor_organization_id,
                actor_org.name AS actor_organization_name,
                actor_user.display_name AS actor_display_name,
                a.event_type, a.content, a.created_at
         FROM network_activity a
         JOIN organization_connections c ON c.id = a.connection_id
         JOIN organizations actor_org ON actor_org.id = a.actor_organization_id
         JOIN users actor_user ON actor_user.id = a.actor_user_id
         WHERE (c.requester_organization_id = $1 OR c.recipient_organization_id = $1)
           AND c.status IN ('accepted', 'disconnected')
         ORDER BY a.created_at DESC, a.id DESC
         LIMIT 50`,
        [organizationId],
      );
      return result.rows.map(toNetworkActivity);
    });
  }

  async createAnnouncement(
    userId: string,
    connectionId: string,
    input: CreateAnnouncementDto,
  ): Promise<NetworkActivity> {
    return this.withTransaction(async (client) => {
      const connection = await this.lockConnection(client, connectionId);
      if (connection.status !== "accepted") {
        throw new ConflictException(
          "Announcements are only available on accepted connections.",
        );
      }
      const { organizationId: actorOrganizationId, role } =
        await this.requireEitherMembershipInTransaction(
          client,
          userId,
          connection,
        );
      requireManagerRole(
        role,
        "Only organization owners and admins can post announcements.",
      );
      const result = await this.insertActivity(
        client,
        connectionId,
        actorOrganizationId,
        userId,
        "announcement",
        input.content.trim(),
      );
      return toNetworkActivity(result);
    });
  }

  private async requireMembershipInTransaction(
    client: PoolClient,
    userId: string,
    organizationId: string,
  ): Promise<OrganizationRole> {
    const result = await client.query<MembershipRow>(
      `SELECT role FROM organization_members
       WHERE organization_id = $1 AND user_id = $2
       FOR SHARE`,
      [organizationId, userId],
    );
    const role = result.rows[0]?.role;
    if (!role) {
      throw new NotFoundException("Organization not found.");
    }
    return role;
  }

  private async requireEitherMembershipInTransaction(
    client: PoolClient,
    userId: string,
    connection: ConnectionStateRow,
  ): Promise<{ organizationId: string; role: OrganizationRole }> {
    const requesterRole = await this.findMembershipRole(
      client,
      userId,
      connection.requester_organization_id,
    );
    if (requesterRole) {
      return {
        organizationId: connection.requester_organization_id,
        role: requesterRole,
      };
    }
    const recipientRole = await this.findMembershipRole(
      client,
      userId,
      connection.recipient_organization_id,
    );
    if (recipientRole) {
      return {
        organizationId: connection.recipient_organization_id,
        role: recipientRole,
      };
    }
    throw new NotFoundException("Connection not found.");
  }

  private async findMembershipRole(
    client: PoolClient,
    userId: string,
    organizationId: string,
  ): Promise<OrganizationRole | null> {
    const result = await client.query<MembershipRow>(
      `SELECT role FROM organization_members
       WHERE organization_id = $1 AND user_id = $2
       FOR SHARE`,
      [organizationId, userId],
    );
    return result.rows[0]?.role ?? null;
  }

  private async lockConnection(
    client: PoolClient,
    connectionId: string,
  ): Promise<ConnectionStateRow> {
    const result = await client.query<ConnectionStateRow>(
      `SELECT id, requester_organization_id, recipient_organization_id, status
       FROM organization_connections WHERE id = $1 FOR UPDATE`,
      [connectionId],
    );
    const connection = result.rows[0];
    if (!connection) {
      throw new NotFoundException("Connection not found.");
    }
    return connection;
  }

  private async getConnection(
    client: PoolClient,
    connectionId: string,
  ): Promise<BusinessConnection> {
    const result = await client.query<ConnectionRow>(
      `SELECT c.id, c.requester_organization_id,
              requester.name AS requester_organization_name,
              c.recipient_organization_id,
              recipient.name AS recipient_organization_name,
              c.requested_by_user_id, c.responded_by_user_id,
              c.relationship_type, c.status, c.created_at, c.updated_at,
              c.responded_at
       FROM organization_connections c
       JOIN organizations requester ON requester.id = c.requester_organization_id
       JOIN organizations recipient ON recipient.id = c.recipient_organization_id
       WHERE c.id = $1`,
      [connectionId],
    );
    const connection = result.rows[0];
    if (!connection) {
      throw new Error("Connection record disappeared during its transaction.");
    }
    return toBusinessConnection(connection);
  }

  private async insertActivity(
    client: PoolClient,
    connectionId: string,
    actorOrganizationId: string,
    actorUserId: string,
    type: NetworkActivity["type"],
    content: string | null,
  ): Promise<ActivityRow> {
    const result = await client.query<ActivityRow>(
      `INSERT INTO network_activity
        (connection_id, actor_organization_id, actor_user_id, event_type, content)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, connection_id, actor_organization_id,
                 event_type, content, created_at`,
      [connectionId, actorOrganizationId, actorUserId, type, content],
    );
    const activity = result.rows[0];
    if (!activity) {
      throw new Error("Activity insert did not return the created event.");
    }

    const details = await client.query<{
      actor_organization_name: string;
      actor_display_name: string;
    }>(
      `SELECT o.name AS actor_organization_name, u.display_name AS actor_display_name
       FROM organizations o CROSS JOIN users u
       WHERE o.id = $1 AND u.id = $2`,
      [actorOrganizationId, actorUserId],
    );
    const actor = details.rows[0];
    if (!actor) {
      throw new Error("Could not load the activity author.");
    }
    return { ...activity, ...actor };
  }

  private async withTransaction<T>(
    operation: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await operation(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
}

function requireManagerRole(role: OrganizationRole, message: string): void {
  if (role !== "owner" && role !== "admin") {
    throw new ForbiddenException(message);
  }
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "23505"
  );
}

function toBusinessConnection(row: ConnectionRow): BusinessConnection {
  return {
    id: row.id,
    requesterOrganization: {
      id: row.requester_organization_id,
      name: row.requester_organization_name,
    },
    recipientOrganization: {
      id: row.recipient_organization_id,
      name: row.recipient_organization_name,
    },
    requestedByUserId: row.requested_by_user_id,
    respondedByUserId: row.responded_by_user_id,
    relationshipType: row.relationship_type,
    status: row.status,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    respondedAt: row.responded_at?.toISOString() ?? null,
  };
}

function toNetworkActivity(row: ActivityRow): NetworkActivity {
  return {
    id: row.id,
    connectionId: row.connection_id,
    actorOrganizationId: row.actor_organization_id,
    actorOrganizationName: row.actor_organization_name,
    actorDisplayName: row.actor_display_name,
    type: row.event_type,
    content: row.content,
    createdAt: row.created_at.toISOString(),
  };
}
