import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { SYSTEM_ACTOR_ID } from '../common/audit/audit.js';
import { type Db, inTransaction } from './connection.js';

// Migrations ship next to dist/ and src/ (the Dockerfile copies the folder).
const MIGRATIONS_DIR = fileURLToPath(new URL('../../migrations/', import.meta.url));
const MIGRATION_FILE = /^\d{4}_[a-z0-9_]+\.sql$/;
// One migrator at a time across API instances (arbitrary constant key).
const MIGRATION_LOCK_KEY = 72_026_1129;

export type MigrationSet = 'public' | 'tenant';

export async function listMigrations(set: MigrationSet): Promise<string[]> {
  const files = await readdir(`${MIGRATIONS_DIR}${set}`);
  return files.filter((file) => MIGRATION_FILE.test(file)).toSorted();
}

const CREATE_SCHEMA_MIGRATIONS = `
  CREATE TABLE IF NOT EXISTS schema_migrations (
    version     VARCHAR(100) PRIMARY KEY,
    applied_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by  UUID NOT NULL,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_by  UUID NOT NULL
  )`;

/** Applies the pending migrations of a set in the current search_path; returns their names. */
async function applySet(db: Db, set: MigrationSet): Promise<string[]> {
  await db.query(CREATE_SCHEMA_MIGRATIONS);
  // Unqualified on purpose: the search_path puts the tenant schema first for the tenant set.
  const done = await db.query<{ version: string }>('SELECT version FROM schema_migrations');
  const applied = new Set(done.rows.map((row) => row.version));
  const pending = (await listMigrations(set)).filter((file) => !applied.has(file));
  for (const file of pending) {
    const sql = await readFile(`${MIGRATIONS_DIR}${set}/${file}`, 'utf8');
    await db.query(sql);
    await db.query(
      'INSERT INTO schema_migrations (version, created_by, updated_by) VALUES ($1, $2, $2)',
      [file, SYSTEM_ACTOR_ID],
    );
  }
  return pending;
}

/** Migrations of schema public, in one transaction. */
export function migratePublic(): Promise<string[]> {
  return inTransaction(null, async (db) => {
    await db.query('SELECT pg_advisory_xact_lock($1)', [MIGRATION_LOCK_KEY]);
    return applySet(db, 'public');
  });
}

/** Creates the schema of a school if needed, then applies the tenant set inside it. */
export function migrateTenant(schema: string): Promise<string[]> {
  return inTransaction(schema, async (db) => {
    await db.query('SELECT pg_advisory_xact_lock($1)', [MIGRATION_LOCK_KEY]);
    // The schema name was checked by quoteTenantSchema in inTransaction.
    await db.query(`CREATE SCHEMA IF NOT EXISTS "${schema}"`);
    return applySet(db, 'tenant');
  });
}

/** Start-up and CLI: public first, then every provisioned school (USR section 7). */
export async function migrateAll(): Promise<{
  public: string[];
  tenants: Record<string, string[]>;
}> {
  const publicApplied = await migratePublic();
  const schools = await inTransaction(null, (db) =>
    db.query<{ code: string }>(
      "SELECT code FROM schools WHERE status IN ('PROVISIONING', 'ACTIVE', 'SUSPENDED') ORDER BY code",
    ),
  );
  const tenants: Record<string, string[]> = {};
  for (const { code } of schools.rows) {
    const schema = `tenant_${code.toLowerCase()}`;
    tenants[schema] = await migrateTenant(schema);
  }
  return { public: publicApplied, tenants };
}
