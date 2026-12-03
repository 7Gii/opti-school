import pg from 'pg';

import { env } from '../config/env.js';

// NUMERIC (amounts) stays a string: never a JavaScript number in a money computation
// (rules.md section 16). DATE stays the civil date string, never shifted by a time zone.
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);

let pool: pg.Pool | undefined;

export function getPool(): pg.Pool {
  pool ??= new pg.Pool({ connectionString: env().DATABASE_URL, max: env().DATABASE_POOL_MAX });
  return pool;
}

export async function closePool(): Promise<void> {
  if (pool) {
    const closing = pool;
    pool = undefined;
    await closing.end();
  }
}
