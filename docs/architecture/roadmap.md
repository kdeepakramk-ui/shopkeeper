# Implementation roadmap

## Phase 1 — Foundation (complete)

- Monorepo and workspace tooling.
- Expo client and Tauri desktop shell.
- NestJS API, OpenAPI setup, and PostgreSQL connection lifecycle.
- Shared package boundaries, local PostgreSQL/Redis Compose services, and
  architecture/security/setup documentation.

## Phase 2 — Identity and organizations (implemented)

- Email/password registration with Argon2id hashing and required email
  verification.
- Short-lived HS256 access tokens, hashed rotating refresh tokens, session
  revocation, and password reset with one-time hashed tokens.
- Web refresh cookies use `HttpOnly`, `SameSite=Strict`, and `Secure` in
  production; native clients keep refresh tokens in platform secure storage.
- Organization profiles, memberships, and owner/admin/member/viewer roles,
  scoped to verified authenticated users.
- Versioned migration and focused authorization/authentication tests.
- Email provider configuration, MFA flows, and deployment hardening remain
  required before production use.

## Phase 3 — Business network (implemented)

- Opt-in discovery exposes only organization name, industry, and website.
- Owners and admins can request, accept, decline, cancel, and disconnect
  organization-to-organization connections.
- The requester chooses a shared supplier/customer/partner/other relationship
  label.
- Accepted connections receive a scoped activity feed with connection events,
  public-profile updates, and text announcements shared with one connected
  business at a time.
- Migration `002_business_network.sql` adds discoverability, connections, and
  network activity. Production migration and access-control review remain
  required.

## Phase 4 — Document exchange (implemented)

- Versioned canonical document schema (`schema_version = 1`) for invoices,
  purchase orders, quotations, receipts, and credit notes with normalized
  `NUMERIC(19, 4)` line-item and document totals.
- Connection-scoped delivery, recipient acknowledgement/rejection, issuer
  cancellation, draft-only mutability, `Idempotency-Key` deduplication, and an
  append-only `document_events` audit trail.
- Migration `003_document_exchange.sql` adds `documents`, `document_items`,
  `document_attachments` metadata, `document_events`, and
  `document_idempotency_keys`. Object-storage upload wiring for attachments
  remains deferred until MinIO/S3 is configured.

## Phase 5 — Integrations

- Connector contract and a development-only simulated adapter.
- Credential storage design, webhooks, signature checks, and connector health.
- Add external providers individually; never expose secrets to clients.

## Phase 6 — Hybrid automation

- Explicit policies, validation, duplicate detection, approvals, escalation,
  status tracking, idempotent jobs, retries, and an outbox.
- No transaction is automatically posted without authorization.

## Phase 7 — Offline, communication, and hardening

- Evaluate local storage and synchronization per platform.
- Add messaging, notifications, security hardening, observability, and
  comprehensive platform-specific tests.

## Phase gates

Every phase should have defined API contracts, migrations where applicable,
tests for permissions and failure behavior, and updated documentation. Do not
enable automated financial processing until approval policy, auditability,
idempotency, duplicate prevention, and recovery behavior are independently
verified.
