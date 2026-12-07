# Database foundation

PostgreSQL is the authoritative store for shared Shop Keeper data. Phase 2
adds identity, organization, membership, and session tables in the initial
versioned migration.

Add versioned migrations under `infrastructure/migrations/` before
introducing additional persistent business records. Do not enable ORM schema
synchronization in deployed environments. Tenant isolation, access policies,
constraints, indexes, backups, and migration rollback procedures must be
specified before storing customer or financial data.

The local database can be started with:

```powershell
docker compose -f infrastructure/docker/compose.yaml up -d postgres
```
