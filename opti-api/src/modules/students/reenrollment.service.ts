import { record } from '../../common/audit/audit.js';
import { type Actor } from '../../common/auth/authorize.js';
import { type SchoolContext } from '../../common/auth/school-context.js';
import { AppError, notFound } from '../../common/errors/app-error.js';
import { type Db, withTenant } from '../../db/tenant.js';
import { attendanceTotals, type AttendanceTotals } from '../academics/attendance.service.js';
import { buildAnnualResults, computeClass } from '../academics/average.service.js';
import { type Decision } from '../academics/averages.js';
import { findClass } from '../academics/scope.js';
import { assertYearWritable } from '../structure/year.service.js';

export const REENROLLMENT_SEARCH_LIMIT = 20;
/** Share of half days missed without excuse above which the attendance is a reason to review. */
const UNEXCUSED_ABSENCE_LIMIT = 0.2;
/** Repeated years in the same section above which the file is a reason to review. */
const REPEAT_LIMIT = 2;

export interface ReenrollmentCandidate {
  studentId: string;
  studentName: string;
  registrationNumber: string;
  lastClassName: string | null;
  lastYearLabel: string | null;
  /** Already enrolled in the year asked for: nothing left to do. */
  isEnrolled: boolean;
}

/**
 * Students of the school a re-enrollment may start from (US-10): searched by name or
 * registration number, twenty at most, with the last class they sat in.
 */
export function searchCandidates(
  school: SchoolContext,
  schoolYearId: string,
  search: string,
): Promise<ReenrollmentCandidate[]> {
  return withTenant(school, async (db) => {
    const like = `%${search.trim().replace(/[\\%_]/g, '\\$&')}%`;
    const rows = await db.query<{
      student_id: string;
      student_name: string;
      registration_number: string;
      last_class_name: string | null;
      last_year_label: string | null;
      is_enrolled: boolean;
    }>(
      `SELECT st.student_id, st.last_name || ' ' || st.first_name AS student_name,
              st.registration_number, last.class_name AS last_class_name,
              last.label AS last_year_label,
              EXISTS (SELECT 1 FROM enrollments e
                       WHERE e.student_id = st.student_id AND e.school_year_id = $1) AS is_enrolled
         FROM students st
         LEFT JOIN LATERAL (
           SELECT c.name AS class_name, y.label
             FROM enrollments e
             JOIN classes c ON c.class_id = e.class_id
             JOIN school_years y ON y.school_year_id = e.school_year_id
            WHERE e.student_id = st.student_id AND e.school_year_id <> $1
            ORDER BY y.starts_on DESC LIMIT 1) last ON TRUE
        WHERE st.is_active
          AND (st.first_name || ' ' || st.last_name ILIKE $2
               OR st.last_name || ' ' || st.first_name ILIKE $2
               OR st.registration_number ILIKE $2)
        ORDER BY lower(st.last_name), lower(st.first_name)
        LIMIT $3`,
      [schoolYearId, like, REENROLLMENT_SEARCH_LIMIT],
    );
    return rows.rows.map((row) => ({
      studentId: row.student_id,
      studentName: row.student_name,
      registrationNumber: row.registration_number,
      lastClassName: row.last_class_name,
      lastYearLabel: row.last_year_label,
      isEnrolled: row.is_enrolled,
    }));
  });
}

export type ProposalReason = 'DECISION_REPEAT' | 'UNPAID' | 'ABSENCES' | 'REPEATS';
export type ProposalLevel = 'RECOMMENDED' | 'TO_REVIEW' | 'NOT_RECOMMENDED';

export interface ReenrollmentProposal {
  studentId: string;
  studentName: string;
  registrationNumber: string;
  isEnrolled: boolean;
  /** Null for a student who never sat in a class of the school. */
  last: {
    enrollmentId: string;
    yearLabel: string;
    className: string;
    levelName: string;
    annualAverage: number | null;
    scaleMax: string | null;
    decision: Decision | null;
    attendance: AttendanceTotals;
  } | null;
  yearCount: number;
  repeatCount: number;
  unpaidAmount: string;
  currencyCode: string;
  /** One line per year at the school, the latest first: how results and attendance moved. */
  history: {
    yearLabel: string;
    className: string;
    kind: 'NEW' | 'RETURNING';
    status: string;
    annualAverage: number | null;
    scaleMax: string | null;
    presenceRate: number | null;
  }[];
  level: ProposalLevel;
  reasons: ProposalReason[];
  /** Level proposed for the year: the same one after a repeat, null at the end of the school. */
  nextLevel: { levelId: string; levelName: string } | null;
  classes: { classId: string; className: string }[];
  isConditionalPass: boolean;
}

interface PastRow {
  enrollment_id: string;
  class_id: string;
  class_name: string;
  level_id: string;
  level_name: string;
  level_order: number;
  section_id: string;
  section_order: number;
  year_label: string;
  kind: 'NEW' | 'RETURNING';
  status: string;
}

async function nextLevelOf(
  db: Db,
  last: PastRow,
  decision: Decision | null,
): Promise<{ levelId: string; levelName: string } | null> {
  if (decision === 'REPEAT') return { levelId: last.level_id, levelName: last.level_name };
  const next = await db.query<{ level_id: string; name: string }>(
    `SELECT l.level_id, l.name FROM levels l JOIN sections s ON s.section_id = l.section_id
      WHERE l.is_active AND s.is_active
        AND ((l.section_id = $1 AND l.sort_order > $2) OR s.sort_order > $3)
      ORDER BY s.sort_order, l.sort_order, lower(l.name) LIMIT 1`,
    [last.section_id, last.level_order, last.section_order],
  );
  const row = next.rows[0];
  return row ? { levelId: row.level_id, levelName: row.name } : null;
}

/**
 * What the school knows before taking a student back (US-10): results, attendance, unpaid
 * amounts of the years before, time spent at the school, and a level of recommendation. The
 * school decides; the proposal blocks nothing.
 */
export function getProposal(
  school: SchoolContext,
  studentId: string,
  schoolYearId: string,
): Promise<ReenrollmentProposal> {
  return withTenant(school, async (db) => {
    const student = await db.query<{ student_name: string; registration_number: string }>(
      `SELECT last_name || ' ' || first_name AS student_name, registration_number
         FROM students WHERE student_id = $1`,
      [studentId],
    );
    const identity = student.rows[0];
    if (!identity) throw notFound();
    const enrolled = await db.query(
      'SELECT 1 FROM enrollments WHERE student_id = $1 AND school_year_id = $2',
      [studentId, schoolYearId],
    );
    const past = await db.query<PastRow>(
      `SELECT e.enrollment_id, c.class_id, c.name AS class_name, l.level_id, l.name AS level_name,
              l.sort_order AS level_order, s.section_id, s.sort_order AS section_order,
              y.label AS year_label, e.kind, e.status
         FROM enrollments e
         JOIN classes c ON c.class_id = e.class_id
         JOIN levels l ON l.level_id = c.level_id
         JOIN sections s ON s.section_id = l.section_id
         JOIN school_years y ON y.school_year_id = e.school_year_id
        WHERE e.student_id = $1 AND e.school_year_id <> $2
        ORDER BY y.starts_on DESC`,
      [studentId, schoolYearId],
    );
    const last = past.rows[0];
    const money = await db.query<{ unpaid: string }>(
      `SELECT COALESCE(sum(GREATEST(l.gross_amount - l.waived_amount + l.penalty_amount - l.paid_amount, 0)), 0)::numeric(14,2)::text
                AS unpaid
         FROM enrollment_fee_lines l
        WHERE l.enrollment_id = ANY($1::uuid[])`,
      [past.rows.map((row) => row.enrollment_id)],
    );
    // Results and attendance of each year at the school, the latest first.
    const years: {
      annualAverage: number | null;
      scaleMax: string | null;
      decision: Decision | null;
      attendance: AttendanceTotals;
    }[] = [];
    for (const row of past.rows) {
      const computed = await computeClass(db, await findClass(db, row.class_id), row.enrollment_id);
      const annual = await buildAnnualResults(db, computed);
      const line = annual.students.find((item) => item.enrollmentId === row.enrollment_id);
      const attendance = await attendanceTotals(db, [row.enrollment_id]);
      years.push({
        annualAverage: line?.annualAverage ?? null,
        scaleMax: annual.scaleMax,
        decision: line?.decision ?? null,
        attendance: attendance.get(row.enrollment_id) as AttendanceTotals,
      });
    }
    const lastYear = years[0];
    const lastView: ReenrollmentProposal['last'] =
      last && lastYear
        ? {
            enrollmentId: last.enrollment_id,
            yearLabel: last.year_label,
            className: last.class_name,
            levelName: last.level_name,
            ...lastYear,
          }
        : null;
    const inSection = past.rows.filter((row) => row.section_id === last?.section_id);
    const repeatCount = inSection.length - new Set(inSection.map((row) => row.level_id)).size;
    const unpaidAmount = money.rows[0]?.unpaid ?? '0.00';
    const reasons: ProposalReason[] = [];
    if (lastView?.decision === 'REPEAT') reasons.push('DECISION_REPEAT');
    if (Number(unpaidAmount) > 0) reasons.push('UNPAID');
    const called = lastView?.attendance.halfDayCount ?? 0;
    if (called && (lastView?.attendance.unexcusedCount ?? 0) / called > UNEXCUSED_ABSENCE_LIMIT)
      reasons.push('ABSENCES');
    if (repeatCount > REPEAT_LIMIT) reasons.push('REPEATS');
    const nextLevel = last ? await nextLevelOf(db, last, lastView?.decision ?? null) : null;
    const classes = nextLevel
      ? await db.query<{ class_id: string; name: string }>(
          `SELECT class_id, name FROM classes
            WHERE school_year_id = $1 AND level_id = $2 AND is_active ORDER BY lower(name)`,
          [schoolYearId, nextLevel.levelId],
        )
      : { rows: [] };
    return {
      studentId,
      studentName: identity.student_name,
      registrationNumber: identity.registration_number,
      isEnrolled: Boolean(enrolled.rowCount),
      last: lastView,
      yearCount: past.rows.length,
      repeatCount,
      unpaidAmount,
      currencyCode: school.currencyCode,
      history: past.rows.map((row, index) => ({
        yearLabel: row.year_label,
        className: row.class_name,
        kind: row.kind,
        status: row.status,
        annualAverage: years[index]?.annualAverage ?? null,
        scaleMax: years[index]?.scaleMax ?? null,
        presenceRate: years[index]?.attendance.presenceRate ?? null,
      })),
      level:
        reasons.length === 0
          ? 'RECOMMENDED'
          : reasons.length === 1
            ? 'TO_REVIEW'
            : 'NOT_RECOMMENDED',
      reasons,
      nextLevel,
      classes: classes.rows.map((row) => ({ classId: row.class_id, className: row.name })),
      isConditionalPass: lastView?.decision === 'CONDITIONAL_PASS',
    };
  });
}

/**
 * Takes a student of the school back for a year (US-10): a RETURNING enrollment in a class of
 * that year, once per year, flagged when the pass was conditional (US-11).
 */
export function reenroll(
  school: SchoolContext,
  actor: Actor,
  input: { studentId: string; classId: string; isConditionalPass: boolean; isBoarding: boolean },
  correlationId: string,
): Promise<{ enrollmentId: string }> {
  return withTenant(school, async (db) => {
    const target = await db.query<{ school_year_id: string; is_active: boolean }>(
      'SELECT school_year_id, is_active FROM classes WHERE class_id = $1 FOR SHARE',
      [input.classId],
    );
    const schoolClass = target.rows[0];
    if (!schoolClass) throw new AppError('CLASS_UNKNOWN', 400, 'Unknown class');
    if (!schoolClass.is_active)
      throw new AppError('CLASS_INACTIVE', 409, 'The class is switched off');
    await assertYearWritable(db, schoolClass.school_year_id);
    const student = await db.query<{ is_active: boolean; year_count: number }>(
      `SELECT st.is_active,
              (SELECT count(*)::int FROM enrollments e WHERE e.student_id = st.student_id)
                AS year_count
         FROM students st WHERE st.student_id = $1 FOR UPDATE`,
      [input.studentId],
    );
    const found = student.rows[0];
    if (!found?.is_active) throw notFound();
    const already = await db.query(
      'SELECT 1 FROM enrollments WHERE student_id = $1 AND school_year_id = $2',
      [input.studentId, schoolClass.school_year_id],
    );
    if (already.rowCount)
      throw new AppError('ALREADY_ENROLLED', 409, 'The student is already enrolled this year');
    if (!found.year_count)
      throw new AppError('NO_PREVIOUS_ENROLLMENT', 409, 'The student never sat in a class');
    const created = await db.query<{ enrollment_id: string }>(
      `INSERT INTO enrollments (student_id, school_year_id, class_id, kind, is_conditional_pass,
         is_boarding, created_by, updated_by)
       VALUES ($1, $2, $3, 'RETURNING', $4, $5, $6, $6)
       RETURNING enrollment_id`,
      [
        input.studentId,
        schoolClass.school_year_id,
        input.classId,
        input.isConditionalPass,
        input.isBoarding,
        actor.userId,
      ],
    );
    const enrollmentId = created.rows[0]?.enrollment_id ?? '';
    await record(db, {
      action: 'CREATE',
      entity: 'enrollments',
      entityId: enrollmentId,
      actorId: actor.userId,
      actorKind: 'SCHOOL_USER',
      dataClass: 'D2_PERSONAL',
      description: 'Student enrolled (RETURNING)',
      afterState: {
        studentId: input.studentId,
        schoolYearId: schoolClass.school_year_id,
        classId: input.classId,
        isConditionalPass: input.isConditionalPass,
        isBoarding: input.isBoarding,
      },
      correlationId,
    });
    return { enrollmentId };
  });
}

export interface ConditionalPass {
  enrollmentId: string;
  studentId: string;
  studentName: string;
  registrationNumber: string;
  className: string;
  /** Average of the year before and the threshold it missed, on the scale of that year. */
  previousAverage: number | null;
  passThreshold: string | null;
  gap: number | null;
  /** Average so far this year, on the scale of the class, and whether it reaches the pass. */
  currentAverage: number | null;
  currentPassThreshold: string | null;
  isOnTrack: boolean | null;
}

export interface ConditionalPasses {
  items: ConditionalPass[];
  total: number;
  enrollmentCount: number;
  onTrackCount: number;
  belowCount: number;
  girlCount: number;
  boyCount: number;
  classCount: number;
  /** Lowest average of the year before among them; null when none is known. */
  lowestAverage: number | null;
}

/** Students admitted on condition this year, with what they missed and where they stand (US-11). */
export function listConditionalPasses(
  school: SchoolContext,
  schoolYearId: string,
): Promise<ConditionalPasses> {
  return withTenant(school, async (db) => {
    const rows = await db.query<{
      enrollment_id: string;
      student_id: string;
      student_name: string;
      registration_number: string;
      gender: 'MALE' | 'FEMALE';
      class_id: string;
      class_name: string;
      previous_enrollment_id: string | null;
      previous_class_id: string | null;
    }>(
      `SELECT e.enrollment_id, st.student_id, st.last_name || ' ' || st.first_name AS student_name,
              st.registration_number, st.gender, c.class_id, c.name AS class_name,
              prev.enrollment_id AS previous_enrollment_id, prev.class_id AS previous_class_id
         FROM enrollments e
         JOIN students st ON st.student_id = e.student_id
         JOIN classes c ON c.class_id = e.class_id
         JOIN school_years y ON y.school_year_id = e.school_year_id
         LEFT JOIN LATERAL (
           SELECT p.enrollment_id, p.class_id
             FROM enrollments p JOIN school_years py ON py.school_year_id = p.school_year_id
            WHERE p.student_id = e.student_id AND py.starts_on < y.starts_on
            ORDER BY py.starts_on DESC LIMIT 1) prev ON TRUE
        WHERE e.school_year_id = $1 AND e.is_conditional_pass AND e.status = 'ACTIVE'
        ORDER BY lower(c.name), lower(st.last_name), lower(st.first_name)`,
      [schoolYearId],
    );
    const count = await db.query<{ total: number }>(
      `SELECT count(*)::int AS total FROM enrollments
        WHERE school_year_id = $1 AND status = 'ACTIVE'`,
      [schoolYearId],
    );
    // One computation per class, whatever the number of its students in the list.
    const annuals = new Map<string, Awaited<ReturnType<typeof buildAnnualResults>>>();
    const annualOf = async (classId: string, enrollmentId: string) => {
      const key = `${classId}:${enrollmentId}`;
      const known = annuals.get(classId) ?? annuals.get(key);
      if (known?.students.some((line) => line.enrollmentId === enrollmentId)) return known;
      const computed = await computeClass(db, await findClass(db, classId), enrollmentId);
      const annual = await buildAnnualResults(db, computed);
      annuals.set(annuals.has(classId) ? key : classId, annual);
      return annual;
    };
    const items: ConditionalPass[] = [];
    for (const row of rows.rows) {
      const current = await annualOf(row.class_id, row.enrollment_id);
      const currentLine = current.students.find((line) => line.enrollmentId === row.enrollment_id);
      const previous =
        row.previous_class_id && row.previous_enrollment_id
          ? await annualOf(row.previous_class_id, row.previous_enrollment_id)
          : null;
      const previousLine = previous?.students.find(
        (line) => line.enrollmentId === row.previous_enrollment_id,
      );
      const previousAverage = previousLine?.annualAverage ?? null;
      const currentAverage = currentLine?.annualAverage ?? null;
      items.push({
        enrollmentId: row.enrollment_id,
        studentId: row.student_id,
        studentName: row.student_name,
        registrationNumber: row.registration_number,
        className: row.class_name,
        previousAverage,
        passThreshold: previous?.passThreshold ?? null,
        gap:
          previousAverage !== null && previous?.passThreshold
            ? Math.round((Number(previous.passThreshold) - previousAverage) * 100) / 100
            : null,
        currentAverage,
        currentPassThreshold: current.passThreshold,
        isOnTrack:
          currentAverage !== null && current.passThreshold
            ? currentAverage >= Number(current.passThreshold)
            : null,
      });
    }
    const known = items.flatMap((item) =>
      item.previousAverage === null ? [] : [item.previousAverage],
    );
    return {
      items,
      total: items.length,
      enrollmentCount: count.rows[0]?.total ?? 0,
      onTrackCount: items.filter((item) => item.isOnTrack === true).length,
      belowCount: items.filter((item) => item.isOnTrack === false).length,
      girlCount: rows.rows.filter((row) => row.gender === 'FEMALE').length,
      boyCount: rows.rows.filter((row) => row.gender === 'MALE').length,
      classCount: new Set(rows.rows.map((row) => row.class_id)).size,
      lowestAverage: known.length > 0 ? Math.min(...known) : null,
    };
  });
}

/** Active students of a year with no enrollment in a later year yet (US-10). */
export async function countNotReenrolled(db: Db, schoolYearId: string): Promise<number> {
  const found = await db.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM enrollments e
       JOIN school_years y ON y.school_year_id = e.school_year_id
      WHERE e.school_year_id = $1 AND e.status = 'ACTIVE'
        AND NOT EXISTS (SELECT 1 FROM enrollments n
                          JOIN school_years ny ON ny.school_year_id = n.school_year_id
                         WHERE n.student_id = e.student_id AND ny.starts_on > y.starts_on)`,
    [schoolYearId],
  );
  return found.rows[0]?.count ?? 0;
}
