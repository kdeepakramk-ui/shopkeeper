# Migrations

Add ordered SQL schema migrations here. Apply them with
`pnpm --filter @shop-keeper/server db:migrate`; the runner tracks applied IDs
in `schema_migrations` and takes a PostgreSQL advisory lock. Backups and a
tested restore procedure are still required before deploying migrations in
production.
