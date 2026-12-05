import { normalizeSchoolCode } from '../../db/schema-names.js';
import { type Db } from '../../db/tenant.js';

export interface SchoolRow {
  school_id: string;
  code: string;
  name: string;
  status: string;
}

/** The school of a code, whatever the case it was typed in: codes are stored in lower case. */
export async function findSchoolByCode(db: Db, code: string): Promise<SchoolRow | undefined> {
  const result = await db.query<SchoolRow>(
    'SELECT school_id, code, name, status FROM schools WHERE code = $1',
    [normalizeSchoolCode(code)],
  );
  return result.rows[0];
}

export async function listSchools(db: Db): Promise<SchoolRow[]> {
  const result = await db.query<SchoolRow>(
    'SELECT school_id, code, name, status FROM schools ORDER BY code',
  );
  return result.rows;
}

export interface SchoolRecord {
  schoolId: string;
  code: string;
  name: string;
  status: string;
  countryCode: string;
  timezone: string;
  currencyCode: string;
  defaultTheme: string;
  enabledModules: string[];
  expenseEditEnabled: boolean;
  isActive: boolean;
}

export async function findSchoolById(db: Db, schoolId: string): Promise<SchoolRecord | null> {
  const result = await db.query<{
    school_id: string;
    code: string;
    name: string;
    status: string;
    country_code: string;
    timezone: string;
    currency_code: string;
    default_theme: string;
    enabled_modules: string[];
    expense_edit_enabled: boolean;
    is_active: boolean;
  }>(
    `SELECT school_id, code, name, status, country_code, timezone, currency_code, default_theme,
            enabled_modules, expense_edit_enabled, is_active
       FROM schools WHERE school_id = $1`,
    [schoolId],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    schoolId: row.school_id,
    code: row.code,
    name: row.name,
    status: row.status,
    countryCode: row.country_code,
    timezone: row.timezone,
    currencyCode: row.currency_code,
    defaultTheme: row.default_theme,
    enabledModules: row.enabled_modules,
    expenseEditEnabled: row.expense_edit_enabled,
    isActive: row.is_active,
  };
}
