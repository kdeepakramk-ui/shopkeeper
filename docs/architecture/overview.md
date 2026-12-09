# Shop Keeper architecture

## Product boundary

Shop Keeper connects businesses and their existing software. It is not a
replacement billing, inventory, or point-of-sale product. The initial
architecture keeps document exchange and business automation as future
capabilities rather than pretending they exist in the scaffold.

## System context

```text
Expo client (iOS / Android / Web) ----\
                                       +-- REST API (NestJS) -- PostgreSQL
Tauri desktop (shared client web app)-/          |
                                                 +-- Redis (future jobs/cache)
                                                 +-- external business systems (future connectors)
```

## Boundaries

- `apps/client` owns cross-platform navigation and user interaction.
- `apps/desktop` is a Tauri native shell around the web-exported client. Native
  capabilities should be introduced only through narrowly scoped plugins.
- `apps/server` owns API boundaries, authorization, business rules, and all
  authoritative writes.
- `apps/workers` is reserved for asynchronous workloads; it has no business
  behavior in this phase.
- `packages/shared-types`, `validation`, `api-client`, `domain`, `ui`, and
  `config` hold code reusable across application boundaries.
- PostgreSQL is the central source of truth. Redis is infrastructure for
  future queues and transient coordination, not durable transaction state.

## Data flow and trust

Clients call the API and must not connect directly to PostgreSQL or Redis.
Authentication and organization membership are enforced on server routes.
The API is still not suitable for production business data until deployment,
rate limiting, monitoring, and recovery controls are reviewed. Tenant scope
must always be derived from verified identity and membership, never from an
untrusted client field alone.

The database pool is created by the server's database module and closed during
application shutdown. Readiness checks PostgreSQL; liveness does not depend on
external services. API request DTO validation is configured globally.

## Identity and organization access

Email/password accounts use Argon2id hashes and cannot sign in until email
ownership is verified. Short-lived access JWTs reference a server-side session;
rotating refresh tokens are stored only as hashes. Web refresh tokens are
HttpOnly cookies; native refresh tokens use SecureStore. Password-reset and
verification tokens are one-time, time-limited, and stored as hashes.

Organization routes enforce membership in the API. Owners create organizations
and manage membership; administrators may update profiles; members and viewers
can read member-scoped profiles. The owner role cannot be assigned or removed
through member-management routes. Only existing, verified accounts may be
added; email invitations and ownership transfer are deferred.

## Business network

Organizations are private in discovery until an owner opts in. Directory
results expose only the organization name, industry, and website. Owners and
admins manage connection requests; the recipient must accept before a
connection is active. The requester selects a shared relationship label.
Announcements are plain text and scoped to one accepted connection, while
network activity is visible only to members of the organizations involved.

## Offline direction

The server remains authoritative for shared records and financial operations.
Local persistence and queued mutations will be evaluated separately for web,
desktop, and mobile. Until conflict handling, encryption, retry, and
idempotency are implemented, no offline write path should claim successful
server processing.

## Current API surface

- `GET /api/health/live`: process liveness.
- `GET /api/health/ready`: PostgreSQL readiness (`503 Service Unavailable`
  when the database cannot be reached).
- `/api/docs`: generated OpenAPI documentation.
- `/api/auth/*`: registration, email verification, login, refresh, logout,
  current account, and password recovery.
- `/api/organizations/*`: membership-scoped organization profiles and member
  management.
- `/api/network/*`: opt-in discovery, connection lifecycle, and scoped
  activity/announcements.
- `/api/documents/*`: versioned canonical business documents, draft authoring,
  connection-scoped delivery, acknowledgements, and event history.

Integrations, messaging, and transaction automation endpoints do not exist yet.
