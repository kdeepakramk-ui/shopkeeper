# ADR 0002: PostgreSQL is authoritative

- Status: Accepted
- Date: 2026-12-06

## Context

Shop Keeper will exchange business documents and transaction information.
Offline clients and job retries must not become conflicting authorities.

## Decision

Use PostgreSQL as the central source of truth for shared business records.
Clients communicate through the API. Local databases may later cache data and
queue intent, but do not independently authorize or finalize shared financial
transactions.

## Consequences

- The API owns validation, authorization, and authoritative state changes.
- Offline synchronization requires explicit conflict and idempotency design.
- Tenant isolation must be implemented before private business data is served.
