import { record } from '../../common/audit/audit.js';
import { type Actor } from '../../common/auth/authorize.js';
import { type SchoolContext } from '../../common/auth/school-context.js';
import { AppError, notFound } from '../../common/errors/app-error.js';
import { type Db, withTenant } from '../../db/tenant.js';
import { assertNotOwnSheet } from '../staff/staff.service.js';

export interface ScheduleDay {
  /** ISO weekday, 1 = Monday. */
  weekday: number;
  startsAt: string;
  endsAt: string;
}

export interface EmployeeSchedule {
  staffMemberId: string;
  staffNumber: string;
  fullName: string;
  jobTitle: string;
  /** No day of its own: the person follows the hours of the school (US-35). */
  followsSchool: boolean;
  days: ScheduleDay[];
}

interface DayRow {
  staff_member_id: string;
  weekday: number;
  starts_at: string;
  ends_at: string;
}

/** Active schedule days of the people given, by person then weekday. */
export async function schedulesOf(
  db: Db,
  staffMemberIds: readonly string[],
): Promise<Map<string, Map<number, ScheduleDay>>> {
  const schedules = new Map<string, Map<number, ScheduleDay>>();
  if (staffMemberIds.length === 0) return schedules;
  const rows = await db.query<DayRow>(
    `SELECT staff_member_id, weekday, to_char(starts_at, 'HH24:MI') AS starts_at,
            to_char(ends_at, 'HH24:MI') AS ends_at
       FROM staff_schedule_days WHERE is_active AND staff_member_id = ANY($1::uuid[])
      ORDER BY weekday`,
    [staffMemberIds],
  );
  for (const row of rows.rows) {
    const days = schedules.get(row.staff_member_id) ?? new Map<number, ScheduleDay>();
    days.set(row.weekday, { weekday: row.weekday, startsAt: row.starts_at, endsAt: row.ends_at });
    schedules.set(row.staff_member_id, days);
  }
  return schedules;
}

/**
 * Schedules of the employees in service (US-35). Teachers follow the timetable of their
 * classes and are not listed.
 */
export function listSchedules(school: SchoolContext): Promise<EmployeeSchedule[]> {
  return withTenant(school, async (db) => {
    const people = await db.query<{
      staff_member_id: string;
      staff_number: string;
      first_name: string;
      last_name: string;
      job_title: string;
    }>(
      `SELECT staff_member_id, staff_number, first_name, last_name, job_title FROM staff_members
        WHERE kind = 'EMPLOYEE' AND is_active
        ORDER BY lower(last_name), lower(first_name), staff_number`,
    );
    const schedules = await schedulesOf(
      db,
      people.rows.map((person) => person.staff_member_id),
    );
    return people.rows.map((person) => {
      const days = [...(schedules.get(person.staff_member_id)?.values() ?? [])];
      return {
        staffMemberId: person.staff_member_id,
        staffNumber: person.staff_number,
        fullName: `${person.first_name} ${person.last_name}`,
        jobTitle: person.job_title,
        followsSchool: days.length === 0,
        days,
      };
    });
  });
}

/**
 * Sets the schedule of an employee (US-35): the days given, each with its hours. An empty list
 * puts the person back on the hours of the school. A day left out is switched off, never deleted.
 */
export function setSchedule(
  school: SchoolContext,
  actor: Actor,
  staffMemberId: string,
  days: readonly ScheduleDay[],
  correlationId: string,
): Promise<EmployeeSchedule> {
  if (new Set(days.map((day) => day.weekday)).size !== days.length)
    throw new AppError('VALIDATION_FAILED', 400, 'A weekday appears twice');
  for (const day of days)
    if (day.endsAt <= day.startsAt)
      throw new AppError('STAFF_SCHEDULE_HOURS', 400, 'A day ends before it starts');
  return withTenant(school, async (db) => {
    const found = await db.query<{ kind: string; is_active: boolean }>(
      'SELECT kind, is_active FROM staff_members WHERE staff_member_id = $1 FOR UPDATE',
      [staffMemberId],
    );
    const member = found.rows[0];
    if (!member) throw notFound();
    if (member.kind === 'TEACHER')
      throw new AppError(
        'STAFF_SCHEDULE_TEACHER',
        409,
        'A teacher follows the timetable of the classes',
      );
    if (!member.is_active)
      throw new AppError('STAFF_INACTIVE', 409, 'This person is no longer on the staff');
    await assertNotOwnSheet(db, staffMemberId, actor);
    const before = [
      ...((await schedulesOf(db, [staffMemberId])).get(staffMemberId)?.values() ?? []),
    ];
    for (const day of days)
      await db.query(
        `INSERT INTO staff_schedule_days (staff_member_id, weekday, starts_at, ends_at, created_by,
                                          updated_by)
         VALUES ($1, $2, $3, $4, $5, $5)
         ON CONFLICT (staff_member_id, weekday) DO UPDATE
            SET starts_at = EXCLUDED.starts_at, ends_at = EXCLUDED.ends_at, is_active = TRUE,
                updated_at = now(), updated_by = EXCLUDED.updated_by`,
        [staffMemberId, day.weekday, day.startsAt, day.endsAt, actor.userId],
      );
    await db.query(
      `UPDATE staff_schedule_days SET is_active = FALSE, updated_at = now(), updated_by = $3
        WHERE staff_member_id = $1 AND is_active AND NOT (weekday = ANY($2::smallint[]))`,
      [staffMemberId, days.map((day) => day.weekday), actor.userId],
    );
    const after = [
      ...((await schedulesOf(db, [staffMemberId])).get(staffMemberId)?.values() ?? []),
    ];
    // Weekdays and hours only: nothing that names the person.
    await record(db, {
      action: 'UPDATE',
      entity: 'staff_schedule_days',
      entityId: staffMemberId,
      actorId: actor.userId,
      actorKind: 'SCHOOL_USER',
      dataClass: 'D1_OPERATIONAL',
      description: after.length
        ? 'Working schedule set'
        : 'Working schedule back to the school hours',
      beforeState: { days: before },
      afterState: { days: after },
      correlationId,
    });
    const person = await db.query<{
      staff_number: string;
      first_name: string;
      last_name: string;
      job_title: string;
    }>(
      'SELECT staff_number, first_name, last_name, job_title FROM staff_members WHERE staff_member_id = $1',
      [staffMemberId],
    );
    const row = person.rows[0];
    if (!row) throw notFound();
    return {
      staffMemberId,
      staffNumber: row.staff_number,
      fullName: `${row.first_name} ${row.last_name}`,
      jobTitle: row.job_title,
      followsSchool: after.length === 0,
      days: after,
    };
  });
}
