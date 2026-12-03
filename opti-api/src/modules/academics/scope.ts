import { type Actor } from '../../common/auth/authorize.js';
import { AppError } from '../../common/errors/app-error.js';
import { type Db } from '../../db/tenant.js';

/**
 * Classes of a year an account may read in the academics: null for every class
 * (ACADEMICS_OVERSEE), otherwise the classes it teaches in (rules.md section 12, class scope).
 */
export async function readableClassIds(
  db: Db,
  actor: Actor,
  schoolYearId: string,
): Promise<Set<string> | null> {
  if (actor.permissions.has('ACADEMICS_OVERSEE')) return null;
  const taught = await db.query<{ class_id: string }>(
    `SELECT DISTINCT class_id FROM teaching_assignments
      WHERE user_id = $1 AND school_year_id = $2 AND is_active`,
    [actor.userId, schoolYearId],
  );
  return new Set(taught.rows.map((row) => row.class_id));
}

export interface ClassRef {
  classId: string;
  className: string;
  schoolYearId: string;
  sectionId: string;
  sectionCode: string;
}

/** The class with its year and section, whoever asks: for a computation already authorized. */
export async function findClass(db: Db, classId: string): Promise<ClassRef> {
  const found = await db.query<{
    class_id: string;
    name: string;
    school_year_id: string;
    section_id: string;
    section_code: string;
  }>(
    `SELECT c.class_id, c.name, c.school_year_id, s.section_id, s.section_code
       FROM classes c
       JOIN levels l ON l.level_id = c.level_id
       JOIN sections s ON s.section_id = l.section_id
      WHERE c.class_id = $1`,
    [classId],
  );
  const row = found.rows[0];
  if (!row) throw new AppError('CLASS_UNKNOWN', 400, 'Unknown class');
  return {
    classId: row.class_id,
    className: row.name,
    schoolYearId: row.school_year_id,
    sectionId: row.section_id,
    sectionCode: row.section_code,
  };
}

/** The class with its year and section, refused when the account may not read it. */
export async function readableClass(db: Db, actor: Actor, classId: string): Promise<ClassRef> {
  const target = await findClass(db, classId);
  const scope = await readableClassIds(db, actor, target.schoolYearId);
  if (scope && !scope.has(classId)) throw new AppError('FORBIDDEN', 403);
  return target;
}

/** True when the account teaches in the class: this subject, or any subject when none is named. */
export async function teaches(
  db: Db,
  actor: Actor,
  classId: string,
  subjectId?: string,
): Promise<boolean> {
  const found = await db.query(
    `SELECT 1 FROM teaching_assignments
      WHERE user_id = $1 AND class_id = $2 AND is_active AND ($3::uuid IS NULL OR subject_id = $3)
      LIMIT 1`,
    [actor.userId, classId, subjectId ?? null],
  );
  return Boolean(found.rowCount);
}

/** Classes of a year the account may read in the academics, in the order of the school. */
export async function listReadableClasses(
  db: Db,
  actor: Actor,
  schoolYearId: string,
): Promise<ClassRef[]> {
  const scope = await readableClassIds(db, actor, schoolYearId);
  const rows = await db.query<{
    class_id: string;
    name: string;
    section_id: string;
    section_code: string;
  }>(
    `SELECT c.class_id, c.name, s.section_id, s.section_code
       FROM classes c
       JOIN levels l ON l.level_id = c.level_id
       JOIN sections s ON s.section_id = l.section_id
      WHERE c.school_year_id = $1 AND c.is_active
      ORDER BY s.sort_order, l.sort_order, lower(c.name)`,
    [schoolYearId],
  );
  return rows.rows
    .filter((row) => !scope || scope.has(row.class_id))
    .map((row) => ({
      classId: row.class_id,
      className: row.name,
      schoolYearId,
      sectionId: row.section_id,
      sectionCode: row.section_code,
    }));
}
