import { tenantSchemaFor } from '../../db/schema-names.js';
import { type TenantContext, withPublic } from '../../db/tenant.js';
import { findSchoolById } from '../../modules/schools/school.repository.js';
import { redis } from '../redis.js';

export interface SchoolContext extends TenantContext {
  name: string;
  status: string;
  timezone: string;
  /** ISO 4217 currency of every amount of the school (rules.md section 16). */
  currencyCode: string;
  defaultTheme: string;
  enabledModules: string[];
  /** Whether a pending expense may be corrected (US-27); decided in Atlas. */
  expenseEditEnabled: boolean;
}

const CACHE_SECONDS = 60;
const key = (schoolId: string): string => `opti:school:${schoolId}`;

/**
 * School of a session, read from public.schools and cached 60 s: a suspension or a module
 * switched off in Atlas reaches every request within the minute, or at once with forgetSchool.
 */
export async function loadSchool(schoolId: string): Promise<SchoolContext | null> {
  const cached = await redis().get(key(schoolId));
  if (cached) return JSON.parse(cached) as SchoolContext;
  const school = await withPublic((db) => findSchoolById(db, schoolId));
  if (!school || !school.isActive) return null;
  const context: SchoolContext = {
    schoolId: school.schoolId,
    code: school.code,
    schema: tenantSchemaFor(school.code),
    name: school.name,
    status: school.status,
    timezone: school.timezone,
    currencyCode: school.currencyCode,
    defaultTheme: school.defaultTheme,
    enabledModules: school.enabledModules,
    expenseEditEnabled: school.expenseEditEnabled,
  };
  await redis().set(key(schoolId), JSON.stringify(context), 'EX', CACHE_SECONDS);
  return context;
}

export async function forgetSchool(schoolId: string): Promise<void> {
  await redis().del(key(schoolId));
}
