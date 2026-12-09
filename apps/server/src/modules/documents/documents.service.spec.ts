import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";
import { Pool } from "pg";
import { computeDocumentTotals } from "./document-amounts";
import { DocumentsService } from "./documents.service";

function makeDocumentRow(overrides: Record<string, unknown> = {}) {
  const now = new Date("2026-12-09T10:00:00.000Z");
  return {
    id: "doc-1",
    schema_version: 1,
    document_type: "invoice",
    document_number: "INV-001",
    connection_id: "conn-1",
    issuer_organization_id: "org-1",
    issuer_organization_name: "Alpha Supplies",
    recipient_organization_id: "org-2",
    recipient_organization_name: "Beta Retail",
    issue_date: "2026-12-09",
    due_date: "2026-12-30",
    currency: "USD",
    subtotal_amount: "250.0000",
    tax_total_amount: "25.0000",
    discount_total_amount: "10.0000",
    total_amount: "265.0000",
    notes: "Net 21",
    status: "draft",
    source_system: null,
    external_reference_id: null,
    sent_at: null,
    delivered_at: null,
    acknowledged_at: null,
    rejected_at: null,
    rejection_reason: null,
    cancelled_at: null,
    created_by_user_id: "user-1",
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

describe("computeDocumentTotals", () => {
  it("computes exact 4-decimal line and document totals", () => {
    const totals = computeDocumentTotals([
      {
        quantity: "2.5",
        unitPrice: "100.00",
        taxAmount: "25",
        discountAmount: "10.00",
      },
      {
        quantity: "1",
        unitPrice: "50.125",
      },
    ]);

    expect(totals.subtotalAmount).toBe("300.1250");
    expect(totals.taxTotalAmount).toBe("25.0000");
    expect(totals.discountTotalAmount).toBe("10.0000");
    expect(totals.totalAmount).toBe("315.1250");
    expect(totals.lines[0]?.lineTotal).toBe("265.0000");
    expect(totals.lines[1]?.lineTotal).toBe("50.1250");
  });

  it("rejects non-positive quantity and excessive discount", () => {
    expect(() =>
      computeDocumentTotals([{ quantity: "0", unitPrice: "10" }]),
    ).toThrow(BadRequestException);

    expect(() =>
      computeDocumentTotals([
        { quantity: "1", unitPrice: "10", discountAmount: "15" },
      ]),
    ).toThrow(BadRequestException);
  });
});

describe("DocumentsService", () => {
  let pool: { query: jest.Mock; connect: jest.Mock };
  let client: { query: jest.Mock; release: jest.Mock };
  let service: DocumentsService;

  beforeEach(() => {
    client = { query: jest.fn(), release: jest.fn() };
    pool = {
      query: jest.fn(),
      connect: jest.fn().mockResolvedValue(client),
    };
    service = new DocumentsService(pool as unknown as Pool);
  });

  it("rejects viewers from creating draft documents", async () => {
    client.query.mockImplementation(async (query: string) => {
      if (query.includes("SELECT role FROM organization_members")) {
        return { rows: [{ role: "viewer" }] };
      }
      return { rows: [] };
    });

    await expect(
      service.create("user-1", "org-1", {
        documentType: "invoice",
        documentNumber: "INV-001",
        recipientOrganizationId: "org-2",
        issueDate: "2026-12-09",
        currency: "USD",
        items: [{ description: "Widgets", quantity: "2", unitPrice: "50" }],
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(client.query).toHaveBeenLastCalledWith("ROLLBACK");
  });

  it("requires an accepted connection to create a document", async () => {
    client.query.mockImplementation(async (query: string) => {
      if (query.includes("SELECT role FROM organization_members")) {
        return { rows: [{ role: "member" }] };
      }
      if (query.includes("FROM organization_connections")) {
        return { rows: [] };
      }
      return { rows: [] };
    });

    await expect(
      service.create("user-1", "org-1", {
        documentType: "invoice",
        documentNumber: "INV-001",
        recipientOrganizationId: "org-2",
        issueDate: "2026-12-09",
        currency: "USD",
        items: [{ description: "Widgets", quantity: "2", unitPrice: "50" }],
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(client.query).toHaveBeenLastCalledWith("ROLLBACK");
  });

  it("returns existing document on create when Idempotency-Key matches", async () => {
    const docRow = makeDocumentRow();
    client.query.mockImplementation(async (query: string) => {
      if (query.includes("SELECT role FROM organization_members")) {
        return { rows: [{ role: "owner" }] };
      }
      if (query.includes("FROM document_idempotency_keys")) {
        return { rows: [{ document_id: "doc-1" }] };
      }
      if (query.includes("FROM documents d")) {
        return { rows: [docRow] };
      }
      return { rows: [] };
    });

    const result = await service.create(
      "user-1",
      "org-1",
      {
        documentType: "invoice",
        documentNumber: "INV-001",
        recipientOrganizationId: "org-2",
        issueDate: "2026-12-09",
        currency: "USD",
        items: [{ description: "Widgets", quantity: "2", unitPrice: "50" }],
      },
      "idem-123",
    );

    expect(result.id).toBe("doc-1");
    expect(
      client.query.mock.calls.some(([q]) =>
        String(q).includes("INSERT INTO documents"),
      ),
    ).toBe(false);
    expect(client.query).toHaveBeenLastCalledWith("COMMIT");
  });

  it("creates a draft document, items, and audit event atomically", async () => {
    const docRow = makeDocumentRow();
    client.query.mockImplementation(async (query: string) => {
      if (query.includes("SELECT role FROM organization_members")) {
        return { rows: [{ role: "member" }] };
      }
      if (query.includes("FROM organization_connections")) {
        return { rows: [{ id: "conn-1" }] };
      }
      if (query.includes("INSERT INTO documents")) {
        return { rows: [{ id: "doc-1" }] };
      }
      if (query.includes("FROM documents d")) {
        return { rows: [docRow] };
      }
      return { rows: [] };
    });

    const result = await service.create("user-1", "org-1", {
      documentType: "invoice",
      documentNumber: "INV-001",
      recipientOrganizationId: "org-2",
      issueDate: "2026-12-09",
      dueDate: "2026-12-30",
      currency: "usd",
      items: [{ description: "Widgets", quantity: "2.5", unitPrice: "100" }],
    });

    expect(result.id).toBe("doc-1");
    expect(result.status).toBe("draft");
    expect(
      client.query.mock.calls.some(([q]) =>
        String(q).includes("INSERT INTO document_items"),
      ),
    ).toBe(true);
    expect(
      client.query.mock.calls.some(([q]) =>
        String(q).includes("INSERT INTO document_events"),
      ),
    ).toBe(true);
    expect(client.query).toHaveBeenLastCalledWith("COMMIT");
  });

  it("hides draft documents from the recipient organization", async () => {
    const docRow = makeDocumentRow({ status: "draft" });
    client.query.mockImplementation(async (query: string) => {
      if (query.includes("SELECT role FROM organization_members")) {
        return { rows: [{ role: "owner" }] };
      }
      if (query.includes("FROM documents d")) {
        return { rows: [docRow] };
      }
      return { rows: [] };
    });

    await expect(service.get("user-2", "org-2", "doc-1")).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it("blocks editing once a document is no longer draft", async () => {
    client.query.mockImplementation(async (query: string) => {
      if (query.includes("SELECT role FROM organization_members")) {
        return { rows: [{ role: "owner" }] };
      }
      if (query.includes("FROM documents") && query.includes("FOR UPDATE")) {
        return {
          rows: [
            {
              id: "doc-1",
              connection_id: "conn-1",
              issuer_organization_id: "org-1",
              recipient_organization_id: "org-2",
              issue_date: "2026-12-09",
              due_date: null,
              status: "delivered",
            },
          ],
        };
      }
      return { rows: [] };
    });

    await expect(
      service.updateDraft("user-1", "org-1", "doc-1", { notes: "Edited" }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("prevents non-managers from sending documents", async () => {
    client.query.mockImplementation(async (query: string) => {
      if (query.includes("SELECT role FROM organization_members")) {
        return { rows: [{ role: "member" }] };
      }
      return { rows: [] };
    });

    await expect(
      service.send("user-1", "org-1", "doc-1"),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("allows recipient owner/admin to acknowledge a delivered document", async () => {
    const now = new Date("2026-12-09T11:00:00.000Z");
    const docRow = makeDocumentRow({
      status: "acknowledged",
      sent_at: now,
      delivered_at: now,
      acknowledged_at: now,
    });
    client.query.mockImplementation(async (query: string) => {
      if (query.includes("SELECT role FROM organization_members")) {
        return { rows: [{ role: "admin" }] };
      }
      if (query.includes("FROM documents") && query.includes("FOR UPDATE")) {
        return {
          rows: [
            {
              id: "doc-1",
              connection_id: "conn-1",
              issuer_organization_id: "org-1",
              recipient_organization_id: "org-2",
              issue_date: "2026-12-09",
              due_date: null,
              status: "delivered",
            },
          ],
        };
      }
      if (query.includes("FROM documents d")) {
        return { rows: [docRow] };
      }
      return { rows: [] };
    });

    const result = await service.acknowledge(
      "user-2",
      "org-2",
      "doc-1",
      "Approved for payment",
    );

    expect(result.status).toBe("acknowledged");
    expect(
      client.query.mock.calls.some(
        ([q, params]) =>
          String(q).includes("INSERT INTO document_events") &&
          Array.isArray(params) &&
          params.includes("acknowledged"),
      ),
    ).toBe(true);
  });
});
