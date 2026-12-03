import { record } from '../../common/audit/audit.js';
import { type Actor } from '../../common/auth/authorize.js';
import { type SchoolContext } from '../../common/auth/school-context.js';
import { AppError, notFound } from '../../common/errors/app-error.js';
import { type Db, withTenant } from '../../db/tenant.js';
import { assertYearWritable } from '../structure/year.service.js';
import { type AssessmentKind, type GradeStatus } from './averages.js';
import { findRules } from './grading.service.js';
import { readableClass, teaches } from './scope.js';

export const ASSESSMENT_KINDS = ['HOMEWORK', 'COMPOSITION', 'EXAM'] as const;
export const GRADE_STATUSES = ['GRADED', 'ABSENT', 'ABSENT_EXCUSED', 'EXEMPT'] as const;
export const APPRECIATIONS = ['ACQUIRED', 'IN_PROGRESS', 'NOT_ACQUIRED'] as const;
export type Appreciation = (typeof APPRECIATIONS)[number];

export interface Assessment {
  assessmentId: string;
  classId: string;
  subjectId: string;
  subjectName: string;
  gradingPeriodId: string;
  periodStatus: 'OPEN' | 'CLOSED';
  kind: AssessmentKind;
  title: string;
  heldOn: string;
  /** Null in a section graded by appreciations. */
  scaleMax: string | null;
  weight: string;
  gradedCount: number;
  studentCount: number;
}

interface AssessmentRow {
  assessment_id: string;
  class_id: string;
  school_year_id: string;
  subject_id: string;
  subject_name: string;
  grading_period_id: string;
  period_status: 'OPEN' | 'CLOSED';
  kind: AssessmentKind;
  title: string;
  held_on: string;
  scale_max: string | null;
  weight: string;
  graded_count: number;
  student_count: number;
}

const SELECT = `SELECT a.assessment_id, a.class_id, a.school_year_id, a.subject_id,
    s.name AS subject_name, a.grading_period_id, p.status AS period_status, a.kind, a.title,
    to_char(a.held_on, 'YYYY-MM-DD') AS held_on, a.scale_max::text, a.weight::text,
    (SELECT count(*)::int FROM grades g
       JOIN enrollments e ON e.enrollment_id = g.enrollment_id AND e.status = 'ACTIVE'
      WHERE g.assessment_id = a.assessment_id) AS graded_count,
    (SELECT count(*)::int FROM enrollments e
      WHERE e.class_id = a.class_id AND e.status = 'ACTIVE') AS student_count
  FROM assessments a
  JOIN subjects s ON s.subject_id = a.subject_id
  JOIN grading_periods p ON p.grading_period_id = a.grading_period_id`;

const toAssessment = (row: AssessmentRow): Assessment => ({
  assessmentId: row.assessment_id,
  classId: row.class_id,
  subjectId: row.subject_id,
  subjectName: row.subject_name,
  gradingPeriodId: row.grading_period_id,
  periodStatus: row.period_status,
  kind: row.kind,
  title: row.title,
  heldOn: row.held_on,
  scaleMax: row.scale_max,
  weight: row.weight,
  gradedCount: row.graded_count,
  studentCount: row.student_count,
});

/**
 * Grades of a subject in a class are entered by its teachers; the director (ACADEMICS_MANAGE)
 * may correct any of them (US-50). Returns true when the account acts as a teacher of it.
 */
async function assertMayGrade(
  db: Db,
  actor: Actor,
  classId: string,
  subjectId: string,
): Promise<boolean> {
  if (actor.permissions.has('GRADE_ENTER') && (await teaches(db, actor, classId, subjectId)))
    return true;
  if (!actor.permissions.has('ACADEMICS_MANAGE')) throw new AppError('FORBIDDEN', 403);
  return false;
}

/** Assessments of a class, of one period or subject when named. */
export function listAssessments(
  school: SchoolContext,
  actor: Actor,
  query: { classId: string; gradingPeriodId?: string; subjectId?: string },
): Promise<Assessment[]> {
  return withTenant(school, async (db) => {
    await readableClass(db, actor, query.classId);
    const rows = await db.query<AssessmentRow>(
      `${SELECT} WHERE a.class_id = $1 AND a.is_active
          AND ($2::uuid IS NULL OR a.grading_period_id = $2)
          AND ($3::uuid IS NULL OR a.subject_id = $3)
        ORDER BY a.held_on DESC, lower(a.title)`,
      [query.classId, query.gradingPeriodId ?? null, query.subjectId ?? null],
    );
    return rows.rows.map(toAssessment);
  });
}

export interface NewAssessment {
  classId: string;
  subjectId: string;
  gradingPeriodId: string;
  kind: AssessmentKind;
  title: string;
  heldOn: string;
  scaleMax?: string | null;
  weight?: string;
}

async function findAssessment(db: Db, assessmentId: string, lock = false): Promise<AssessmentRow> {
  const found = await db.query<AssessmentRow>(
    `${SELECT} WHERE a.assessment_id = $1 AND a.is_active ${lock ? 'FOR UPDATE OF a' : ''}`,
    [assessmentId],
  );
  const row = found.rows[0];
  if (!row) throw notFound();
  return row;
}

export async function createAssessment(
  school: SchoolContext,
  actor: Actor,
  input: NewAssessment,
  correlationId: string,
): Promise<Assessment> {
  return withTenant(school, async (db) => {
    const target = await readableClass(db, actor, input.classId);
    await assertYearWritable(db, target.schoolYearId);
    await assertMayGrade(db, actor, input.classId, input.subjectId);
    const taught = await db.query(
      'SELECT 1 FROM class_subjects WHERE class_id = $1 AND subject_id = $2 AND is_active',
      [input.classId, input.subjectId],
    );
    if (!taught.rowCount)
      throw new AppError('CLASS_SUBJECT_UNKNOWN', 400, 'The subject is not taught in the class');
    const period = await db.query<{ status: string; starts_on: string; ends_on: string }>(
      `SELECT status, to_char(starts_on, 'YYYY-MM-DD') AS starts_on,
              to_char(ends_on, 'YYYY-MM-DD') AS ends_on
         FROM grading_periods
        WHERE grading_period_id = $1 AND school_year_id = $2 AND section_id = $3 AND is_active
          FOR SHARE`,
      [input.gradingPeriodId, target.schoolYearId, target.sectionId],
    );
    const found = period.rows[0];
    if (!found) throw new AppError('PERIOD_UNKNOWN', 400, 'Unknown period for this class');
    if (found.status === 'CLOSED') throw new AppError('PERIOD_CLOSED', 409, 'The period is closed');
    if (input.heldOn < found.starts_on || input.heldOn > found.ends_on)
      throw new AppError('ASSESSMENT_DATE_OUT_OF_PERIOD', 400, 'Date outside the period');
    const rules = await findRules(db, target.schoolYearId, target.sectionId);
    if (!rules) throw new AppError('GRADING_NOT_SET', 409, 'The section has no grading rules');
    const scaleMax = rules.scaleKind === 'NUMERIC' ? (input.scaleMax ?? rules.scaleMax) : null;
    const created = await db.query<{ assessment_id: string }>(
      `INSERT INTO assessments (school_year_id, class_id, subject_id, grading_period_id, kind,
         title, held_on, scale_max, weight, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10) RETURNING assessment_id`,
      [
        target.schoolYearId,
        input.classId,
        input.subjectId,
        input.gradingPeriodId,
        input.kind,
        input.title.trim(),
        input.heldOn,
        scaleMax,
        input.weight ?? '1',
        actor.userId,
      ],
    );
    const saved = toAssessment(await findAssessment(db, created.rows[0]?.assessment_id ?? ''));
    await record(db, {
      action: 'CREATE',
      entity: 'assessments',
      entityId: saved.assessmentId,
      actorId: actor.userId,
      actorKind: 'SCHOOL_USER',
      dataClass: 'D1_OPERATIONAL',
      description: 'Assessment created',
      afterState: saved,
      correlationId,
    });
    return saved;
  });
}

/** Removes an assessment entered by mistake: it is switched off with its grades kept. */
export async function removeAssessment(
  school: SchoolContext,
  actor: Actor,
  assessmentId: string,
  correlationId: string,
): Promise<void> {
  await withTenant(school, async (db) => {
    const row = await findAssessment(db, assessmentId, true);
    await assertYearWritable(db, row.school_year_id);
    await assertMayGrade(db, actor, row.class_id, row.subject_id);
    if (row.period_status === 'CLOSED')
      throw new AppError('PERIOD_CLOSED', 409, 'The period is closed');
    await db.query(
      `UPDATE assessments SET is_active = FALSE, updated_at = now(), updated_by = $2
        WHERE assessment_id = $1`,
      [assessmentId, actor.userId],
    );
    await record(db, {
      action: 'DELETE',
      entity: 'assessments',
      entityId: assessmentId,
      actorId: actor.userId,
      actorKind: 'SCHOOL_USER',
      dataClass: 'D1_OPERATIONAL',
      description: 'Assessment switched off',
      beforeState: { gradedCount: row.graded_count },
      correlationId,
    });
  });
}

export interface GradeLine {
  enrollmentId: string;
  studentId: string;
  studentName: string;
  registrationNumber: string;
  status: GradeStatus | null;
  value: string | null;
  appreciation: Appreciation | null;
  /**
   * When the saved grade last changed, to the microsecond; null without a grade. The screen
   * sends it back with the line so that a grade changed meanwhile is never overwritten.
   */
  version: string | null;
}

async function readSheet(db: Db, row: AssessmentRow): Promise<GradeLine[]> {
  const lines = await db.query<{
    enrollment_id: string;
    student_id: string;
    student_name: string;
    registration_number: string;
    status: GradeStatus | null;
    value: string | null;
    appreciation: Appreciation | null;
    version: string | null;
  }>(
    `SELECT e.enrollment_id, st.student_id, st.last_name || ' ' || st.first_name AS student_name,
            st.registration_number, g.status, g.value::text, g.appreciation,
            to_char(g.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS version
       FROM enrollments e
       JOIN students st ON st.student_id = e.student_id
       LEFT JOIN grades g ON g.enrollment_id = e.enrollment_id AND g.assessment_id = $2
      WHERE e.class_id = $1 AND e.status = 'ACTIVE'
      ORDER BY lower(st.last_name), lower(st.first_name), st.registration_number`,
    [row.class_id, row.assessment_id],
  );
  return lines.rows.map((line) => ({
    enrollmentId: line.enrollment_id,
    studentId: line.student_id,
    studentName: line.student_name,
    registrationNumber: line.registration_number,
    status: line.status,
    value: line.value,
    appreciation: line.appreciation,
    version: line.version,
  }));
}

/** The grid of an assessment: every active student of the class with the grade entered. */
export function getGradeSheet(
  school: SchoolContext,
  actor: Actor,
  assessmentId: string,
): Promise<{ assessment: Assessment; lines: GradeLine[] }> {
  return withTenant(school, async (db) => {
    const row = await findAssessment(db, assessmentId);
    await readableClass(db, actor, row.class_id);
    return { assessment: toAssessment(row), lines: await readSheet(db, row) };
  });
}

export interface GradeInput {
  enrollmentId: string;
  status: GradeStatus;
  value?: string | null;
  appreciation?: Appreciation | null;
  /** The version of the line the screen started from, null when it had no grade. */
  version: string | null;
}

/**
 * Saves grades of an assessment (US-50): each one between zero and the scale, or an
 * appreciation where the section has no figures; absent and exempt are kept apart from zero.
 * Refused once the period is closed. Several teachers share a subject and the direction
 * corrects: a line changed by someone else since the sheet was read refuses the whole save,
 * nothing is overwritten unseen. The audit carries counts, never a grade.
 */
export async function saveGrades(
  school: SchoolContext,
  actor: Actor,
  assessmentId: string,
  items: GradeInput[],
  correlationId: string,
): Promise<{ assessment: Assessment; lines: GradeLine[] }> {
  return withTenant(school, async (db) => {
    const row = await findAssessment(db, assessmentId, true);
    await assertYearWritable(db, row.school_year_id);
    const asTeacher = await assertMayGrade(db, actor, row.class_id, row.subject_id);
    if (row.period_status === 'CLOSED')
      throw new AppError('PERIOD_CLOSED', 409, 'The period is closed');
    // Read under the lock of the assessment: every save of its grades waits for the previous one.
    const versions = new Map(
      (await readSheet(db, row)).map((line) => [line.enrollmentId, line.version]),
    );
    const scaleMax = row.scale_max === null ? null : Number(row.scale_max);
    const lines = items.map((item) => {
      if (!versions.has(item.enrollmentId))
        throw new AppError('ENROLLMENT_UNKNOWN', 400, 'A student is not in the class');
      const value = item.status === 'GRADED' && scaleMax !== null ? (item.value ?? null) : null;
      const appreciation =
        item.status === 'GRADED' && scaleMax === null ? (item.appreciation ?? null) : null;
      const isComplete = item.status !== 'GRADED' || value !== null || appreciation !== null;
      if (!isComplete || (value !== null && scaleMax !== null && Number(value) > scaleMax))
        throw new AppError('GRADE_OUT_OF_SCALE', 400, 'A grade is missing or above the scale');
      return { item, value, appreciation };
    });
    if (items.some((item) => versions.get(item.enrollmentId) !== item.version))
      throw new AppError('GRADES_STALE', 409, 'Grades changed since the sheet was read');
    for (const { item, value, appreciation } of lines) {
      await db.query(
        `INSERT INTO grades (assessment_id, enrollment_id, status, value, appreciation,
           created_by, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6, $6)
         ON CONFLICT (assessment_id, enrollment_id) DO UPDATE SET
           status = EXCLUDED.status, value = EXCLUDED.value,
           appreciation = EXCLUDED.appreciation, updated_at = now(),
           updated_by = EXCLUDED.updated_by`,
        [assessmentId, item.enrollmentId, item.status, value, appreciation, actor.userId],
      );
    }
    await record(db, {
      action: 'UPDATE',
      entity: 'grades',
      entityId: assessmentId,
      actorId: actor.userId,
      actorKind: 'SCHOOL_USER',
      dataClass: 'D2_PERSONAL',
      description: asTeacher
        ? 'Grades of an assessment entered by its teacher'
        : 'Grades of an assessment corrected by the direction',
      afterState: { gradeCount: items.length, isCorrection: !asTeacher },
      correlationId,
    });
    const saved = await findAssessment(db, assessmentId);
    return { assessment: toAssessment(saved), lines: await readSheet(db, saved) };
  });
}
