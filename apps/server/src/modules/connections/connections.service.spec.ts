import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";
import { Pool } from "pg";
import { ConnectionsService } from "./connections.service";

describe("ConnectionsService", () => {
  let pool: { query: jest.Mock; connect: jest.Mock };
  let client: { query: jest.Mock; release: jest.Mock };
  let service: ConnectionsService;

  beforeEach(() => {
    client = { query: jest.fn(), release: jest.fn() };
    pool = {
      query: jest.fn(),
      connect: jest.fn().mockResolvedValue(client),
    };
    service = new ConnectionsService(pool as unknown as Pool);
  });

  it("only searches opt-in organizations and excludes the caller's organizations", async () => {
    pool.query.mockResolvedValue({
      rows: [
        {
          id: "org-2",
          name: "Northwind",
          industry: "Retail",
          website: "https://northwind.example",
        },
      ],
    });

    await expect(service.discover("user-1", { q: "north" })).resolves.toEqual([
      {
        id: "org-2",
        name: "Northwind",
        industry: "Retail",
        website: "https://northwind.example",
      },
    ]);
    expect(pool.query).toHaveBeenCalledWith(
      expect.stringContaining("o.is_discoverable = true"),
      ["%north%", "user-1"],
    );
    expect(pool.query.mock.calls[0][0]).toContain("NOT EXISTS");
  });

  it("does not allow a regular member to send a connection request", async () => {
    client.query.mockImplementation(async (query: string) => {
      if (query.includes("SELECT role FROM organization_members")) {
        return { rows: [{ role: "member" }] };
      }
      return { rows: [] };
    });

    await expect(
      service.createConnection("user-1", "org-1", {
        recipientOrganizationId: "org-2",
        relationshipType: "supplier",
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(client.query).toHaveBeenLastCalledWith("ROLLBACK");
    expect(
      client.query.mock.calls.some(([query]) =>
        String(query).includes("INSERT INTO organization_connections"),
      ),
    ).toBe(false);
  });

  it("rejects duplicate active connections without hiding database errors", async () => {
    client.query.mockImplementation(async (query: string) => {
      if (query.includes("SELECT role FROM organization_members")) {
        return { rows: [{ role: "owner" }] };
      }
      if (query.includes("FROM organizations o")) {
        return { rows: [{ id: "org-2" }] };
      }
      if (query.includes("INSERT INTO organization_connections")) {
        throw { code: "23505" };
      }
      return { rows: [] };
    });

    await expect(
      service.createConnection("user-1", "org-1", {
        recipientOrganizationId: "org-2",
        relationshipType: "supplier",
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(client.query).toHaveBeenLastCalledWith("ROLLBACK");
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it("only lets the recipient organization respond to a pending request", async () => {
    client.query.mockImplementation(async (query: string) => {
      if (query.includes("FROM organization_connections WHERE id")) {
        return {
          rows: [
            {
              id: "connection-1",
              requester_organization_id: "org-1",
              recipient_organization_id: "org-2",
              status: "pending",
            },
          ],
        };
      }
      if (query.includes("SELECT role FROM organization_members")) {
        return { rows: [] };
      }
      return { rows: [] };
    });

    await expect(
      service.respondToConnection("outsider", "connection-1", {
        action: "accept",
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(client.query).toHaveBeenLastCalledWith("ROLLBACK");
    expect(
      client.query.mock.calls.some(([query]) =>
        String(query).includes("SET status = $1"),
      ),
    ).toBe(false);
  });

  it("does not let a regular member disconnect an accepted business", async () => {
    client.query.mockImplementation(async (query: string) => {
      if (query.includes("FROM organization_connections WHERE id")) {
        return {
          rows: [
            {
              id: "connection-1",
              requester_organization_id: "org-1",
              recipient_organization_id: "org-2",
              status: "accepted",
            },
          ],
        };
      }
      if (query.includes("SELECT role FROM organization_members")) {
        return { rows: [{ role: "member" }] };
      }
      return { rows: [] };
    });

    await expect(
      service.disconnect("member-1", "connection-1"),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(
      client.query.mock.calls.some(
        ([query]) =>
          typeof query === "string" &&
          query.includes("SET status = 'disconnected'"),
      ),
    ).toBe(false);
  });

  it("does not let users outside a connection post announcements", async () => {
    client.query.mockImplementation(async (query: string) => {
      if (query.includes("FROM organization_connections WHERE id")) {
        return {
          rows: [
            {
              id: "connection-1",
              requester_organization_id: "org-1",
              recipient_organization_id: "org-2",
              status: "accepted",
            },
          ],
        };
      }
      if (query.includes("SELECT role FROM organization_members")) {
        return { rows: [] };
      }
      return { rows: [] };
    });

    await expect(
      service.createAnnouncement("outsider", "connection-1", {
        content: "A private announcement",
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(
      client.query.mock.calls.some(([query]) =>
        String(query).includes("INSERT INTO network_activity"),
      ),
    ).toBe(false);
  });

  it("records acceptance as network activity visible to both organizations", async () => {
    client.query.mockImplementation(async (query: string) => {
      if (query.includes("FROM organization_connections WHERE id")) {
        return {
          rows: [
            {
              id: "connection-1",
              requester_organization_id: "org-1",
              recipient_organization_id: "org-2",
              status: "pending",
            },
          ],
        };
      }
      if (query.includes("SELECT role FROM organization_members")) {
        return { rows: [{ role: "admin" }] };
      }
      if (query.includes("INSERT INTO network_activity")) {
        return {
          rows: [
            {
              id: "activity-1",
              connection_id: "connection-1",
              actor_organization_id: "org-2",
              event_type: "connection_accepted",
              content: null,
              created_at: new Date("2026-01-02T00:00:00Z"),
            },
          ],
        };
      }
      if (query.includes("CROSS JOIN users")) {
        return {
          rows: [
            {
              actor_organization_name: "Contoso",
              actor_display_name: "Admin",
            },
          ],
        };
      }
      if (query.includes("requester.name AS requester_organization_name")) {
        return {
          rows: [
            {
              id: "connection-1",
              requester_organization_id: "org-1",
              requester_organization_name: "Northwind",
              recipient_organization_id: "org-2",
              recipient_organization_name: "Contoso",
              requested_by_user_id: "user-1",
              responded_by_user_id: "user-2",
              relationship_type: "supplier",
              status: "accepted",
              created_at: new Date("2026-01-01T00:00:00Z"),
              updated_at: new Date("2026-01-02T00:00:00Z"),
              responded_at: new Date("2026-01-02T00:00:00Z"),
            },
          ],
        };
      }
      return { rows: [] };
    });

    await expect(
      service.respondToConnection("admin-2", "connection-1", {
        action: "accept",
      }),
    ).resolves.toMatchObject({
      id: "connection-1",
      status: "accepted",
      relationshipType: "supplier",
    });
    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining("INSERT INTO network_activity"),
      ["connection-1", "org-2", "admin-2", "connection_accepted", null],
    );
    expect(client.query).toHaveBeenLastCalledWith("COMMIT");
  });
});
