const { readFile } = require("node:fs/promises");
const { resolve } = require("node:path");
const { Pool } = require("pg");

const migrations = [
  {
    id: "001_identity_organizations",
    path: resolve(
      __dirname,
      "../../../infrastructure/migrations/001_identity_organizations.sql",
    ),
  },
  {
    id: "002_business_network",
    path: resolve(
      __dirname,
      "../../../infrastructure/migrations/002_business_network.sql",
    ),
  },
  {
    id: "003_document_exchange",
    path: resolve(
      __dirname,
      "../../../infrastructure/migrations/003_document_exchange.sql",
    ),
  },
];

async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL must be set before running migrations.");
  }

  const pool = new Pool({ connectionString });
  const client = await pool.connect();

  try {
    await client.query("SELECT pg_advisory_lock($1)", [1129083982]);
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    for (const migration of migrations) {
      const alreadyApplied = await client.query(
        "SELECT 1 FROM schema_migrations WHERE id = $1",
        [migration.id],
      );
      if (alreadyApplied.rowCount) {
        console.log(`Migration ${migration.id} is already applied.`);
        continue;
      }

      const sql = await readFile(migration.path, "utf8");
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query("INSERT INTO schema_migrations (id) VALUES ($1)", [
          migration.id,
        ]);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }

      console.log(`Applied migration ${migration.id}.`);
    }
  } finally {
    try {
      await client.query("SELECT pg_advisory_unlock($1)", [1129083982]);
    } finally {
      client.release();
      await pool.end();
    }
  }
}

main().catch((error) => {
  console.error("Database migration failed.", error);
  process.exitCode = 1;
});
