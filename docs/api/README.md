# API conventions

The NestJS server exposes REST endpoints under `/api` and publishes an OpenAPI
document at `/api/docs`. Request validation is configured globally. New
endpoints must define DTOs, authorization requirements, response semantics,
error behavior, and tests. Do not expose integration credentials or accept
tenant scope as trusted input from the client.

## Phase 2 routes

- `POST /api/auth/register`: create an unverified account and send a
  verification email. Requires SMTP configuration.
- `POST /api/auth/email-verification/request`: resend a verification link.
- `POST /api/auth/email-verification/complete`: consume the one-time token.
- `POST /api/auth/login`: issue a short-lived access token and a refresh
  credential only for a verified account.
- `POST /api/auth/refresh`: rotate the web cookie or native refresh token.
- `POST /api/auth/logout`: revoke the current session.
- `GET /api/auth/me`: get the current account.
- `POST /api/auth/password-reset/request` and
  `POST /api/auth/password-reset/complete`: request and complete recovery.
- `/api/organizations`: list/create organization profiles; nested routes
  manage profiles and memberships with server-side role checks.

Native clients send `X-Client-Platform: native`; web clients send
`X-Client-Platform: web` and include credentials for the HttpOnly refresh
cookie. Auth endpoints are rate-limited per process. Password reset and email
verification tokens are never returned by the API.

## Phase 3 routes

- `GET /api/network/discover?q=...`: search opt-in organizations. Results
  include only name, industry, and website; the current user's organizations
  are excluded.
- `/api/network/organizations/:organizationId/connections`: list connections
  or request a connection with a discoverable organization.
- `PATCH /api/network/connections/:connectionId/respond`: recipient owners
  and admins accept or decline a pending request.
- `POST /api/network/connections/:connectionId/cancel` and
  `/disconnect`: requester cancels a pending request; either connected
  organization can disconnect.
- `GET /api/network/organizations/:organizationId/activity`: read recent
  activity scoped to the current organization and its connections.
- `POST /api/network/connections/:connectionId/announcements`: post plain-text
  content to one accepted connection only.

The requester chooses a shared `supplier`, `customer`, `partner`, or `other`
relationship label. Owners and admins can manage network actions; all active
members of either organization can read its connection and activity records.

## Phase 4 routes (Document exchange)

- `GET /api/documents/organizations/:organizationId`: list sent and non-draft
  received documents for the organization (optional `direction`, `status`,
  `documentType` filters).
- `POST /api/documents/organizations/:organizationId`: create a `draft`
  document (`invoice`, `purchase_order`, `quotation`, `receipt`, or
  `credit_note`) targeting an accepted connection. Supports `Idempotency-Key`.
- `GET /api/documents/organizations/:organizationId/:documentId`: retrieve a
  document with line items, attachment summaries, and `document_events`.
- `PATCH /api/documents/organizations/:organizationId/:documentId`: edit a
  `draft` document before sending; locked once sent.
- `POST /api/documents/organizations/:organizationId/:documentId/send`:
  deliver a draft over the accepted connection (owner/admin only; supports
  `Idempotency-Key`).
- `POST /api/documents/organizations/:organizationId/:documentId/acknowledge`
  and `/reject`: recipient owner/admin acknowledges or rejects a delivered
  document (supports `Idempotency-Key`).
- `POST /api/documents/organizations/:organizationId/:documentId/cancel`:
  issuer owner/admin cancels a draft or unacknowledged document.
