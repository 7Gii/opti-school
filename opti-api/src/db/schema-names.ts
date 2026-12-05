/**
 * School code: a lower case letter first, then lower case letters, digits or underscores
 * (decision of 05/12/2026). The schema of the school bears it as it is.
 */
export const SCHOOL_CODE_PATTERN = /^[a-z][a-z0-9_]{2,19}$/;

/** What a person or a header gives as a school code, in the form it is stored. */
export const normalizeSchoolCode = (raw: string): string => raw.trim().toLowerCase();

const TENANT_SCHEMA_PATTERN = /^tenant_[a-z][a-z0-9_]{2,19}$/;

export function isValidSchoolCode(code: string): boolean {
  return SCHOOL_CODE_PATTERN.test(code);
}

/** Schema of a school: tenant_<code> (USR section 7). */
export function tenantSchemaFor(code: string): string {
  if (!isValidSchoolCode(code)) throw new Error(`Invalid school code: ${code}`);
  return `tenant_${code}`;
}

/**
 * Quotes a tenant schema name for SQL after checking its shape: the only place where a schema
 * name enters a statement, so that no value from a request can ever reach it unchecked.
 */
export function quoteTenantSchema(schema: string): string {
  if (!TENANT_SCHEMA_PATTERN.test(schema)) throw new Error(`Invalid tenant schema: ${schema}`);
  return `"${schema}"`;
}
