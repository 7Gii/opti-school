import { record } from '../../common/audit/audit.js';
import { type Actor } from '../../common/auth/authorize.js';
import { type SchoolContext } from '../../common/auth/school-context.js';
import { AppError, notFound } from '../../common/errors/app-error.js';
import { isUniqueViolation } from '../../common/errors/pg.js';
import { type Db, withTenant } from '../../db/tenant.js';

export type YearStatus = 'PLANNED' | 'OPEN' | 'CLOSED';

export interface SchoolYear {
  schoolYearId: string;
  label: string;
  startsOn: string;
  endsOn: string;
  status: YearStatus;
  closeReason: string | null;
  classCount: number;
}

interface Row {
  school_year_id: string;
  label: string;
  starts_on: string;
  ends_on: string;
  status: YearStatus;
  close_reason: string | null;
  class_count: number;
}

const SELECT = `SELECT y.school_year_id, y.label, y.starts_on, y.ends_on, y.status, y.close_reason,
    (SELECT count(*)::int FROM classes c WHERE c.school_year_id = y.school_year_id AND c.is_active)
      AS class_count
  FROM school_years y`;

const toYear = (row: Row): SchoolYear => ({
  schoolYearId: row.school_year_id,
  label: row.label,
  startsOn: row.starts_on,
  endsOn: row.ends_on,
  status: row.status,
  closeReason: row.close_reason,
  classCount: row.class_count,
});

async function findYear(db: Db, schoolYearId: string): Promise<SchoolYear> {
  const result = await db.query<Row>(`${SELECT} WHERE y.school_year_id = $1`, [schoolYearId]);
  if (!result.rows[0]) throw notFound();
  return toYear(result.rows[0]);
}

/** School years, the most recent first; the open one is the default of every screen (US-02). */
export const listYears = (school: SchoolContext): Promise<SchoolYear[]> =>
  withTenant(school, async (db) =>
    (await db.query<Row>(`${SELECT} ORDER BY y.starts_on DESC`)).rows.map(toYear),
  );

export async function createYear(
  school: SchoolContext,
  actor: Actor,
  input: { label: string; startsOn: string; endsOn: string },
  correlationId: string,
): Promise<SchoolYear> {
  if (input.endsOn <= input.startsOn)
    throw new AppError('SCHOOL_YEAR_DATES_INVALID', 400, 'The year must end after it starts');
  try {
    return await withTenant(school, async (db) => {
      const created = await db.query<{ school_year_id: string }>(
        `INSERT INTO school_years (label, starts_on, ends_on, created_by, updated_by)
         VALUES ($1, $2, $3, $4, $4) RETURNING school_year_id`,
        [input.label.trim(), input.startsOn, input.endsOn, actor.userId],
      );
      const year = await findYear(db, created.rows[0]?.school_year_id ?? '');
      await record(db, {
        action: 'CREATE',
        entity: 'school_years',
        entityId: year.schoolYearId,
        actorId: actor.userId,
        actorKind: 'SCHOOL_USER',
        dataClass: 'D1_OPERATIONAL',
        description: 'School year created',
        afterState: { label: year.label, startsOn: year.startsOn, endsOn: year.endsOn },
        correlationId,
      });
      return year;
    });
  } catch (error) {
    if (isUniqueViolation(error))
      throw new AppError('SCHOOL_YEAR_EXISTS', 409, 'A school year has this label');
    throw error;
  }
}

/**
 * State machine of a school year: PLANNED to OPEN while no other year is open, OPEN to CLOSED
 * with a reason. A closed year is read-only and never reopens.
 */
export function changeYearStatus(
  school: SchoolContext,
  actor: Actor,
  schoolYearId: string,
  change: { to: 'OPEN' } | { to: 'CLOSED'; reason: string },
  correlationId: string,
): Promise<SchoolYear> {
  return withTenant(school, (db) =>
    applyYearStatus(db, actor, schoolYearId, change, correlationId),
  );
}

/** Locks the years of the school: every transition and the closing check take this lock. */
export async function lockYears(db: Db): Promise<void> {
  await db.query('SELECT 1 FROM school_years ORDER BY school_year_id FOR UPDATE');
}

/** The transition itself, inside the transaction of its caller. */
export async function applyYearStatus(
  db: Db,
  actor: Actor,
  schoolYearId: string,
  change: { to: 'OPEN' } | { to: 'CLOSED'; reason: string },
  correlationId: string,
): Promise<SchoolYear> {
  // Every transition of the school takes the same lock, so two years never open together.
  await lockYears(db);
  const before = await findYear(db, schoolYearId);
  const expected = change.to === 'OPEN' ? 'PLANNED' : 'OPEN';
  if (before.status !== expected)
    throw new AppError('TRANSITION_NOT_ALLOWED', 409, 'Transition not allowed');
  if (change.to === 'OPEN') {
    const open = await db.query("SELECT 1 FROM school_years WHERE status = 'OPEN'");
    if (open.rowCount)
      throw new AppError('SCHOOL_YEAR_ALREADY_OPEN', 409, 'Another school year is open');
    await db.query(
      `UPDATE school_years SET status = 'OPEN', opened_at = now(), updated_at = now(),
              updated_by = $2 WHERE school_year_id = $1`,
      [schoolYearId, actor.userId],
    );
  } else {
    await db.query(
      `UPDATE school_years SET status = 'CLOSED', closed_at = now(), close_reason = $3,
              updated_at = now(), updated_by = $2 WHERE school_year_id = $1`,
      [schoolYearId, actor.userId, change.reason],
    );
  }
  await record(db, {
    action: 'STATUS_CHANGE',
    entity: 'school_years',
    entityId: schoolYearId,
    actorId: actor.userId,
    actorKind: 'SCHOOL_USER',
    dataClass: 'D1_OPERATIONAL',
    description: change.to === 'OPEN' ? 'School year opened' : 'School year closed',
    reason: change.to === 'CLOSED' ? change.reason : null,
    beforeState: { status: before.status },
    afterState: { status: change.to },
    correlationId,
  });
  return findYear(db, schoolYearId);
}

/** Refuses a write in a year that is closed (US-02: a closed year is read-only). */
export async function assertYearWritable(db: Db, schoolYearId: string): Promise<void> {
  const year = await db.query<{ status: YearStatus }>(
    'SELECT status FROM school_years WHERE school_year_id = $1 FOR SHARE',
    [schoolYearId],
  );
  if (!year.rows[0]) throw new AppError('SCHOOL_YEAR_UNKNOWN', 400, 'Unknown school year');
  if (year.rows[0].status === 'CLOSED')
    throw new AppError('SCHOOL_YEAR_CLOSED', 409, 'The school year is closed');
}

/**
 * The year a pay or a justification counts in must be the open one: its HR rules apply, never
 * those of a year planned or closed that a client would pick.
 */
export async function assertYearOpen(db: Db, schoolYearId: string): Promise<void> {
  const year = await db.query<{ status: YearStatus }>(
    'SELECT status FROM school_years WHERE school_year_id = $1 FOR SHARE',
    [schoolYearId],
  );
  if (!year.rows[0]) throw new AppError('SCHOOL_YEAR_UNKNOWN', 400, 'Unknown school year');
  if (year.rows[0].status === 'CLOSED')
    throw new AppError('SCHOOL_YEAR_CLOSED', 409, 'The school year is closed');
  if (year.rows[0].status !== 'OPEN')
    throw new AppError('SCHOOL_YEAR_NOT_OPEN', 409, 'The school year is not open');
}
