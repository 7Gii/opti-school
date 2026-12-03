import { record } from '../../common/audit/audit.js';
import { type Actor } from '../../common/auth/authorize.js';
import { type SchoolContext } from '../../common/auth/school-context.js';
import { AppError, notFound } from '../../common/errors/app-error.js';
import { type Db, withTenant } from '../../db/tenant.js';
import { queueMessages } from '../messaging/message.service.js';
import { type Channel } from '../messaging/units.js';
import { EXPORT_ROW_LIMIT } from '../structure/class.service.js';
import { assertYearWritable } from '../structure/year.service.js';
import { readableClass, readableClassIds, teaches } from './scope.js';

export const HALF_DAYS = ['MORNING', 'AFTERNOON'] as const;
export type HalfDay = (typeof HALF_DAYS)[number];
export const MARK_STATUSES = ['PRESENT', 'ABSENT', 'LATE'] as const;
export type MarkStatus = (typeof MARK_STATUSES)[number];

export interface MarkLine {
  enrollmentId: string;
  studentId: string;
  studentName: string;
  registrationNumber: string;
  attendanceMarkId: string | null;
  status: MarkStatus | null;
  isExcused: boolean;
  excuseReason: string | null;
}

export interface AttendanceSession {
  attendanceSessionId: string;
  classId: string;
  heldOn: string;
  halfDay: HalfDay;
  lines: MarkLine[];
}

interface SessionRow {
  attendance_session_id: string;
  class_id: string;
  school_year_id: string;
  held_on: string;
  half_day: HalfDay;
}

const SESSION = `SELECT attendance_session_id, class_id, school_year_id,
  to_char(held_on, 'YYYY-MM-DD') AS held_on, half_day FROM attendance_sessions`;

async function readSession(db: Db, row: SessionRow): Promise<AttendanceSession> {
  const lines = await db.query<{
    enrollment_id: string;
    student_id: string;
    student_name: string;
    registration_number: string;
    attendance_mark_id: string | null;
    status: MarkStatus | null;
    is_excused: boolean | null;
    excuse_reason: string | null;
  }>(
    `SELECT e.enrollment_id, st.student_id, st.last_name || ' ' || st.first_name AS student_name,
            st.registration_number, m.attendance_mark_id, m.status, m.is_excused, m.excuse_reason
       FROM enrollments e
       JOIN students st ON st.student_id = e.student_id
       LEFT JOIN attendance_marks m
         ON m.enrollment_id = e.enrollment_id AND m.attendance_session_id = $2
      WHERE e.class_id = $1 AND (e.status = 'ACTIVE' OR m.attendance_mark_id IS NOT NULL)
      ORDER BY lower(st.last_name), lower(st.first_name), st.registration_number`,
    [row.class_id, row.attendance_session_id],
  );
  return {
    attendanceSessionId: row.attendance_session_id,
    classId: row.class_id,
    heldOn: row.held_on,
    halfDay: row.half_day,
    lines: lines.rows.map((line) => ({
      enrollmentId: line.enrollment_id,
      studentId: line.student_id,
      studentName: line.student_name,
      registrationNumber: line.registration_number,
      attendanceMarkId: line.attendance_mark_id,
      status: line.status,
      isExcused: line.is_excused ?? false,
      excuseReason: line.excuse_reason,
    })),
  };
}

/** The roll call belongs to the teachers of the class; the direction may take it too. */
async function assertMayCall(db: Db, actor: Actor, classId: string): Promise<void> {
  if (actor.permissions.has('ATTENDANCE_ENTER') && (await teaches(db, actor, classId))) return;
  if (!actor.permissions.has('ACADEMICS_MANAGE')) throw new AppError('FORBIDDEN', 403);
}

/**
 * Opens the roll call of a class for a half day (US-53), or returns the one already there. The
 * day is a day of the school year, never a day to come.
 */
export function openSession(
  school: SchoolContext,
  actor: Actor,
  input: { classId: string; heldOn: string; halfDay: HalfDay },
  correlationId: string,
): Promise<AttendanceSession> {
  return withTenant(school, async (db) => {
    const target = await readableClass(db, actor, input.classId);
    const existing = await db.query<SessionRow>(
      `${SESSION} WHERE class_id = $1 AND held_on = $2 AND half_day = $3`,
      [input.classId, input.heldOn, input.halfDay],
    );
    if (existing.rows[0]) return readSession(db, existing.rows[0]);
    await assertYearWritable(db, target.schoolYearId);
    await assertMayCall(db, actor, input.classId);
    const day = await db.query<{ is_valid: boolean }>(
      `SELECT $2::date BETWEEN y.starts_on AND y.ends_on
              AND $2::date <= (now() AT TIME ZONE $3)::date AS is_valid
         FROM school_years y WHERE y.school_year_id = $1`,
      [target.schoolYearId, input.heldOn, school.timezone],
    );
    if (!day.rows[0]?.is_valid)
      throw new AppError('ATTENDANCE_DATE_INVALID', 400, 'Day outside the year or in the future');
    const created = await db.query<SessionRow>(
      `INSERT INTO attendance_sessions (school_year_id, class_id, held_on, half_day,
         created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $5)
       ON CONFLICT (class_id, held_on, half_day) DO UPDATE SET updated_at = now()
       RETURNING attendance_session_id, class_id, school_year_id,
                 to_char(held_on, 'YYYY-MM-DD') AS held_on, half_day`,
      [target.schoolYearId, input.classId, input.heldOn, input.halfDay, actor.userId],
    );
    const row = created.rows[0] as SessionRow;
    await record(db, {
      action: 'CREATE',
      entity: 'attendance_sessions',
      entityId: row.attendance_session_id,
      actorId: actor.userId,
      actorKind: 'SCHOOL_USER',
      dataClass: 'D1_OPERATIONAL',
      description: 'Roll call opened',
      afterState: { classId: input.classId, heldOn: input.heldOn, halfDay: input.halfDay },
      correlationId,
    });
    return readSession(db, row);
  });
}

export interface AlertOutcome {
  queued: number;
  /** Why no alert left, when the school asked for them: a code of the messaging. */
  blockedBy: string | null;
}

/**
 * Alerts the main guardian of each student absent today without excuse (US-53), once per
 * mark, when the school switched the alert on. A messaging refusal (credit, rate, sender)
 * never undoes the roll call: it is reported with its code.
 */
async function alertAbsences(
  school: SchoolContext,
  actor: Actor,
  sessionId: string,
  correlationId: string,
): Promise<AlertOutcome> {
  const pending = await withTenant(school, async (db) => {
    const rows = await db.query<{
      attendance_mark_id: string;
      first_name: string;
      phone: string | null;
      held_on: string;
      channel: Channel;
    }>(
      `SELECT m.attendance_mark_id, st.first_name, g.phone_e164 AS phone,
              to_char(s.held_on, 'DD/MM/YYYY') AS held_on, p.absence_alert_channel AS channel
         FROM attendance_marks m
         JOIN attendance_sessions s ON s.attendance_session_id = m.attendance_session_id
         JOIN enrollments e ON e.enrollment_id = m.enrollment_id
         JOIN students st ON st.student_id = e.student_id
         CROSS JOIN school_profile p
         LEFT JOIN student_guardians sg
           ON sg.student_id = st.student_id AND sg.is_primary AND sg.is_active
         LEFT JOIN guardians g ON g.guardian_id = sg.guardian_id AND g.is_active
        WHERE m.attendance_session_id = $1 AND m.status = 'ABSENT' AND NOT m.is_excused
          AND m.alert_sent_at IS NULL AND p.absence_alert_enabled
          AND s.held_on = (now() AT TIME ZONE $2)::date`,
      [sessionId, school.timezone],
    );
    return rows.rows.filter((row) => row.phone);
  });
  const first = pending[0];
  if (!first) return { queued: 0, blockedBy: null };
  try {
    const sent = await queueMessages(
      school,
      actor,
      {
        channel: first.channel,
        templateCode: 'ABSENCE_ALERT',
        recipients: pending.map((row) => ({
          phone: row.phone ?? '',
          variables: { student_first_name: row.first_name, absence_date: row.held_on },
        })),
      },
      correlationId,
    );
    const left = new Set(sent.excluded.map((item) => item.index));
    await withTenant(school, (db) =>
      db.query(
        `UPDATE attendance_marks SET alert_sent_at = now()
          WHERE attendance_mark_id = ANY($1::uuid[])`,
        [pending.filter((_row, index) => !left.has(index)).map((row) => row.attendance_mark_id)],
      ),
    );
    return { queued: sent.queued, blockedBy: null };
  } catch (error) {
    if (error instanceof AppError && error.status === 409)
      return { queued: 0, blockedBy: error.code };
    throw error;
  }
}

/** Saves the marks of a roll call: present, absent or late for each student named. */
export async function saveMarks(
  school: SchoolContext,
  actor: Actor,
  sessionId: string,
  items: { enrollmentId: string; status: MarkStatus }[],
  correlationId: string,
): Promise<AttendanceSession & { alerts: AlertOutcome }> {
  await withTenant(school, async (db) => {
    const found = await db.query<SessionRow>(
      `${SESSION} WHERE attendance_session_id = $1 FOR UPDATE`,
      [sessionId],
    );
    const row = found.rows[0];
    if (!row) throw notFound();
    await readableClass(db, actor, row.class_id);
    await assertYearWritable(db, row.school_year_id);
    await assertMayCall(db, actor, row.class_id);
    const roster = await db.query<{ enrollment_id: string }>(
      `SELECT enrollment_id FROM enrollments WHERE class_id = $1 AND status = 'ACTIVE'`,
      [row.class_id],
    );
    const known = new Set(roster.rows.map((line) => line.enrollment_id));
    if (items.some((item) => !known.has(item.enrollmentId)))
      throw new AppError('ENROLLMENT_UNKNOWN', 400, 'A student is not in the class');
    for (const item of items)
      // A student marked present again loses the excuse of the absence it replaces.
      await db.query(
        `INSERT INTO attendance_marks (attendance_session_id, enrollment_id, status,
           created_by, updated_by)
         VALUES ($1, $2, $3, $4, $4)
         ON CONFLICT (attendance_session_id, enrollment_id) DO UPDATE SET
           status = EXCLUDED.status,
           is_excused = attendance_marks.is_excused AND EXCLUDED.status <> 'PRESENT',
           excuse_reason = CASE WHEN EXCLUDED.status = 'PRESENT' THEN NULL
                                ELSE attendance_marks.excuse_reason END,
           excused_at = CASE WHEN EXCLUDED.status = 'PRESENT' THEN NULL
                             ELSE attendance_marks.excused_at END,
           excused_by = CASE WHEN EXCLUDED.status = 'PRESENT' THEN NULL
                             ELSE attendance_marks.excused_by END,
           updated_at = now(), updated_by = EXCLUDED.updated_by`,
        [sessionId, item.enrollmentId, item.status, actor.userId],
      );
    await record(db, {
      action: 'UPDATE',
      entity: 'attendance_marks',
      entityId: sessionId,
      actorId: actor.userId,
      actorKind: 'SCHOOL_USER',
      dataClass: 'D2_PERSONAL',
      description: 'Roll call saved',
      afterState: {
        markCount: items.length,
        absentCount: items.filter((item) => item.status === 'ABSENT').length,
        lateCount: items.filter((item) => item.status === 'LATE').length,
      },
      correlationId,
    });
  });
  const alerts = await alertAbsences(school, actor, sessionId, correlationId);
  return withTenant(school, async (db) => {
    const found = await db.query<SessionRow>(`${SESSION} WHERE attendance_session_id = $1`, [
      sessionId,
    ]);
    return { ...(await readSession(db, found.rows[0] as SessionRow)), alerts };
  });
}

/** Excuses an absence or a lateness with its reason, or takes the excuse back (US-53). */
export async function excuseMark(
  school: SchoolContext,
  actor: Actor,
  markId: string,
  input: { isExcused: boolean; reason: string | null },
  correlationId: string,
): Promise<void> {
  await withTenant(school, async (db) => {
    const found = await db.query<{ status: MarkStatus; school_year_id: string }>(
      `SELECT m.status, s.school_year_id FROM attendance_marks m
         JOIN attendance_sessions s ON s.attendance_session_id = m.attendance_session_id
        WHERE m.attendance_mark_id = $1 FOR UPDATE OF m`,
      [markId],
    );
    const mark = found.rows[0];
    if (!mark) throw notFound();
    await assertYearWritable(db, mark.school_year_id);
    if (mark.status === 'PRESENT')
      throw new AppError('TRANSITION_NOT_ALLOWED', 409, 'A presence is not excused');
    if (input.isExcused && !input.reason?.trim())
      throw new AppError('REASON_REQUIRED', 400, 'An excuse needs its reason');
    await db.query(
      `UPDATE attendance_marks
          SET is_excused = $2, excuse_reason = CASE WHEN $2 THEN $3::text END,
              excused_at = CASE WHEN $2 THEN now() END,
              excused_by = CASE WHEN $2 THEN $4::uuid END,
              updated_at = now(), updated_by = $4::uuid
        WHERE attendance_mark_id = $1`,
      [markId, input.isExcused, input.reason?.trim() ?? null, actor.userId],
    );
    await record(db, {
      action: 'UPDATE',
      entity: 'attendance_marks',
      entityId: markId,
      actorId: actor.userId,
      actorKind: 'SCHOOL_USER',
      dataClass: 'D2_PERSONAL',
      description: input.isExcused ? 'Absence or lateness excused' : 'Excuse taken back',
      afterState: { isExcused: input.isExcused },
      correlationId,
    });
  });
}

export interface AttendanceTotals {
  halfDayCount: number;
  absenceCount: number;
  unexcusedCount: number;
  lateCount: number;
  /** Half days attended over half days called, in whole percent; null without a roll call. */
  presenceRate: number | null;
}

const TOTALS = `count(m.attendance_mark_id)::int AS half_day_count,
  (count(*) FILTER (WHERE m.status = 'ABSENT'))::int AS absence_count,
  (count(*) FILTER (WHERE m.status = 'ABSENT' AND NOT m.is_excused))::int AS unexcused_count,
  (count(*) FILTER (WHERE m.status = 'LATE'))::int AS late_count`;

interface TotalsRow {
  half_day_count: number;
  absence_count: number;
  unexcused_count: number;
  late_count: number;
}

const toTotals = (row: TotalsRow | undefined): AttendanceTotals => {
  const called = row?.half_day_count ?? 0;
  return {
    halfDayCount: called,
    absenceCount: row?.absence_count ?? 0,
    unexcusedCount: row?.unexcused_count ?? 0,
    lateCount: row?.late_count ?? 0,
    presenceRate: called ? Math.round(((called - (row?.absence_count ?? 0)) * 100) / called) : null,
  };
};

/** Attendance of enrollments over a span of days: what the report card and the file show. */
export async function attendanceTotals(
  db: Db,
  enrollmentIds: string[],
  from?: string,
  to?: string,
): Promise<Map<string, AttendanceTotals>> {
  const rows = await db.query<TotalsRow & { enrollment_id: string }>(
    `SELECT m.enrollment_id, ${TOTALS}
       FROM attendance_marks m
       JOIN attendance_sessions s ON s.attendance_session_id = m.attendance_session_id
      WHERE m.enrollment_id = ANY($1::uuid[])
        AND ($2::date IS NULL OR s.held_on >= $2) AND ($3::date IS NULL OR s.held_on <= $3)
      GROUP BY m.enrollment_id`,
    [enrollmentIds, from ?? null, to ?? null],
  );
  const byEnrollment = new Map(rows.rows.map((row) => [row.enrollment_id, toTotals(row)]));
  return new Map(enrollmentIds.map((id) => [id, byEnrollment.get(id) ?? toTotals(undefined)]));
}

export interface AttendanceStat extends AttendanceTotals {
  enrollmentId: string;
  studentId: string;
  studentName: string;
  registrationNumber: string;
  classId: string;
  className: string;
}

const SORTS = {
  student: 'lower(st.last_name), lower(st.first_name)',
  class: 'lower(c.name)',
  absences: 'absence_count',
  unexcused: 'unexcused_count',
  lates: 'late_count',
} as const;
export type AttendanceSort = keyof typeof SORTS;

export interface AttendanceQuery {
  schoolYearId: string;
  classId?: string;
  from?: string;
  to?: string;
  search?: string;
  sort?: AttendanceSort;
  direction?: 'asc' | 'desc';
  page: number;
  pageSize: number;
  exportFormat?: 'COPY' | 'CSV' | 'XLSX' | 'PDF' | 'PRINT';
}

/**
 * Absences and lateness by student over a span of days (US-54), the most absent first unless
 * sorted otherwise. A teacher sees the classes taught. An export is audited.
 */
export function listAttendanceStats(
  school: SchoolContext,
  actor: Actor,
  query: AttendanceQuery,
  correlationId: string,
): Promise<{ items: AttendanceStat[]; total: number; totals: AttendanceTotals }> {
  return withTenant(school, async (db) => {
    const scope = await readableClassIds(db, actor, query.schoolYearId);
    const values: unknown[] = [
      query.schoolYearId,
      query.from ?? null,
      query.to ?? null,
      scope ? [...scope] : null,
      query.classId ?? null,
      query.search?.trim() ? `%${query.search.trim().replace(/[\\%_]/g, '\\$&')}%` : null,
    ];
    const from = `FROM enrollments e
      JOIN students st ON st.student_id = e.student_id
      JOIN classes c ON c.class_id = e.class_id
      LEFT JOIN (attendance_marks m
        JOIN attendance_sessions s ON s.attendance_session_id = m.attendance_session_id
         AND ($2::date IS NULL OR s.held_on >= $2) AND ($3::date IS NULL OR s.held_on <= $3))
        ON m.enrollment_id = e.enrollment_id
     WHERE e.school_year_id = $1 AND e.status = 'ACTIVE'
       AND ($4::uuid[] IS NULL OR e.class_id = ANY($4))
       AND ($5::uuid IS NULL OR e.class_id = $5)
       AND ($6::text IS NULL OR st.registration_number ILIKE $6
            OR concat_ws(' ', st.first_name, st.last_name) ILIKE $6
            OR concat_ws(' ', st.last_name, st.first_name) ILIKE $6)`;
    const summary = await db.query<TotalsRow & { total: number }>(
      `SELECT count(DISTINCT e.enrollment_id)::int AS total, ${TOTALS} ${from}`,
      values,
    );
    const direction = query.direction === 'asc' ? 'ASC' : 'DESC';
    const natural = 'lower(st.last_name), lower(st.first_name), e.enrollment_id';
    const order = query.sort
      ? `${SORTS[query.sort]
          .split(', ')
          .map((column) => `${column} ${direction}`)
          .join(', ')}, ${natural}`
      : `absence_count DESC, late_count DESC, ${natural}`;
    const limit = query.exportFormat ? EXPORT_ROW_LIMIT : query.pageSize;
    const offset = query.exportFormat ? 0 : (query.page - 1) * query.pageSize;
    const rows = await db.query<
      TotalsRow & {
        enrollment_id: string;
        student_id: string;
        student_name: string;
        registration_number: string;
        class_id: string;
        class_name: string;
      }
    >(
      `SELECT e.enrollment_id, st.student_id, st.last_name || ' ' || st.first_name AS student_name,
              st.registration_number, c.class_id, c.name AS class_name, ${TOTALS}
         ${from}
        GROUP BY e.enrollment_id, st.student_id, c.class_id
        ORDER BY ${order} LIMIT ${limit} OFFSET ${offset}`,
      values,
    );
    if (query.exportFormat)
      await record(db, {
        action: 'EXPORT',
        entity: 'attendance',
        actorId: actor.userId,
        actorKind: 'SCHOOL_USER',
        dataClass: 'D2_PERSONAL',
        description: 'Attendance by student exported',
        afterState: {
          format: query.exportFormat,
          rowCount: rows.rows.length,
          schoolYearId: query.schoolYearId,
          classId: query.classId ?? null,
          from: query.from ?? null,
          to: query.to ?? null,
          hasSearch: Boolean(query.search?.trim()),
        },
        correlationId,
      });
    return {
      items: rows.rows.map((row) => ({
        enrollmentId: row.enrollment_id,
        studentId: row.student_id,
        studentName: row.student_name,
        registrationNumber: row.registration_number,
        classId: row.class_id,
        className: row.class_name,
        ...toTotals(row),
      })),
      total: summary.rows[0]?.total ?? 0,
      totals: toTotals(summary.rows[0]),
    };
  });
}

export interface AttendanceSettings {
  absenceAlertEnabled: boolean;
  absenceAlertChannel: Channel;
}

export const getAttendanceSettings = (school: SchoolContext): Promise<AttendanceSettings> =>
  withTenant(school, async (db) => {
    const row = await db.query<{ enabled: boolean; channel: Channel }>(
      `SELECT absence_alert_enabled AS enabled, absence_alert_channel AS channel
         FROM school_profile`,
    );
    return {
      absenceAlertEnabled: row.rows[0]?.enabled ?? false,
      absenceAlertChannel: row.rows[0]?.channel ?? 'SMS',
    };
  });

export async function setAttendanceSettings(
  school: SchoolContext,
  actor: Actor,
  input: AttendanceSettings,
  correlationId: string,
): Promise<AttendanceSettings> {
  await withTenant(school, async (db) => {
    await db.query(
      `UPDATE school_profile SET absence_alert_enabled = $1, absence_alert_channel = $2,
              updated_at = now(), updated_by = $3`,
      [input.absenceAlertEnabled, input.absenceAlertChannel, actor.userId],
    );
    await record(db, {
      action: 'CONFIG_PUBLISH',
      entity: 'school_profile',
      actorId: actor.userId,
      actorKind: 'SCHOOL_USER',
      dataClass: 'D1_OPERATIONAL',
      description: 'Absence alert of the school set',
      afterState: input,
      correlationId,
    });
  });
  return input;
}
