import type pg from 'pg';

import { getPool } from './pool.js';
import { quoteTenantSchema } from './schema-names.js';

export type Db = pg.PoolClient;

/**
 * Runs fn in one transaction with the given search_path (SET LOCAL: reset by COMMIT or
 * ROLLBACK, so a pooled connection never keeps a school schema). Reserved to db/tenant.ts and
 * the migrator (eslint no-restricted-imports).
 */
export async function inTransaction<T>(
  tenantSchema: string | null,
  fn: (db: Db) => Promise<T>,
): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const path = tenantSchema ? `${quoteTenantSchema(tenantSchema)}, public` : 'public';
    await client.query(`SET LOCAL search_path TO ${path}`);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
