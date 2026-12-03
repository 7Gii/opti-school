import { recordPlatform } from '../../common/audit/audit.js';
import { forgetSchool, loadSchool } from '../../common/auth/school-context.js';
import { AppError } from '../../common/errors/app-error.js';
import { tenantSchemaFor } from '../../db/schema-names.js';
import { withPublic, withTenant } from '../../db/tenant.js';
import { storageUsage } from '../files/file.service.js';
import { findCountry } from '../registration/countries.js';
import { provisionSchool } from '../schools/provisioning.service.js';
import { createUser, sendInvitation } from '../users/user.service.js';

export type SchoolStatus = 'PROVISIONING' | 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED';

export interface SchoolSummary {
  schoolId: string;
  code: string;
  name: string;
  countryCode: string;
  status: SchoolStatus;
  registeredVia: 'ATLAS' | 'SELF_REGISTRATION' | 'SEED';
  createdAt: string;
  lastActivityAt: string | null;
}

interface SchoolRow {
  school_id: string;
  code: string;
  name: string;
  country_code: string;
  status: SchoolStatus;
  registered_via: SchoolSummary['registeredVia'];
  created_at: Date;
  timezone: string;
  currency_code: string;
  default_theme: string;
  enabled_modules: string[];
  expense_edit_enabled: boolean;
}

const COLUMNS = `school_id, code, name, country_code, status, registered_via, created_at, timezone,
  currency_code, default_theme, enabled_modules, expense_edit_enabled`;

/** Last sign-in of any account of the school; null for a school still being provisioned. */
async function lastActivity(row: SchoolRow): Promise<string | null> {
  if (row.status === 'PROVISIONING') return null;
  return withTenant({ schema: tenantSchemaFor(row.code) }, async (db) => {
    const result = await db.query<{ last: Date | null }>(
      'SELECT max(last_login_at) AS last FROM users',
    );
    return result.rows[0]?.last?.toISOString() ?? null;
  });
}

const summaryOf = async (row: SchoolRow): Promise<SchoolSummary> => ({
  schoolId: row.school_id,
  code: row.code,
  name: row.name,
  countryCode: row.country_code,
  status: row.status,
  registeredVia: row.registered_via,
  createdAt: row.created_at.toISOString(),
  lastActivityAt: await lastActivity(row),
});

export interface Dashboard {
  counts: Record<SchoolStatus, number>;
  schools: SchoolSummary[];
}

/** Dashboard of Atlas (US-56): one line per school, with search and status filter. */
export async function listSchoolsForAtlas(filter: {
  search?: string;
  status?: SchoolStatus;
}): Promise<Dashboard> {
  const { rows, counts } = await withPublic(async (db) => {
    const found = await db.query<SchoolRow>(
      `SELECT ${COLUMNS} FROM schools
        WHERE is_active
          AND ($1::text IS NULL OR status = $1)
          AND ($2::text IS NULL OR name ILIKE '%' || $2 || '%' OR code ILIKE '%' || $2 || '%')
        ORDER BY created_at DESC`,
      [filter.status ?? null, filter.search?.replace(/[%_\\]/g, '\\$&') ?? null],
    );
    const byStatus = await db.query<{ status: SchoolStatus; count: string }>(
      'SELECT status, count(*) AS count FROM schools WHERE is_active GROUP BY status',
    );
    return { rows: found.rows, counts: byStatus.rows };
  });
  const totals: Dashboard['counts'] = { PROVISIONING: 0, ACTIVE: 0, SUSPENDED: 0, ARCHIVED: 0 };
  for (const item of counts) totals[item.status] = Number(item.count);
  const schools = [];
  for (const row of rows) schools.push(await summaryOf(row));
  return { counts: totals, schools };
}

async function findRow(schoolId: string): Promise<SchoolRow> {
  const result = await withPublic((db) =>
    db.query<SchoolRow>(`SELECT ${COLUMNS} FROM schools WHERE school_id = $1 AND is_active`, [
      schoolId,
    ]),
  );
  const row = result.rows[0];
  if (!row) throw new AppError('NOT_FOUND', 404);
  return row;
}

export interface SchoolDetails extends SchoolSummary {
  timezone: string;
  currencyCode: string;
  defaultTheme: string;
  enabledModules: string[];
  expenseEditEnabled: boolean;
  /** Null while the school is being provisioned: its schema may not exist yet. */
  usage: { accounts: number; usedBytes: number; fileCount: number; migrations: number } | null;
  messageCredit: { balance: number; currencyCode: string };
}

/** Detailed sheet of a school (US-56). Students, classes and payments join it with their lots. */
export async function getSchoolDetails(schoolId: string): Promise<SchoolDetails> {
  const row = await findRow(schoolId);
  const schema = tenantSchemaFor(row.code);
  const usage =
    row.status === 'PROVISIONING'
      ? null
      : {
          ...(await withTenant({ schema }, async (db) => {
            const counts = await db.query<{ accounts: string; migrations: string }>(
              `SELECT (SELECT count(*) FROM users WHERE is_active) AS accounts,
                      (SELECT count(*) FROM schema_migrations) AS migrations`,
            );
            return {
              accounts: Number(counts.rows[0]?.accounts ?? 0),
              migrations: Number(counts.rows[0]?.migrations ?? 0),
            };
          })),
          ...(await storageUsage({ schema })),
        };
  const credit = await withPublic((db) =>
    db.query<{ balance: string }>(
      'SELECT COALESCE(sum(amount), 0) AS balance FROM message_credit_ledger WHERE school_id = $1',
      [schoolId],
    ),
  );
  return {
    ...(await summaryOf(row)),
    timezone: row.timezone,
    currencyCode: row.currency_code,
    defaultTheme: row.default_theme,
    enabledModules: row.enabled_modules,
    expenseEditEnabled: row.expense_edit_enabled,
    usage,
    messageCredit: {
      balance: Number(credit.rows[0]?.balance ?? 0),
      currencyCode: row.currency_code,
    },
  };
}

export interface NewSchool {
  code: string;
  name: string;
  countryCode: string;
  enabledModules: string[];
  director: { firstName: string; lastName: string; email: string };
}

/**
 * Opens a school from Atlas (US-43): provisioning, then its first director, invited by a
 * one-time link. The school is ready without any technical step.
 */
export async function openSchool(
  input: NewSchool,
  operator: { userId: string; correlationId: string },
): Promise<SchoolDetails> {
  const country = findCountry(input.countryCode);
  if (!country) throw new AppError('COUNTRY_UNKNOWN', 400, 'Unknown country');
  const school = await provisionSchool(
    {
      code: input.code,
      name: input.name,
      countryCode: country.code,
      timezone: country.timezone,
      currencyCode: country.currencyCode,
      enabledModules: input.enabledModules,
      registeredVia: 'ATLAS',
    },
    { actorId: operator.userId, actorKind: 'PLATFORM_USER', correlationId: operator.correlationId },
  );
  const context = await loadSchool(school.schoolId);
  if (!context) throw new AppError('NOT_FOUND', 404);
  const director = await createUser(
    context,
    { ...input.director, roles: ['DIRECTOR'] },
    // The operator is no account of the school: the tenant log names the system.
    {
      actorId: operator.userId,
      actorKind: 'SYSTEM',
      status: 'INVITED',
      correlationId: operator.correlationId,
    },
  );
  await sendInvitation(context, director);
  return getSchoolDetails(school.schoolId);
}

/**
 * Suspends or reopens a school, or switches its modules (US-44, US-56). A core module cannot
 * be switched off. The change reaches the sessions of the school at once.
 */
export async function updateSchool(
  schoolId: string,
  change: {
    status?: 'ACTIVE' | 'SUSPENDED';
    enabledModules?: string[];
    expenseEditEnabled?: boolean;
    reason?: string;
  },
  operator: { userId: string; correlationId: string },
): Promise<SchoolDetails> {
  const before = await findRow(schoolId);
  if (before.status === 'PROVISIONING' || before.status === 'ARCHIVED')
    throw new AppError('SCHOOL_STATE_CONFLICT', 409, 'The school cannot be changed in this state');
  if (change.status && change.status !== before.status && !change.reason)
    throw new AppError('REASON_REQUIRED', 400, 'A reason is required to change the status');

  await withPublic(async (db) => {
    let modules = before.enabled_modules;
    if (change.enabledModules) {
      const catalogue = await db.query<{ module_code: string; is_core: boolean }>(
        'SELECT module_code, is_core FROM module_catalog WHERE is_active ORDER BY sort_order',
      );
      const known = new Set(catalogue.rows.map((item) => item.module_code));
      const unknown = change.enabledModules.filter((code) => !known.has(code));
      if (unknown.length > 0)
        throw new AppError('MODULE_UNKNOWN', 400, 'Unknown module', { modules: unknown });
      const wanted = new Set(change.enabledModules);
      modules = catalogue.rows
        .filter((item) => item.is_core || wanted.has(item.module_code))
        .map((item) => item.module_code);
    }
    const status = change.status ?? before.status;
    const expenseEdit = change.expenseEditEnabled ?? before.expense_edit_enabled;
    await db.query(
      `UPDATE schools SET status = $2, enabled_modules = $3, expense_edit_enabled = $5,
              updated_at = now(), updated_by = $4
        WHERE school_id = $1`,
      [schoolId, status, modules, operator.userId, expenseEdit],
    );
    if (expenseEdit !== before.expense_edit_enabled)
      await recordPlatform(db, {
        action: 'CONFIG_PUBLISH',
        entity: 'school',
        entityId: schoolId,
        schoolId,
        actorId: operator.userId,
        actorKind: 'PLATFORM_USER',
        dataClass: 'D1_OPERATIONAL',
        description: `Editing of pending expenses ${expenseEdit ? 'allowed' : 'forbidden'} for school ${before.code}`,
        reason: change.reason,
        beforeState: { expenseEditEnabled: before.expense_edit_enabled },
        afterState: { expenseEditEnabled: expenseEdit },
        correlationId: operator.correlationId,
      });
    if (status !== before.status)
      await recordPlatform(db, {
        action: 'STATUS_CHANGE',
        entity: 'school',
        entityId: schoolId,
        schoolId,
        actorId: operator.userId,
        actorKind: 'PLATFORM_USER',
        dataClass: 'D1_OPERATIONAL',
        description: `School ${before.code} ${status === 'SUSPENDED' ? 'suspended' : 'reopened'}`,
        reason: change.reason,
        beforeState: { status: before.status },
        afterState: { status },
        correlationId: operator.correlationId,
      });
    if (change.enabledModules)
      await recordPlatform(db, {
        action: 'CONFIG_PUBLISH',
        entity: 'school',
        entityId: schoolId,
        schoolId,
        actorId: operator.userId,
        actorKind: 'PLATFORM_USER',
        dataClass: 'D1_OPERATIONAL',
        description: `Modules of school ${before.code} changed`,
        reason: change.reason,
        beforeState: { modules: before.enabled_modules },
        afterState: { modules },
        correlationId: operator.correlationId,
      });
  });
  await forgetSchool(schoolId);
  return getSchoolDetails(schoolId);
}

export interface CatalogueModule {
  code: string;
  nameFr: string;
  nameEn: string;
  isCore: boolean;
}

export function listModules(): Promise<CatalogueModule[]> {
  return withPublic(async (db) => {
    const result = await db.query<{
      module_code: string;
      name_fr: string;
      name_en: string;
      is_core: boolean;
    }>(
      'SELECT module_code, name_fr, name_en, is_core FROM module_catalog WHERE is_active ORDER BY sort_order',
    );
    return result.rows.map((row) => ({
      code: row.module_code,
      nameFr: row.name_fr,
      nameEn: row.name_en,
      isCore: row.is_core,
    }));
  });
}

export interface CatalogueTheme {
  code: string;
  nameFr: string;
  nameEn: string;
  isActive: boolean;
}

export function listThemes(): Promise<CatalogueTheme[]> {
  return withPublic(async (db) => {
    const result = await db.query<{
      theme_code: string;
      name_fr: string;
      name_en: string;
      is_active: boolean;
    }>('SELECT theme_code, name_fr, name_en, is_active FROM themes ORDER BY sort_order');
    return result.rows.map((row) => ({
      code: row.theme_code,
      nameFr: row.name_fr,
      nameEn: row.name_en,
      isActive: row.is_active,
    }));
  });
}

/** Offers or withdraws a theme of the catalogue; the default theme always stays offered. */
export async function setThemeActive(
  themeCode: string,
  isActive: boolean,
  defaultTheme: string,
  operator: { userId: string; correlationId: string },
): Promise<CatalogueTheme[]> {
  if (!isActive && themeCode === defaultTheme)
    throw new AppError('THEME_DEFAULT_REQUIRED', 409, 'The default theme cannot be withdrawn');
  await withPublic(async (db) => {
    const updated = await db.query(
      `UPDATE themes SET is_active = $2, updated_at = now(), updated_by = $3
        WHERE theme_code = $1 AND is_active <> $2`,
      [themeCode, isActive, operator.userId],
    );
    if (updated.rowCount === 0) {
      const exists = await db.query('SELECT 1 FROM themes WHERE theme_code = $1', [themeCode]);
      if (exists.rowCount === 0) throw new AppError('NOT_FOUND', 404);
      return;
    }
    await recordPlatform(db, {
      action: 'CONFIG_PUBLISH',
      entity: 'themes',
      entityId: themeCode,
      actorId: operator.userId,
      actorKind: 'PLATFORM_USER',
      dataClass: 'D0_PUBLIC',
      description: `Theme ${themeCode} ${isActive ? 'offered' : 'withdrawn'}`,
      beforeState: { isActive: !isActive },
      afterState: { isActive },
      correlationId: operator.correlationId,
    });
  });
  return listThemes();
}
