import { type Db, inTransaction } from './connection.js';

export type { Db } from './connection.js';

/** School resolved for a request from the session (never from a free client value). */
export interface TenantContext {
  schoolId: string;
  code: string;
  schema: string;
}

/** Platform work (schools, Atlas accounts, catalogues, message credit): schema public only. */
export function withPublic<T>(fn: (db: Db) => Promise<T>): Promise<T> {
  return inTransaction(null, fn);
}

/** School work: search_path tenant_<code>, public, in one transaction (rules.md section 5). */
export function withTenant<T>(
  tenant: Pick<TenantContext, 'schema'>,
  fn: (db: Db) => Promise<T>,
): Promise<T> {
  return inTransaction(tenant.schema, fn);
}
