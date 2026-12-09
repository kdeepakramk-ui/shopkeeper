import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type {
  BusinessDocument,
  DocumentAttachmentSummary,
  DocumentDetail,
  DocumentEvent,
  DocumentEventType,
  DocumentLineItem,
  DocumentStatus,
  DocumentType,
  OrganizationRole,
} from "@shop-keeper/shared-types";
import { Pool, PoolClient, QueryResultRow } from "pg";
import { DATABASE_POOL } from "../../database/database.constants";
import { computeDocumentTotals } from "./document-amounts";
import {
  CreateDocumentDto,
  DocumentLineItemDto,
} from "./dto/create-document.dto";
import { ListDocumentsDto } from "./dto/list-documents.dto";
import { UpdateDocumentDto } from "./dto/update-document.dto";

interface MembershipRow extends QueryResultRow {
  role: OrganizationRole;
}

interface DocumentRow extends QueryResultRow {
  id: string;
  schema_version: number;
  document_type: DocumentType;
  document_number: string;
  connection_id: string | null;
  issuer_organization_id: string;
  issuer_organization_name: string;
  recipient_organization_id: string;
  recipient_organization_name: string;
  issue_date: Date | string;
  due_date: Date | string | null;
  currency: string;
  subtotal_amount: string;
  tax_total_amount: string;
  discount_total_amount: string;
  total_amount: string;
  notes: string | null;
  status: DocumentStatus;
  source_system: string | null;
  external_reference_id: string | null;
  sent_at: Date | null;
  delivered_at: Date | null;
  acknowledged_at: Date | null;
  rejected_at: Date | null;
  rejection_reason: string | null;
  cancelled_at: Date | null;
  created_by_user_id: string;
  created_at: Date;
  updated_at: Date;
}

interface DocumentItemRow extends QueryResultRow {
  id: string;
  document_id: string;
  line_number: number;
  description: string;
  sku: string | null;
  quantity: string;
  unit_price: string;
  tax_amount: string;
  discount_amount: string;
  line_total: string;
}

interface DocumentAttachmentRow extends QueryResultRow {
  id: string;
  document_id: string;
  file_name: string;
  mime_type: string;
  size_bytes: string | number;
  checksum_sha256: string;
  created_at: Date;
}

interface DocumentEventRow extends QueryResultRow {
  id: string;
  document_id: string;
  actor_organization_id: string;
  actor_organization_name: string;
  actor_user_id: string;
  actor_display_name: string;
  event_type: DocumentEventType;
  note: string | null;
  created_at: Date;
}

interface DocumentLockRow extends QueryResultRow {
  id: string;
  connection_id: string | null;
  issuer_organization_id: string;
  recipient_organization_id: string;
  issue_date: Date | string;
  due_date: Date | string | null;
  status: DocumentStatus;
}

@Injectable()
export class DocumentsService {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  async list(
    userId: string,
    organizationId: string,
    query: ListDocumentsDto,
  ): Promise<BusinessDocument[]> {
    return this.withTransaction(async (client) => {
      await this.requireMembership(client, userId, organizationId);

      const direction = query.direction ?? "all";
      const params: unknown[] = [
        organizationId,
        direction,
        query.status ?? null,
        query.documentType ?? null,
      ];
      const result = await client.query<DocumentRow>(
        `SELECT d.*, issuer.name AS issuer_organization_name,
                recipient.name AS recipient_organization_name
         FROM documents d
         JOIN organizations issuer ON issuer.id = d.issuer_organization_id
         JOIN organizations recipient ON recipient.id = d.recipient_organization_id
         WHERE (
           ($2 = 'sent' AND d.issuer_organization_id = $1)
           OR ($2 = 'received' AND d.recipient_organization_id = $1 AND d.status <> 'draft')
           OR ($2 = 'all' AND (
             d.issuer_organization_id = $1
             OR (d.recipient_organization_id = $1 AND d.status <> 'draft')
           ))
         )
           AND ($3::text IS NULL OR d.status = $3)
           AND ($4::text IS NULL OR d.document_type = $4)
         ORDER BY d.updated_at DESC, d.id DESC
         LIMIT 100`,
        params,
      );
      if (result.rows.length === 0) {
        return [];
      }

      const ids = result.rows.map((row) => row.id);
      const [itemsByDoc, attachmentsByDoc] = await Promise.all([
        this.loadItemsForDocuments(client, ids),
        this.loadAttachmentsForDocuments(client, ids),
      ]);

      return result.rows.map((row) =>
        toBusinessDocument(
          row,
          itemsByDoc.get(row.id) ?? [],
          attachmentsByDoc.get(row.id) ?? [],
        ),
      );
    });
  }

  async get(
    userId: string,
    organizationId: string,
    documentId: string,
  ): Promise<DocumentDetail> {
    return this.withTransaction(async (client) => {
      await this.requireMembership(client, userId, organizationId);
      const document = await this.loadVisibleDocumentDetail(
        client,
        organizationId,
        documentId,
      );
      return document;
    });
  }

  async create(
    userId: string,
    organizationId: string,
    input: CreateDocumentDto,
    rawIdempotencyKey?: string,
  ): Promise<DocumentDetail> {
    if (organizationId === input.recipientOrganizationId) {
      throw new BadRequestException(
        "Issuer and recipient organizations must be different.",
      );
    }

    const idempotencyKey = normalizeIdempotencyKey(rawIdempotencyKey);
    const issueDate = toIsoDateOnly(input.issueDate, "issueDate");
    const dueDate = input.dueDate
      ? toIsoDateOnly(input.dueDate, "dueDate")
      : null;
    validateDateOrder(issueDate, dueDate);
    const totals = computeDocumentTotals(input.items);

    return this.withTransaction(async (client) => {
      const role = await this.requireMembership(client, userId, organizationId);
      requireAuthorRole(
        role,
        "Viewers cannot create or modify business documents.",
      );

      if (idempotencyKey) {
        const existingId = await this.findIdempotentDocumentId(
          client,
          organizationId,
          "create",
          idempotencyKey,
        );
        if (existingId) {
          return this.loadDocumentDetail(client, existingId);
        }
      }

      const connectionId = await this.requireAcceptedConnection(
        client,
        organizationId,
        input.recipientOrganizationId,
      );

      let inserted: { rows: Array<{ id: string }> };
      try {
        inserted = await client.query<{ id: string }>(
          `INSERT INTO documents (
             schema_version, document_type, document_number, connection_id,
             issuer_organization_id, recipient_organization_id,
             issue_date, due_date, currency,
             subtotal_amount, tax_total_amount, discount_total_amount, total_amount,
             notes, status, created_by_user_id
           )
           VALUES (1, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'draft', $14)
           RETURNING id`,
          [
            input.documentType,
            input.documentNumber.trim(),
            connectionId,
            organizationId,
            input.recipientOrganizationId,
            issueDate,
            dueDate,
            input.currency.trim().toUpperCase(),
            totals.subtotalAmount,
            totals.taxTotalAmount,
            totals.discountTotalAmount,
            totals.totalAmount,
            input.notes?.trim() || null,
            userId,
          ],
        );
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new ConflictException(
            "An active document with this type and number already exists for this business.",
          );
        }
        throw error;
      }

      const documentId = inserted.rows[0]?.id;
      if (!documentId) {
        throw new Error("Document insert did not return an identifier.");
      }

      await this.insertLineItems(client, documentId, input.items, totals.lines);
      await this.insertEvent(
        client,
        documentId,
        organizationId,
        userId,
        "created",
        null,
      );

      if (idempotencyKey) {
        await this.recordIdempotencyKey(
          client,
          organizationId,
          "create",
          idempotencyKey,
          documentId,
        );
      }

      return this.loadDocumentDetail(client, documentId);
    });
  }

  async updateDraft(
    userId: string,
    organizationId: string,
    documentId: string,
    input: UpdateDocumentDto,
  ): Promise<DocumentDetail> {
    return this.withTransaction(async (client) => {
      const role = await this.requireMembership(client, userId, organizationId);
      requireAuthorRole(
        role,
        "Viewers cannot create or modify business documents.",
      );

      const locked = await this.lockDocument(client, documentId);
      if (locked.issuer_organization_id !== organizationId) {
        throw new NotFoundException("Document not found.");
      }
      if (locked.status !== "draft") {
        throw new ConflictException(
          "Only draft documents can be edited. Issue a new revision or credit note instead.",
        );
      }

      const nextIssueDate = input.issueDate
        ? toIsoDateOnly(input.issueDate, "issueDate")
        : formatDateValue(locked.issue_date);
      const nextDueDate =
        input.dueDate === undefined
          ? locked.due_date
            ? formatDateValue(locked.due_date)
            : null
          : input.dueDate === null
            ? null
            : toIsoDateOnly(input.dueDate, "dueDate");
      validateDateOrder(nextIssueDate, nextDueDate);

      const assignments: string[] = [];
      const values: unknown[] = [documentId];

      if (input.documentNumber !== undefined) {
        values.push(input.documentNumber.trim());
        assignments.push(`document_number = $${values.length}`);
      }
      if (input.issueDate !== undefined) {
        values.push(nextIssueDate);
        assignments.push(`issue_date = $${values.length}`);
      }
      if (input.dueDate !== undefined) {
        values.push(nextDueDate);
        assignments.push(`due_date = $${values.length}`);
      }
      if (input.currency !== undefined) {
        values.push(input.currency.trim().toUpperCase());
        assignments.push(`currency = $${values.length}`);
      }
      if (input.notes !== undefined) {
        values.push(input.notes?.trim() || null);
        assignments.push(`notes = $${values.length}`);
      }

      if (input.items !== undefined) {
        const totals = computeDocumentTotals(input.items);
        values.push(
          totals.subtotalAmount,
          totals.taxTotalAmount,
          totals.discountTotalAmount,
          totals.totalAmount,
        );
        const base = values.length - 3;
        assignments.push(
          `subtotal_amount = $${base}`,
          `tax_total_amount = $${base + 1}`,
          `discount_total_amount = $${base + 2}`,
          `total_amount = $${base + 3}`,
        );
        await client.query("DELETE FROM document_items WHERE document_id = $1", [
          documentId,
        ]);
        await this.insertLineItems(client, documentId, input.items, totals.lines);
      }

      if (assignments.length === 0) {
        return this.loadDocumentDetail(client, documentId);
      }

      try {
        await client.query(
          `UPDATE documents
           SET ${assignments.join(", ")}, updated_at = now()
           WHERE id = $1`,
          values,
        );
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new ConflictException(
            "An active document with this type and number already exists for this business.",
          );
        }
        throw error;
      }

      await this.insertEvent(
        client,
        documentId,
        organizationId,
        userId,
        "updated",
        null,
      );

      return this.loadDocumentDetail(client, documentId);
    });
  }

  async send(
    userId: string,
    organizationId: string,
    documentId: string,
    note?: string,
    rawIdempotencyKey?: string,
  ): Promise<DocumentDetail> {
    const idempotencyKey = normalizeIdempotencyKey(rawIdempotencyKey);
    const cleanNote = note?.trim() || null;

    return this.withTransaction(async (client) => {
      const role = await this.requireMembership(client, userId, organizationId);
      requireManagerRole(
        role,
        "Only organization owners and admins can send documents.",
      );

      if (idempotencyKey) {
        const existingId = await this.findIdempotentDocumentId(
          client,
          organizationId,
          "send",
          idempotencyKey,
        );
        if (existingId === documentId) {
          return this.loadDocumentDetail(client, documentId);
        }
      }

      const locked = await this.lockDocument(client, documentId);
      if (locked.issuer_organization_id !== organizationId) {
        throw new NotFoundException("Document not found.");
      }
      if (locked.status !== "draft") {
        throw new ConflictException("Only draft documents can be sent.");
      }

      const connectionId = await this.requireAcceptedConnection(
        client,
        locked.issuer_organization_id,
        locked.recipient_organization_id,
      );

      await client.query(
        `UPDATE documents
         SET status = 'delivered',
             connection_id = $2,
             sent_at = now(),
             delivered_at = now(),
             updated_at = now()
         WHERE id = $1`,
        [documentId, connectionId],
      );

      await this.insertEvent(
        client,
        documentId,
        organizationId,
        userId,
        "sent",
        cleanNote,
      );
      await this.insertEvent(
        client,
        documentId,
        organizationId,
        userId,
        "delivered",
        null,
      );

      if (idempotencyKey) {
        await this.recordIdempotencyKey(
          client,
          organizationId,
          "send",
          idempotencyKey,
          documentId,
        );
      }

      return this.loadDocumentDetail(client, documentId);
    });
  }

  async acknowledge(
    userId: string,
    organizationId: string,
    documentId: string,
    note?: string,
    rawIdempotencyKey?: string,
  ): Promise<DocumentDetail> {
    return this.transitionByRecipient(
      userId,
      organizationId,
      documentId,
      "acknowledge",
      "acknowledged",
      note?.trim() || null,
      rawIdempotencyKey,
    );
  }

  async reject(
    userId: string,
    organizationId: string,
    documentId: string,
    reason: string,
    rawIdempotencyKey?: string,
  ): Promise<DocumentDetail> {
    return this.transitionByRecipient(
      userId,
      organizationId,
      documentId,
      "reject",
      "rejected",
      reason.trim(),
      rawIdempotencyKey,
    );
  }

  async cancel(
    userId: string,
    organizationId: string,
    documentId: string,
    note?: string,
    rawIdempotencyKey?: string,
  ): Promise<DocumentDetail> {
    const idempotencyKey = normalizeIdempotencyKey(rawIdempotencyKey);
    const cleanNote = note?.trim() || null;

    return this.withTransaction(async (client) => {
      const role = await this.requireMembership(client, userId, organizationId);
      requireManagerRole(
        role,
        "Only organization owners and admins can cancel documents.",
      );

      if (idempotencyKey) {
        const existingId = await this.findIdempotentDocumentId(
          client,
          organizationId,
          "cancel",
          idempotencyKey,
        );
        if (existingId === documentId) {
          return this.loadDocumentDetail(client, documentId);
        }
      }

      const locked = await this.lockDocument(client, documentId);
      if (locked.issuer_organization_id !== organizationId) {
        throw new NotFoundException("Document not found.");
      }
      if (!["draft", "sent", "delivered"].includes(locked.status)) {
        throw new ConflictException(
          "Acknowledged, rejected, or already cancelled documents cannot be cancelled.",
        );
      }

      await client.query(
        `UPDATE documents
         SET status = 'cancelled',
             cancelled_at = now(),
             updated_at = now()
         WHERE id = $1`,
        [documentId],
      );

      await this.insertEvent(
        client,
        documentId,
        organizationId,
        userId,
        "cancelled",
        cleanNote,
      );

      if (idempotencyKey) {
        await this.recordIdempotencyKey(
          client,
          organizationId,
          "cancel",
          idempotencyKey,
          documentId,
        );
      }

      return this.loadDocumentDetail(client, documentId);
    });
  }

  private async transitionByRecipient(
    userId: string,
    organizationId: string,
    documentId: string,
    operation: "acknowledge" | "reject",
    targetStatus: "acknowledged" | "rejected",
    noteOrReason: string | null,
    rawIdempotencyKey?: string,
  ): Promise<DocumentDetail> {
    const idempotencyKey = normalizeIdempotencyKey(rawIdempotencyKey);

    return this.withTransaction(async (client) => {
      const role = await this.requireMembership(client, userId, organizationId);
      requireManagerRole(
        role,
        `Only organization owners and admins can ${operation} received documents.`,
      );

      if (idempotencyKey) {
        const existingId = await this.findIdempotentDocumentId(
          client,
          organizationId,
          operation,
          idempotencyKey,
        );
        if (existingId === documentId) {
          return this.loadDocumentDetail(client, documentId);
        }
      }

      const locked = await this.lockDocument(client, documentId);
      if (
        locked.recipient_organization_id !== organizationId ||
        locked.status === "draft"
      ) {
        throw new NotFoundException("Document not found.");
      }
      if (locked.status !== "delivered" && locked.status !== "sent") {
        throw new ConflictException(
          "Only delivered documents awaiting review can be acknowledged or rejected.",
        );
      }

      if (targetStatus === "acknowledged") {
        await client.query(
          `UPDATE documents
           SET status = 'acknowledged',
               acknowledged_at = now(),
               updated_at = now()
           WHERE id = $1`,
          [documentId],
        );
      } else {
        await client.query(
          `UPDATE documents
           SET status = 'rejected',
               rejected_at = now(),
               rejection_reason = $2,
               updated_at = now()
           WHERE id = $1`,
          [documentId, noteOrReason],
        );
      }

      await this.insertEvent(
        client,
        documentId,
        organizationId,
        userId,
        targetStatus,
        noteOrReason,
      );

      if (idempotencyKey) {
        await this.recordIdempotencyKey(
          client,
          organizationId,
          operation,
          idempotencyKey,
          documentId,
        );
      }

      return this.loadDocumentDetail(client, documentId);
    });
  }

  private async requireMembership(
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
    const membership = result.rows[0];
    if (!membership) {
      throw new NotFoundException("Organization not found.");
    }
    return membership.role;
  }

  private async requireAcceptedConnection(
    client: PoolClient,
    organizationA: string,
    organizationB: string,
  ): Promise<string> {
    const result = await client.query<{ id: string }>(
      `SELECT id
       FROM organization_connections
       WHERE status = 'accepted'
         AND (
           (requester_organization_id = $1 AND recipient_organization_id = $2)
           OR (requester_organization_id = $2 AND recipient_organization_id = $1)
         )
       FOR SHARE`,
      [organizationA, organizationB],
    );
    const connection = result.rows[0];
    if (!connection) {
      throw new ConflictException(
        "Documents can only be exchanged over an accepted business connection.",
      );
    }
    return connection.id;
  }

  private async lockDocument(
    client: PoolClient,
    documentId: string,
  ): Promise<DocumentLockRow> {
    const result = await client.query<DocumentLockRow>(
      `SELECT id, connection_id, issuer_organization_id,
              recipient_organization_id, issue_date, due_date, status
       FROM documents
       WHERE id = $1
       FOR UPDATE`,
      [documentId],
    );
    const row = result.rows[0];
    if (!row) {
      throw new NotFoundException("Document not found.");
    }
    return row;
  }

  private async findIdempotentDocumentId(
    client: PoolClient,
    organizationId: string,
    operation: string,
    idempotencyKey: string,
  ): Promise<string | null> {
    const result = await client.query<{ document_id: string }>(
      `SELECT document_id
       FROM document_idempotency_keys
       WHERE organization_id = $1 AND operation = $2 AND idempotency_key = $3`,
      [organizationId, operation, idempotencyKey],
    );
    return result.rows[0]?.document_id ?? null;
  }

  private async recordIdempotencyKey(
    client: PoolClient,
    organizationId: string,
    operation: string,
    idempotencyKey: string,
    documentId: string,
  ): Promise<void> {
    await client.query(
      `INSERT INTO document_idempotency_keys
         (organization_id, operation, idempotency_key, document_id)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (organization_id, operation, idempotency_key) DO NOTHING`,
      [organizationId, operation, idempotencyKey, documentId],
    );
  }

  private async insertLineItems(
    client: PoolClient,
    documentId: string,
    items: DocumentLineItemDto[],
    computedLines: ReturnType<typeof computeDocumentTotals>["lines"],
  ): Promise<void> {
    for (let index = 0; index < items.length; index++) {
      const item = items[index]!;
      const computed = computedLines[index]!;
      await client.query(
        `INSERT INTO document_items (
           document_id, line_number, description, sku,
           quantity, unit_price, tax_amount, discount_amount, line_total
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          documentId,
          index + 1,
          item.description.trim(),
          item.sku?.trim() || null,
          computed.quantity,
          computed.unitPrice,
          computed.taxAmount,
          computed.discountAmount,
          computed.lineTotal,
        ],
      );
    }
  }

  private async insertEvent(
    client: PoolClient,
    documentId: string,
    actorOrganizationId: string,
    actorUserId: string,
    eventType: DocumentEventType,
    note: string | null,
  ): Promise<void> {
    await client.query(
      `INSERT INTO document_events
         (document_id, actor_organization_id, actor_user_id, event_type, note)
       VALUES ($1, $2, $3, $4, $5)`,
      [documentId, actorOrganizationId, actorUserId, eventType, note],
    );
  }

  private async loadVisibleDocumentDetail(
    client: PoolClient,
    organizationId: string,
    documentId: string,
  ): Promise<DocumentDetail> {
    const detail = await this.loadDocumentDetail(client, documentId);
    const isIssuer = detail.issuerOrganization.id === organizationId;
    const isVisibleRecipient =
      detail.recipientOrganization.id === organizationId &&
      detail.status !== "draft";

    if (!isIssuer && !isVisibleRecipient) {
      throw new NotFoundException("Document not found.");
    }
    return detail;
  }

  private async loadDocumentDetail(
    client: PoolClient,
    documentId: string,
  ): Promise<DocumentDetail> {
    const docResult = await client.query<DocumentRow>(
      `SELECT d.*, issuer.name AS issuer_organization_name,
              recipient.name AS recipient_organization_name
       FROM documents d
       JOIN organizations issuer ON issuer.id = d.issuer_organization_id
       JOIN organizations recipient ON recipient.id = d.recipient_organization_id
       WHERE d.id = $1`,
      [documentId],
    );
    const row = docResult.rows[0];
    if (!row) {
      throw new NotFoundException("Document not found.");
    }

    const [itemsByDoc, attachmentsByDoc, eventsResult] = await Promise.all([
      this.loadItemsForDocuments(client, [documentId]),
      this.loadAttachmentsForDocuments(client, [documentId]),
      client.query<DocumentEventRow>(
        `SELECT e.id, e.document_id, e.actor_organization_id,
                o.name AS actor_organization_name,
                e.actor_user_id, u.display_name AS actor_display_name,
                e.event_type, e.note, e.created_at
         FROM document_events e
         JOIN organizations o ON o.id = e.actor_organization_id
         JOIN users u ON u.id = e.actor_user_id
         WHERE e.document_id = $1
         ORDER BY e.created_at ASC, e.id ASC`,
        [documentId],
      ),
    ]);

    return {
      ...toBusinessDocument(
        row,
        itemsByDoc.get(documentId) ?? [],
        attachmentsByDoc.get(documentId) ?? [],
      ),
      events: eventsResult.rows.map(toDocumentEvent),
    };
  }

  private async loadItemsForDocuments(
    client: PoolClient,
    documentIds: string[],
  ): Promise<Map<string, DocumentLineItem[]>> {
    const result = await client.query<DocumentItemRow>(
      `SELECT id, document_id, line_number, description, sku,
              quantity, unit_price, tax_amount, discount_amount, line_total
       FROM document_items
       WHERE document_id = ANY($1::uuid[])
       ORDER BY line_number ASC`,
      [documentIds],
    );
    const grouped = new Map<string, DocumentLineItem[]>();
    for (const row of result.rows) {
      const list = grouped.get(row.document_id) ?? [];
      list.push(toDocumentLineItem(row));
      grouped.set(row.document_id, list);
    }
    return grouped;
  }

  private async loadAttachmentsForDocuments(
    client: PoolClient,
    documentIds: string[],
  ): Promise<Map<string, DocumentAttachmentSummary[]>> {
    const result = await client.query<DocumentAttachmentRow>(
      `SELECT id, document_id, file_name, mime_type, size_bytes,
              checksum_sha256, created_at
       FROM document_attachments
       WHERE document_id = ANY($1::uuid[])
       ORDER BY created_at ASC`,
      [documentIds],
    );
    const grouped = new Map<string, DocumentAttachmentSummary[]>();
    for (const row of result.rows) {
      const list = grouped.get(row.document_id) ?? [];
      list.push(toDocumentAttachmentSummary(row));
      grouped.set(row.document_id, list);
    }
    return grouped;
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

function requireAuthorRole(role: OrganizationRole, message: string): void {
  if (role === "viewer") {
    throw new ForbiddenException(message);
  }
}

function requireManagerRole(role: OrganizationRole, message: string): void {
  if (role !== "owner" && role !== "admin") {
    throw new ForbiddenException(message);
  }
}

function normalizeIdempotencyKey(value?: string): string | null {
  if (value === undefined) {
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  if (trimmed.length > 128) {
    throw new BadRequestException(
      "Idempotency-Key must be 128 characters or fewer.",
    );
  }
  return trimmed;
}

function toIsoDateOnly(value: string, fieldName: string): string {
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const parsed = new Date(`${trimmed}T00:00:00.000Z`);
    if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== trimmed) {
      throw new BadRequestException(`${fieldName} is not a valid calendar date.`);
    }
    return trimmed;
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new BadRequestException(`${fieldName} must be a valid ISO date.`);
  }
  return parsed.toISOString().slice(0, 10);
}

function validateDateOrder(issueDate: string, dueDate: string | null): void {
  if (dueDate && dueDate < issueDate) {
    throw new BadRequestException(
      "dueDate cannot be earlier than issueDate.",
    );
  }
}

function formatDateValue(value: Date | string): string {
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  return value.slice(0, 10);
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "23505"
  );
}

function toBusinessDocument(
  row: DocumentRow,
  items: DocumentLineItem[],
  attachments: DocumentAttachmentSummary[],
): BusinessDocument {
  return {
    id: row.id,
    schemaVersion: row.schema_version,
    documentType: row.document_type,
    documentNumber: row.document_number,
    connectionId: row.connection_id,
    issuerOrganization: {
      id: row.issuer_organization_id,
      name: row.issuer_organization_name,
    },
    recipientOrganization: {
      id: row.recipient_organization_id,
      name: row.recipient_organization_name,
    },
    issueDate: formatDateValue(row.issue_date),
    dueDate: row.due_date ? formatDateValue(row.due_date) : null,
    currency: row.currency,
    subtotalAmount: String(row.subtotal_amount),
    taxTotalAmount: String(row.tax_total_amount),
    discountTotalAmount: String(row.discount_total_amount),
    totalAmount: String(row.total_amount),
    notes: row.notes,
    status: row.status,
    sourceSystem: row.source_system,
    externalReferenceId: row.external_reference_id,
    sentAt: row.sent_at?.toISOString() ?? null,
    deliveredAt: row.delivered_at?.toISOString() ?? null,
    acknowledgedAt: row.acknowledged_at?.toISOString() ?? null,
    rejectedAt: row.rejected_at?.toISOString() ?? null,
    rejectionReason: row.rejection_reason,
    cancelledAt: row.cancelled_at?.toISOString() ?? null,
    createdByUserId: row.created_by_user_id,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    items,
    attachments,
  };
}

function toDocumentLineItem(row: DocumentItemRow): DocumentLineItem {
  return {
    id: row.id,
    lineNumber: row.line_number,
    description: row.description,
    sku: row.sku,
    quantity: String(row.quantity),
    unitPrice: String(row.unit_price),
    taxAmount: String(row.tax_amount),
    discountAmount: String(row.discount_amount),
    lineTotal: String(row.line_total),
  };
}

function toDocumentAttachmentSummary(
  row: DocumentAttachmentRow,
): DocumentAttachmentSummary {
  return {
    id: row.id,
    fileName: row.file_name,
    mimeType: row.mime_type,
    sizeBytes: Number(row.size_bytes),
    checksumSha256: row.checksum_sha256,
    createdAt: row.created_at.toISOString(),
  };
}

function toDocumentEvent(row: DocumentEventRow): DocumentEvent {
  return {
    id: row.id,
    documentId: row.document_id,
    actorOrganizationId: row.actor_organization_id,
    actorOrganizationName: row.actor_organization_name,
    actorUserId: row.actor_user_id,
    actorDisplayName: row.actor_display_name,
    eventType: row.event_type,
    note: row.note,
    createdAt: row.created_at.toISOString(),
  };
}
