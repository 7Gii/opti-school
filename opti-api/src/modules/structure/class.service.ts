import { record } from '../../common/audit/audit.js';
import { type Actor } from '../../common/auth/authorize.js';
import { type SchoolContext } from '../../common/auth/school-context.js';
import { AppError, notFound } from '../../common/errors/app-error.js';
import { isUniqueViolation } from '../../common/errors/pg.js';
import { type Db, withTenant } from '../../db/tenant.js';
import { assertYearWritable } from './year.service.js';

export interface Level {
  levelId: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
}

export interface Section {
  sectionId: string;
  code: string;
  isActive: boolean;
  levels: Level[];
}

/** Sections in their order, each with its levels: the reference of the class forms. */
export function listSections(school: SchoolContext): Promise<Section[]> {
  return withTenant(school, async (db) => {
    const sections = await db.query<{
      section_id: string;
      section_code: string;
      is_active: boolean;
    }>('SELECT section_id, section_code, is_active FROM sections ORDER BY sort_order');
    const levels = await db.query<{
      level_id: string;
      section_id: string;
      name: string;
      sort_order: number;
      is_active: boolean;
    }>(
      'SELECT level_id, section_id, name, sort_order, is_active FROM levels ORDER BY sort_order, name',
    );
    return sections.rows.map((section) => ({
      sectionId: section.section_id,
      code: section.section_code,
      isActive: section.is_active,
      levels: levels.rows
        .filter((level) => level.section_id === section.section_id)
        .map((level) => ({
          levelId: level.level_id,
          name: level.name,
          sortOrder: level.sort_order,
          isActive: level.is_active,
        })),
    }));
  });
}

const settingsAudit = (actor: Actor, correlationId: string) => ({
  actorId: actor.userId,
  actorKind: 'SCHOOL_USER' as const,
  dataClass: 'D1_OPERATIONAL' as const,
  correlationId,
});

/** A section the school does not teach is switched off; it keeps its levels and past classes. */
export async function setSectionActive(
  school: SchoolContext,
  actor: Actor,
  sectionId: string,
  isActive: boolean,
  correlationId: string,
): Promise<void> {
  await withTenant(school, async (db) => {
    const changed = await db.query(
      `UPDATE sections SET is_active = $2, updated_at = now(), updated_by = $3
        WHERE section_id = $1 RETURNING section_id`,
      [sectionId, isActive, actor.userId],
    );
    if (!changed.rowCount) throw notFound();
    await record(db, {
      ...settingsAudit(actor, correlationId),
      action: 'UPDATE',
      entity: 'sections',
      entityId: sectionId,
      description: isActive ? 'Section switched on' : 'Section switched off',
      afterState: { isActive },
    });
  });
}

export async function createLevel(
  school: SchoolContext,
  actor: Actor,
  input: { sectionId: string; name: string; sortOrder?: number },
  correlationId: string,
): Promise<{ levelId: string }> {
  try {
    return await withTenant(school, async (db) => {
      const section = await db.query('SELECT 1 FROM sections WHERE section_id = $1', [
        input.sectionId,
      ]);
      if (!section.rowCount) throw new AppError('SECTION_UNKNOWN', 400, 'Unknown section');
      // Without an order the level goes last in its section.
      const created = await db.query<{ level_id: string }>(
        `INSERT INTO levels (section_id, name, sort_order, created_by, updated_by)
         VALUES ($1, $2, COALESCE($3, (SELECT COALESCE(max(sort_order), 0) + 1 FROM levels
                                        WHERE section_id = $1)), $4, $4)
         RETURNING level_id`,
        [input.sectionId, input.name.trim(), input.sortOrder ?? null, actor.userId],
      );
      const levelId = created.rows[0]?.level_id ?? '';
      await record(db, {
        ...settingsAudit(actor, correlationId),
        action: 'CREATE',
        entity: 'levels',
        entityId: levelId,
        description: 'Level created',
        afterState: { sectionId: input.sectionId, name: input.name.trim() },
      });
      return { levelId };
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError('LEVEL_EXISTS', 409, 'A level has this name');
    throw error;
  }
}

export async function updateLevel(
  school: SchoolContext,
  actor: Actor,
  levelId: string,
  change: { name?: string; sortOrder?: number; isActive?: boolean },
  correlationId: string,
): Promise<void> {
  try {
    await withTenant(school, async (db) => {
      const changed = await db.query(
        `UPDATE levels
            SET name = COALESCE($2, name), sort_order = COALESCE($3, sort_order),
                is_active = COALESCE($4, is_active), updated_at = now(), updated_by = $5
          WHERE level_id = $1 RETURNING level_id`,
        [
          levelId,
          change.name?.trim() ?? null,
          change.sortOrder ?? null,
          change.isActive ?? null,
          actor.userId,
        ],
      );
      if (!changed.rowCount) throw notFound();
      await record(db, {
        ...settingsAudit(actor, correlationId),
        action: 'UPDATE',
        entity: 'levels',
        entityId: levelId,
        description: 'Level changed',
        afterState: change,
      });
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError('LEVEL_EXISTS', 409, 'A level has this name');
    throw error;
  }
}

export interface SchoolClass {
  classId: string;
  schoolYearId: string;
  name: string;
  capacity: number | null;
  isActive: boolean;
  levelId: string;
  levelName: string;
  sectionId: string;
  sectionCode: string;
}

interface ClassRow {
  class_id: string;
  school_year_id: string;
  name: string;
  capacity: number | null;
  is_active: boolean;
  level_id: string;
  level_name: string;
  section_id: string;
  section_code: string;
}

const CLASS_SELECT = `SELECT c.class_id, c.school_year_id, c.name, c.capacity, c.is_active,
    l.level_id, l.name AS level_name, s.section_id, s.section_code
  FROM classes c
  JOIN levels l ON l.level_id = c.level_id
  JOIN sections s ON s.section_id = l.section_id`;

const toClass = (row: ClassRow): SchoolClass => ({
  classId: row.class_id,
  schoolYearId: row.school_year_id,
  name: row.name,
  capacity: row.capacity,
  isActive: row.is_active,
  levelId: row.level_id,
  levelName: row.level_name,
  sectionId: row.section_id,
  sectionCode: row.section_code,
});

// The natural order of a school: section, level, then the name of the class.
const NATURAL = 's.sort_order, l.sort_order, lower(c.name)';
const SORTS = {
  name: 'lower(c.name)',
  level: 'l.sort_order, lower(l.name)',
  section: 's.sort_order',
  capacity: 'c.capacity',
} as const;
export type ClassSort = keyof typeof SORTS;

export interface ClassQuery {
  schoolYearId: string;
  sectionId?: string;
  search?: string;
  sort?: ClassSort;
  direction?: 'asc' | 'desc';
  page: number;
  pageSize: number;
  includeInactive?: boolean;
  /** Set when the rows leave the screen: every filtered row is returned and the export audited. */
  exportFormat?: 'COPY' | 'CSV' | 'XLSX' | 'PDF' | 'PRINT';
}

export const EXPORT_ROW_LIMIT = 10_000;

/** Classes of a year: search, sort and pagination on the server (US-04). */
export async function listClasses(
  school: SchoolContext,
  actor: Actor,
  query: ClassQuery,
  correlationId: string,
): Promise<{ items: SchoolClass[]; total: number }> {
  return withTenant(school, async (db) => {
    const filters = ['c.school_year_id = $1'];
    const values: unknown[] = [query.schoolYearId];
    if (!query.includeInactive) filters.push('c.is_active');
    if (query.sectionId) {
      values.push(query.sectionId);
      filters.push(`s.section_id = $${values.length}`);
    }
    if (query.search?.trim()) {
      // The wildcards of LIKE typed by the user are searched as plain characters.
      values.push(`%${query.search.trim().replace(/[\\%_]/g, '\\$&')}%`);
      filters.push(`(c.name ILIKE $${values.length} OR l.name ILIKE $${values.length})`);
    }
    const where = `WHERE ${filters.join(' AND ')}`;
    const direction = query.direction === 'desc' ? 'DESC' : 'ASC';
    const order = query.sort
      ? `${SORTS[query.sort]
          .split(', ')
          .map((column) => `${column} ${direction} NULLS LAST`)
          .join(', ')}, ${NATURAL}`
      : NATURAL;
    const total = await db.query<{ total: number }>(
      `SELECT count(*)::int AS total FROM classes c
         JOIN levels l ON l.level_id = c.level_id
         JOIN sections s ON s.section_id = l.section_id ${where}`,
      values,
    );
    const limit = query.exportFormat ? EXPORT_ROW_LIMIT : query.pageSize;
    const offset = query.exportFormat ? 0 : (query.page - 1) * query.pageSize;
    const rows = await db.query<ClassRow>(
      `${CLASS_SELECT} ${where} ORDER BY ${order} LIMIT ${limit} OFFSET ${offset}`,
      values,
    );
    if (query.exportFormat)
      await record(db, {
        ...settingsAudit(actor, correlationId),
        action: 'EXPORT',
        entity: 'classes',
        description: 'List of classes exported',
        afterState: {
          format: query.exportFormat,
          rowCount: rows.rows.length,
          schoolYearId: query.schoolYearId,
          sectionId: query.sectionId ?? null,
          hasSearch: Boolean(query.search?.trim()),
        },
      });
    return { items: rows.rows.map(toClass), total: total.rows[0]?.total ?? 0 };
  });
}

async function findClass(db: Db, classId: string, lock = false): Promise<SchoolClass> {
  const result = await db.query<ClassRow>(
    `${CLASS_SELECT} WHERE c.class_id = $1 ${lock ? 'FOR UPDATE OF c' : ''}`,
    [classId],
  );
  if (!result.rows[0]) throw notFound();
  return toClass(result.rows[0]);
}

async function assertLevelUsable(db: Db, levelId: string): Promise<void> {
  const level = await db.query<{ usable: boolean }>(
    `SELECT l.is_active AND s.is_active AS usable FROM levels l
       JOIN sections s ON s.section_id = l.section_id WHERE l.level_id = $1`,
    [levelId],
  );
  if (!level.rows[0]) throw new AppError('LEVEL_UNKNOWN', 400, 'Unknown level');
  if (!level.rows[0].usable) throw new AppError('LEVEL_INACTIVE', 409, 'The level is switched off');
}

const classExists = (): AppError =>
  new AppError('CLASS_EXISTS', 409, 'A class of this year has this name');

export async function createClass(
  school: SchoolContext,
  actor: Actor,
  input: { schoolYearId: string; levelId: string; name: string; capacity?: number | null },
  correlationId: string,
): Promise<SchoolClass> {
  try {
    return await withTenant(school, async (db) => {
      await assertYearWritable(db, input.schoolYearId);
      await assertLevelUsable(db, input.levelId);
      const created = await db.query<{ class_id: string }>(
        `INSERT INTO classes (school_year_id, level_id, name, capacity, created_by, updated_by)
         VALUES ($1, $2, $3, $4, $5, $5) RETURNING class_id`,
        [
          input.schoolYearId,
          input.levelId,
          input.name.trim(),
          input.capacity ?? null,
          actor.userId,
        ],
      );
      const saved = await findClass(db, created.rows[0]?.class_id ?? '');
      await record(db, {
        ...settingsAudit(actor, correlationId),
        action: 'CREATE',
        entity: 'classes',
        entityId: saved.classId,
        description: 'Class created',
        afterState: saved,
      });
      return saved;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw classExists();
    throw error;
  }
}

export async function updateClass(
  school: SchoolContext,
  actor: Actor,
  classId: string,
  change: { levelId?: string; name?: string; capacity?: number | null; isActive?: boolean },
  correlationId: string,
): Promise<SchoolClass> {
  try {
    return await withTenant(school, async (db) => {
      const before = await findClass(db, classId, true);
      await assertYearWritable(db, before.schoolYearId);
      if (change.levelId && change.levelId !== before.levelId)
        await assertLevelUsable(db, change.levelId);
      await db.query(
        `UPDATE classes SET level_id = $2, name = $3, capacity = $4, is_active = $5,
                updated_at = now(), updated_by = $6 WHERE class_id = $1`,
        [
          classId,
          change.levelId ?? before.levelId,
          change.name?.trim() ?? before.name,
          change.capacity === undefined ? before.capacity : change.capacity,
          change.isActive ?? before.isActive,
          actor.userId,
        ],
      );
      const saved = await findClass(db, classId);
      await record(db, {
        ...settingsAudit(actor, correlationId),
        action: 'UPDATE',
        entity: 'classes',
        entityId: classId,
        description: 'Class changed',
        beforeState: before,
        afterState: saved,
      });
      return saved;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw classExists();
    throw error;
  }
}
