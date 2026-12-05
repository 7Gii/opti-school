import { type Db } from '../../db/tenant.js';

export interface IndicatorRow {
  active_accounts: number;
  invited_accounts: number;
  staff_count: number;
  section_count: number;
  year_count: number;
}

/** Counts of the school that do not depend on a school year; no row is named. */
export async function countSchoolIndicators(db: Db): Promise<IndicatorRow> {
  const result = await db.query<IndicatorRow>(
    `SELECT
       (SELECT count(*) FROM users WHERE is_active AND status = 'ACTIVE')::int AS active_accounts,
       (SELECT count(*) FROM users WHERE is_active AND status = 'INVITED')::int AS invited_accounts,
       (SELECT count(*) FROM staff_members WHERE is_active)::int AS staff_count,
       (SELECT count(*) FROM sections WHERE is_active)::int AS section_count,
       (SELECT count(*) FROM school_years)::int AS year_count`,
  );
  const [row] = result.rows;
  if (!row) throw new Error('Indicator query returned no row');
  return row;
}
