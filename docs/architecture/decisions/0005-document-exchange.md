# ADR 0005: Versioned canonical document exchange over accepted connections

- Status: Accepted
- Date: 2026-12-09

## Context

Shop Keeper needs to exchange invoices, purchase orders, quotations, receipts,
and credit notes between connected businesses without locking into a single
external accounting format or allowing duplicate financial records on retries.

## Decision

- Represent all exchanged business documents using a versioned canonical schema
  (`schema_version = 1`) across five document types: `invoice`,
  `purchase_order`, `quotation`, `receipt`, and `credit_note`.
- Store monetary quantities and prices as fixed-precision `NUMERIC(19, 4)` in
  PostgreSQL and serialize them as decimal strings in API contracts, along with
  an ISO 4217 currency code.
- Restrict document delivery to organizations with an `accepted` connection in
  `organization_connections`. Drafts may be prepared by `owner`, `admin`, or
  `member` users, while sending, acknowledging, rejecting, and cancelling
  require `owner` or `admin`. All organization members (including `viewer`) may
  read sent and received documents belonging to their organization.
- Lock financial and party fields once a document leaves `draft`. Support
  request-scoped `Idempotency-Key` headers for creation and delivery, and
  record every state change in an append-only `document_events` audit ledger.
- Preserve `source_system`, `external_reference_id`, and `external_payload`
  metadata fields for upcoming connector ingestion without enabling direct
  external writes or object-storage attachments yet (attachment metadata table
  is included; S3/MinIO upload wiring will follow).

## Consequences

- Future schema revisions can increment `schema_version` without breaking
  existing stored documents or integrations.
- Retries with the same `Idempotency-Key` return the existing record instead of
  creating duplicates.
- Any correction after delivery must issue a new revision or `credit_note`
  rather than mutating historical financial records.
