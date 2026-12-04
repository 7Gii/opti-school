import { tenantSchemaFor } from '../../db/schema-names.js';
import { type TenantContext, withPublic } from '../../db/tenant.js';
import { findSchoolById } from '../../modules/schools/school.repository.js';
import { findCountry } from '../countries.js';
import { redis } from '../redis.js';

export interface SchoolContext extends TenantContext {
  name: string;
  status: string;
  /** ISO 3166-1 alpha-2 country of the school. */
  countryCode: string;
  /** Calling code given to a phone number typed without its prefix; null outside the catalogue. */
  callingCode: string | null;
  timezone: string;
  /** ISO 4217 currency of every amount of the school (rules.md section 16). */
  currencyCode: string;
  defaultTheme: string;
  enabledModules: string[];
  /** Whether a pending expense may be corrected (US-27); decided in Atlas. */
  expenseEditEnabled: boolean;
}

const CACHE_SECONDS = 60;
// v2: the context carries the country of the school; a v1 entry left by the previous version of
// the API is never read as one.
const key = (schoolId: string): string => `opti:school:v2:${schoolId}`;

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
    countryCode: school.countryCode,
    callingCode: findCountry(school.countryCode)?.callingCode ?? null,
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
