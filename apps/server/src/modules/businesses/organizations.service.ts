import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Pool, QueryResultRow } from "pg";
import { DATABASE_POOL } from "../../database/database.constants";
import { AddMemberDto } from "./dto/add-member.dto";
import { CreateOrganizationDto } from "./dto/create-organization.dto";
import { UpdateMemberRoleDto } from "./dto/update-member-role.dto";
import { UpdateOrganizationDto } from "./dto/update-organization.dto";
import {
  OrganizationMember,
  OrganizationProfile,
  OrganizationRole,
} from "./organization.types";

interface OrganizationRow extends QueryResultRow {
  id: string;
  name: string;
  legal_name: string | null;
  registration_number: string | null;
  industry: string | null;
  website: string | null;
  is_discoverable: boolean;
  created_at: Date;
  updated_at: Date;
  role: OrganizationRole;
}

interface MemberRow extends QueryResultRow {
  user_id: string;
  email: string;
  display_name: string;
  role: OrganizationRole;
  joined_at: Date;
}

@Injectable()
export class OrganizationsService {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  async listForUser(userId: string): Promise<OrganizationProfile[]> {
    const result = await this.pool.query<OrganizationRow>(
      `SELECT o.id, o.name, o.legal_name, o.registration_number, o.industry,
              o.website, o.is_discoverable, o.created_at, o.updated_at, m.role
       FROM organization_members m
       JOIN organizations o ON o.id = m.organization_id
       WHERE m.user_id = $1
       ORDER BY o.name, o.id`,
      [userId],
    );
    return result.rows.map(toOrganizationProfile);
  }

  async create(
    userId: string,
    input: CreateOrganizationDto,
  ): Promise<OrganizationProfile> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const inserted = await client.query<OrganizationRow>(
        `INSERT INTO organizations
          (name, legal_name, registration_number, industry, website, created_by)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, name, legal_name, registration_number, industry,
                   website, is_discoverable, created_at, updated_at`,
        [
          input.name.trim(),
          input.legalName?.trim() ?? null,
          input.registrationNumber?.trim() ?? null,
          input.industry?.trim() ?? null,
          input.website?.trim() ?? null,
          userId,
        ],
      );
      const organization = inserted.rows[0];
      if (!organization) {
        throw new Error("Organization insert did not return the new profile.");
      }

      await client.query(
        `INSERT INTO organization_members (organization_id, user_id, role)
         VALUES ($1, $2, 'owner')`,
        [organization.id, userId],
      );
      await client.query("COMMIT");
      return toOrganizationProfile({ ...organization, role: "owner" });
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async get(
    userId: string,
    organizationId: string,
  ): Promise<OrganizationProfile> {
    const result = await this.pool.query<OrganizationRow>(
      `SELECT o.id, o.name, o.legal_name, o.registration_number, o.industry,
              o.website, o.is_discoverable, o.created_at, o.updated_at, m.role
       FROM organizations o
       JOIN organization_members m ON m.organization_id = o.id
       WHERE o.id = $1 AND m.user_id = $2`,
      [organizationId, userId],
    );
    const organization = result.rows[0];
    if (!organization) {
      throw new NotFoundException("Organization not found.");
    }
    return toOrganizationProfile(organization);
  }

  async update(
    userId: string,
    organizationId: string,
    input: UpdateOrganizationDto,
  ): Promise<OrganizationProfile> {
    const fields: Array<[keyof UpdateOrganizationDto, string]> = [
      ["name", "name"],
      ["legalName", "legal_name"],
      ["registrationNumber", "registration_number"],
      ["industry", "industry"],
      ["website", "website"],
      ["isDiscoverable", "is_discoverable"],
    ];
    const values: unknown[] = [organizationId, userId];
    const assignments = fields.flatMap(([inputField, column]) => {
      const value = input[inputField];
      if (value === undefined) {
        return [];
      }
      if (inputField === "name" && value === null) {
        throw new BadRequestException("Organization name cannot be empty.");
      }
      values.push(typeof value === "string" ? value.trim() : value);
      return [`${column} = $${values.length}`];
    });

    if (assignments.length === 0) {
      return this.get(userId, organizationId);
    }

    const publicProfileFields: (keyof UpdateOrganizationDto)[] = [
      "name",
      "industry",
      "website",
    ];
    const publicProfileChanged = publicProfileFields.some(
      (field) => input[field] !== undefined,
    );
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const membershipResult = await client.query<{
        role: OrganizationRole;
      }>(
        `SELECT role FROM organization_members
         WHERE organization_id = $1 AND user_id = $2
         FOR SHARE`,
        [organizationId, userId],
      );
      const role = membershipResult.rows[0]?.role;
      if (!role) {
        throw new NotFoundException("Organization not found.");
      }
      if (role !== "owner" && role !== "admin") {
        throw new ForbiddenException(
          "Organization administrator role required.",
        );
      }
      if (input.isDiscoverable !== undefined && role !== "owner") {
        throw new ForbiddenException(
          "Only the organization owner can change directory visibility.",
        );
      }

      const result = await client.query<OrganizationRow>(
        `UPDATE organizations o
         SET ${assignments.join(", ")}, updated_at = now()
         FROM organization_members m
         WHERE o.id = $1 AND m.organization_id = o.id AND m.user_id = $2
         RETURNING o.id, o.name, o.legal_name, o.registration_number, o.industry,
                   o.website, o.is_discoverable, o.created_at, o.updated_at, m.role`,
        values,
      );
      const organization = result.rows[0];
      if (!organization) {
        throw new NotFoundException("Organization not found.");
      }

      if (publicProfileChanged) {
        await client.query(
          `INSERT INTO network_activity
            (connection_id, actor_organization_id, actor_user_id, event_type)
           SELECT c.id, $1, $2, 'profile_updated'
           FROM organization_connections c
           WHERE c.status = 'accepted'
             AND (c.requester_organization_id = $1
               OR c.recipient_organization_id = $1)`,
          [organizationId, userId],
        );
      }
      await client.query("COMMIT");
      return toOrganizationProfile(organization);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async listMembers(
    userId: string,
    organizationId: string,
  ): Promise<OrganizationMember[]> {
    await this.getMembership(userId, organizationId);
    const result = await this.pool.query<MemberRow>(
      `SELECT u.id AS user_id, u.email, u.display_name, m.role,
              m.created_at AS joined_at
       FROM organization_members m
       JOIN users u ON u.id = m.user_id
       WHERE m.organization_id = $1 AND u.disabled_at IS NULL
       ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END,
                u.display_name`,
      [organizationId],
    );
    return result.rows.map(toOrganizationMember);
  }

  async addMember(
    actorId: string,
    organizationId: string,
    input: AddMemberDto,
  ): Promise<OrganizationMember> {
    const membership = await this.getMembership(actorId, organizationId);
    if (membership.role !== "owner") {
      throw new ForbiddenException(
        "Only the organization owner can add members.",
      );
    }

    const user = await this.pool.query<{ id: string }>(
      `SELECT id FROM users
       WHERE email_normalized = $1 AND disabled_at IS NULL
         AND email_verified_at IS NOT NULL`,
      [input.email.trim().toLowerCase()],
    );
    const newUserId = user.rows[0]?.id;
    if (!newUserId) {
      throw new NotFoundException(
        "An active account with this email was not found.",
      );
    }

    const inserted = await this.pool.query<{ user_id: string }>(
      `INSERT INTO organization_members (organization_id, user_id, role)
       VALUES ($1, $2, $3)
       ON CONFLICT (organization_id, user_id) DO NOTHING
       RETURNING user_id`,
      [organizationId, newUserId, input.role],
    );
    if (!inserted.rowCount) {
      throw new ConflictException("This account is already a member.");
    }
    if (!inserted.rows[0]) {
      throw new Error("Member insert did not return the new membership.");
    }

    const details = await this.pool.query<MemberRow>(
      `SELECT u.id AS user_id, u.email, u.display_name, m.role,
              m.created_at AS joined_at
       FROM organization_members m JOIN users u ON u.id = m.user_id
       WHERE m.organization_id = $1 AND m.user_id = $2`,
      [organizationId, newUserId],
    );
    const row = details.rows[0];
    if (!row) {
      throw new Error("Could not load the created membership.");
    }
    return toOrganizationMember(row);
  }

  async updateMemberRole(
    actorId: string,
    organizationId: string,
    targetUserId: string,
    input: UpdateMemberRoleDto,
  ): Promise<OrganizationMember> {
    const membership = await this.getMembership(actorId, organizationId);
    if (membership.role !== "owner") {
      throw new ForbiddenException(
        "Only the organization owner can change roles.",
      );
    }

    const result = await this.pool.query<MemberRow>(
      `UPDATE organization_members m
       SET role = $1
       FROM users u
       WHERE m.organization_id = $2 AND m.user_id = $3
         AND m.role <> 'owner' AND u.id = m.user_id
         AND u.disabled_at IS NULL AND u.email_verified_at IS NOT NULL
       RETURNING u.id AS user_id, u.email, u.display_name, m.role,
                 m.created_at AS joined_at`,
      [input.role, organizationId, targetUserId],
    );
    const member = result.rows[0];
    if (!member) {
      throw new NotFoundException("Non-owner organization member not found.");
    }
    return toOrganizationMember(member);
  }

  async removeMember(
    actorId: string,
    organizationId: string,
    targetUserId: string,
  ): Promise<void> {
    const membership = await this.getMembership(actorId, organizationId);
    if (membership.role !== "owner") {
      throw new ForbiddenException(
        "Only the organization owner can remove members.",
      );
    }

    const result = await this.pool.query(
      `DELETE FROM organization_members
       WHERE organization_id = $1 AND user_id = $2 AND role <> 'owner'`,
      [organizationId, targetUserId],
    );
    if (!result.rowCount) {
      throw new NotFoundException("Non-owner organization member not found.");
    }
  }

  private async getMembership(
    userId: string,
    organizationId: string,
  ): Promise<{ role: OrganizationRole }> {
    const result = await this.pool.query<{ role: OrganizationRole }>(
      `SELECT role FROM organization_members
       WHERE organization_id = $1 AND user_id = $2`,
      [organizationId, userId],
    );
    const membership = result.rows[0];
    if (!membership) {
      throw new NotFoundException("Organization not found.");
    }
    return membership;
  }
}

function toOrganizationProfile(row: OrganizationRow): OrganizationProfile {
  return {
    id: row.id,
    name: row.name,
    legalName: row.legal_name,
    registrationNumber: row.registration_number,
    industry: row.industry,
    website: row.website,
    isDiscoverable: row.is_discoverable,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    role: row.role,
  };
}

function toOrganizationMember(row: MemberRow): OrganizationMember {
  return {
    userId: row.user_id,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    joinedAt: row.joined_at.toISOString(),
  };
}
