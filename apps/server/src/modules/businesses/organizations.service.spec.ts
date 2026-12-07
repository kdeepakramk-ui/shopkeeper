import { ForbiddenException, NotFoundException } from "@nestjs/common";
import { Pool } from "pg";
import { OrganizationsService } from "./organizations.service";

describe("OrganizationsService", () => {
  let pool: { query: jest.Mock; connect: jest.Mock };
  let client: { query: jest.Mock; release: jest.Mock };
  let service: OrganizationsService;

  beforeEach(() => {
    client = { query: jest.fn(), release: jest.fn() };
    pool = {
      query: jest.fn(),
      connect: jest.fn().mockResolvedValue(client),
    };
    service = new OrganizationsService(pool as unknown as Pool);
  });

  it("creates an organization and owner membership atomically", async () => {
    const now = new Date();
    client.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [
          {
            id: "org-1",
            name: "Northwind",
            legal_name: null,
            registration_number: null,
            industry: null,
            website: null,
            created_at: now,
            updated_at: now,
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    await expect(
      service.create("user-1", { name: " Northwind " }),
    ).resolves.toMatchObject({
      id: "org-1",
      name: "Northwind",
      role: "owner",
    });
    expect(client.query).toHaveBeenNthCalledWith(
      3,
      expect.stringContaining("INSERT INTO organization_members"),
      ["org-1", "user-1"],
    );
    expect(client.query).toHaveBeenLastCalledWith("COMMIT");
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it("returns not found for organization records the user does not belong to", async () => {
    pool.query.mockResolvedValue({ rows: [] });

    await expect(service.get("outsider", "org-1")).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(pool.query).toHaveBeenCalledWith(
      expect.stringContaining("m.user_id = $2"),
      ["org-1", "outsider"],
    );
  });

  it("does not allow an administrator to add members", async () => {
    pool.query.mockResolvedValue({ rows: [{ role: "admin" }] });

    await expect(
      service.addMember("admin-1", "org-1", {
        email: "member@example.com",
        role: "member",
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(pool.query).toHaveBeenCalledTimes(1);
  });

  it("prevents non-owners from changing member roles", async () => {
    pool.query.mockResolvedValue({ rows: [{ role: "member" }] });

    await expect(
      service.updateMemberRole("member-1", "org-1", "other-user", {
        role: "admin",
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(pool.query).toHaveBeenCalledTimes(1);
  });

  it("only lets the owner enable organization discovery", async () => {
    client.query.mockImplementation(async (query: string) => {
      if (query.includes("SELECT role FROM organization_members")) {
        return { rows: [{ role: "admin" }] };
      }
      return { rows: [] };
    });

    await expect(
      service.update("admin-1", "org-1", { isDiscoverable: true }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(client.query).toHaveBeenLastCalledWith("ROLLBACK");
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it("records public profile changes for accepted business connections", async () => {
    const now = new Date();
    client.query.mockImplementation(async (query: string) => {
      if (query.includes("SELECT role FROM organization_members")) {
        return { rows: [{ role: "owner" }] };
      }
      if (query.includes("UPDATE organizations")) {
        return {
          rows: [
            {
              id: "org-1",
              name: "Northwind",
              legal_name: null,
              registration_number: null,
              industry: "Retail",
              website: null,
              is_discoverable: true,
              created_at: now,
              updated_at: now,
              role: "owner",
            },
          ],
        };
      }
      return { rows: [] };
    });

    await expect(
      service.update("owner-1", "org-1", { name: "Northwind" }),
    ).resolves.toMatchObject({
      name: "Northwind",
      isDiscoverable: true,
    });
    expect(
      client.query.mock.calls.some(
        ([query]) =>
          typeof query === "string" &&
          query.includes("INSERT INTO network_activity"),
      ),
    ).toBe(true);
    expect(client.query).toHaveBeenLastCalledWith("COMMIT");
  });

  it("never removes an organization owner", async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ role: "owner" }] })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] });

    await expect(
      service.removeMember("owner-1", "org-1", "owner-1"),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(pool.query.mock.calls[1][0]).toContain("role <> 'owner'");
  });
});
