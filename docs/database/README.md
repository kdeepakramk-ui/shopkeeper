# Database conventions

PostgreSQL is the source of truth for shared platform records. Migration 001
creates users, organizations, organization memberships, revocable sessions,
and one-time email-verification/password-reset tokens. Migration 002 adds
opt-in discovery, organization connections, and connection-scoped activity.
Migration 003 adds versioned canonical business documents (`documents`),
`document_items`, `document_attachments` metadata, `document_events`, and
`document_idempotency_keys`.

Apply the current migration after PostgreSQL is available and `DATABASE_URL`
is configured:

```powershell
pnpm --filter @shop-keeper/server db:migrate
```

The migration runner uses a PostgreSQL advisory lock and a `schema_migrations`
ledger. Schema changes must remain reviewed and versioned. Use foreign keys,
constraints, indexes, transactions, and tenant-scoped access patterns. Do not
use ORM schema synchronization in production. Keep external-system metadata
in JSONB only where it is genuinely provider-specific and preserve its
provenance.
