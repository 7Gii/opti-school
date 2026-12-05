import { type SchoolContext } from '../../common/auth/school-context.js';
import { withTenant } from '../../db/tenant.js';
import { countSchoolIndicators } from './indicators.repository.js';

export interface SchoolIndicators {
  accounts: { active: number; invited: number };
  /** Members of the staff; null when the school has not switched the STAFF module on. */
  staffCount: number | null;
  sectionCount: number;
  yearCount: number;
}

/**
 * Indicators of the school shown on the home page even before its first school year (decision
 * of 05/12/2026): its team, its staff and its sections. Aggregates only (D4_AGGREGATED).
 */
export async function getSchoolIndicators(school: SchoolContext): Promise<SchoolIndicators> {
  const row = await withTenant(school, (db) => countSchoolIndicators(db));
  return {
    accounts: { active: row.active_accounts, invited: row.invited_accounts },
    staffCount: school.enabledModules.includes('STAFF') ? row.staff_count : null,
    sectionCount: row.section_count,
    yearCount: row.year_count,
  };
}
