import { record } from '../../common/audit/audit.js';
import { type Actor } from '../../common/auth/authorize.js';
import { type SchoolContext } from '../../common/auth/school-context.js';
import { AppError } from '../../common/errors/app-error.js';
import { type Db, withTenant } from '../../db/tenant.js';
import { assertYearWritable } from '../structure/year.service.js';

export interface TeacherAssignment {
  classId: string;
  className: string;
  sectionCode: string;
  subjectId: string;
  subjectName: string;
}

export interface Teacher {
  userId: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  assignments: TeacherAssignment[];
}

async function readTeachers(db: Db, schoolYearId: string, userId?: string): Promise<Teacher[]> {
  const rows = await db.query<{
    user_id: string;
    first_name: string;
    last_name: string;
    phone_e164: string | null;
    assignments: TeacherAssignment[];
  }>(
    `SELECT u.user_id, u.first_name, u.last_name, u.phone_e164,
            COALESCE(jsonb_agg(jsonb_build_object(
              'classId', c.class_id, 'className', c.name, 'sectionCode', s.section_code,
              'subjectId', sb.subject_id, 'subjectName', sb.name)
              ORDER BY s.sort_order, l.sort_order, lower(c.name), lower(sb.name))
              FILTER (WHERE t.teaching_assignment_id IS NOT NULL), '[]') AS assignments
       FROM users u
       JOIN role_assignments r
         ON r.user_id = u.user_id AND r.is_active AND r.role_code = 'TEACHER'
       LEFT JOIN teaching_assignments t
         ON t.user_id = u.user_id AND t.is_active AND t.school_year_id = $1
       LEFT JOIN classes c ON c.class_id = t.class_id
       LEFT JOIN levels l ON l.level_id = c.level_id
       LEFT JOIN sections s ON s.section_id = l.section_id
       LEFT JOIN subjects sb ON sb.subject_id = t.subject_id
      WHERE u.is_active AND ($2::uuid IS NULL OR u.user_id = $2)
      GROUP BY u.user_id
      ORDER BY lower(u.last_name), lower(u.first_name)`,
    [schoolYearId, userId ?? null],
  );
  return rows.rows.map((row) => ({
    userId: row.user_id,
    firstName: row.first_name,
    lastName: row.last_name,
    phone: row.phone_e164,
    assignments: row.assignments,
  }));
}

/** Teachers of the school with their classes and subjects of the year (US-31). */
export const listTeachers = (school: SchoolContext, schoolYearId: string): Promise<Teacher[]> =>
  withTenant(school, (db) => readTeachers(db, schoolYearId));

/**
 * Sets the classes and subjects a teacher holds for a year: the list given replaces the active
 * ones. Each pair must be a subject of the class.
 */
export async function setTeacherAssignments(
  school: SchoolContext,
  actor: Actor,
  input: { userId: string; schoolYearId: string; items: { classId: string; subjectId: string }[] },
  correlationId: string,
): Promise<Teacher> {
  return withTenant(school, async (db) => {
    await assertYearWritable(db, input.schoolYearId);
    const before = (await readTeachers(db, input.schoolYearId, input.userId))[0];
    if (!before) throw new AppError('TEACHER_UNKNOWN', 400, 'Unknown teacher');
    const classIds = input.items.map((item) => item.classId);
    const subjectIds = input.items.map((item) => item.subjectId);
    const known = await db.query<{ count: number }>(
      `SELECT count(*)::int AS count
         FROM unnest($1::uuid[], $2::uuid[]) AS wanted (class_id, subject_id)
         JOIN class_subjects cs
           ON cs.class_id = wanted.class_id AND cs.subject_id = wanted.subject_id
          AND cs.is_active AND cs.school_year_id = $3`,
      [classIds, subjectIds, input.schoolYearId],
    );
    if (known.rows[0]?.count !== input.items.length)
      throw new AppError('CLASS_SUBJECT_UNKNOWN', 400, 'A subject is not taught in its class');
    await db.query(
      `UPDATE teaching_assignments t SET is_active = FALSE, updated_at = now(), updated_by = $3
        WHERE t.user_id = $1 AND t.school_year_id = $2 AND t.is_active
          AND NOT EXISTS (
            SELECT 1 FROM unnest($4::uuid[], $5::uuid[]) AS wanted (class_id, subject_id)
             WHERE wanted.class_id = t.class_id AND wanted.subject_id = t.subject_id)`,
      [input.userId, input.schoolYearId, actor.userId, classIds, subjectIds],
    );
    await db.query(
      `INSERT INTO teaching_assignments (school_year_id, class_id, subject_id, user_id,
         created_by, updated_by)
       SELECT $2, wanted.class_id, wanted.subject_id, $1, $3, $3
         FROM unnest($4::uuid[], $5::uuid[]) AS wanted (class_id, subject_id)
       ON CONFLICT (class_id, subject_id, user_id) DO UPDATE SET
         is_active = TRUE, updated_at = now(), updated_by = EXCLUDED.updated_by`,
      [input.userId, input.schoolYearId, actor.userId, classIds, subjectIds],
    );
    const saved = (await readTeachers(db, input.schoolYearId, input.userId))[0] as Teacher;
    const pairs = (teacher: Teacher) =>
      teacher.assignments.map(({ classId, subjectId }) => ({ classId, subjectId }));
    // A change of what an account may grade is a change of rights.
    await record(db, {
      action: 'PERMISSION_CHANGE',
      entity: 'teaching_assignments',
      entityId: input.userId,
      actorId: actor.userId,
      actorKind: 'SCHOOL_USER',
      dataClass: 'D1_OPERATIONAL',
      description: 'Classes and subjects of a teacher set for the year',
      beforeState: { items: pairs(before) },
      afterState: { schoolYearId: input.schoolYearId, items: pairs(saved) },
      correlationId,
    });
    return saved;
  });
}
