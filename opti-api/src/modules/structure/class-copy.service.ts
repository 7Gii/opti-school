import { record } from '../../common/audit/audit.js';
import { type Actor, decide } from '../../common/auth/authorize.js';
import { type SchoolContext } from '../../common/auth/school-context.js';
import { AppError, notFound } from '../../common/errors/app-error.js';
import { isUniqueViolation } from '../../common/errors/pg.js';
import { type Db, withTenant } from '../../db/tenant.js';
import {
  copyClassSubjects,
  lockedSections,
  type SubjectLine,
  subjectsOfClasses,
} from '../academics/grading.service.js';
import {
  copyClassFeeLines,
  copyFeeTypes,
  type FeeCategory,
  type FeeLine,
  feeLinesOfClasses,
  type FeeTypeCopy,
  planFeeTypeCopy,
} from '../fees/fee.service.js';

/**
 * READY classes can be copied; a class whose name the later year already holds is ALREADY_PRESENT
 * and a class whose level or section is switched off is LEVEL_INACTIVE: both are left out.
 */
export type ClassCopyState = 'READY' | 'ALREADY_PRESENT' | 'LEVEL_INACTIVE';

export interface ClassCopyLine {
  classId: string;
  name: string;
  capacity: number | null;
  levelName: string;
  sectionCode: string;
  state: ClassCopyState;
  /** What the copy takes along with the class, as the copy would write it. */
  subjectCount: number;
  feeCount: number;
}

export interface ClassCopyPlan {
  targetYear: { schoolYearId: string; label: string };
  /** The year just before the target; null when the target is the first year of the school. */
  sourceYear: { schoolYearId: string; label: string } | null;
  includesSubjects: boolean;
  includesFees: boolean;
  classes: ClassCopyLine[];
  /** Grid fee types the READY classes use, and what each becomes in the target year. */
  feeTypes: {
    name: string;
    category: FeeCategory;
    state: FeeTypeCopy['state'];
    dueOn: string | null;
    isDueDateDropped: boolean;
  }[];
}

interface SourceClass extends ClassCopyLine {
  levelId: string;
  sectionId: string;
}

interface Plan {
  public: ClassCopyPlan;
  classes: SourceClass[];
  feeTypes: FeeTypeCopy[];
  subjects: Map<string, SubjectLine[]>;
  fees: Map<string, FeeLine[]>;
  locked: Set<string>;
}

async function findTarget(db: Db, schoolYearId: string, lock: boolean) {
  // The lock serialises the copies, the classes and the fee types written into the year.
  const found = await db.query<{ label: string; status: string; starts_on: string }>(
    `SELECT label, status, starts_on FROM school_years WHERE school_year_id = $1
       ${lock ? 'FOR UPDATE' : ''}`,
    [schoolYearId],
  );
  const year = found.rows[0];
  if (!year) throw notFound();
  if (year.status === 'CLOSED')
    throw new AppError('SCHOOL_YEAR_CLOSED', 409, 'The school year is closed');
  return year;
}

async function readPlan(db: Db, actor: Actor, targetYearId: string, lock: boolean): Promise<Plan> {
  const target = await findTarget(db, targetYearId, lock);
  const includesSubjects = decide(actor, 'ACADEMICS_MANAGE').allowed;
  const includesFees = decide(actor, 'FEE_MANAGE').allowed;
  const source = await db.query<{ school_year_id: string; label: string }>(
    `SELECT school_year_id, label FROM school_years
      WHERE starts_on < $1 ORDER BY starts_on DESC LIMIT 1`,
    [target.starts_on],
  );
  const sourceYear = source.rows[0];
  const empty: Plan = {
    public: {
      targetYear: { schoolYearId: targetYearId, label: target.label },
      sourceYear: null,
      includesSubjects,
      includesFees,
      classes: [],
      feeTypes: [],
    },
    classes: [],
    feeTypes: [],
    subjects: new Map(),
    fees: new Map(),
    locked: new Set(),
  };
  if (!sourceYear) return empty;

  const rows = await db.query<{
    class_id: string;
    name: string;
    capacity: number | null;
    level_id: string;
    level_name: string;
    section_id: string;
    section_code: string;
    is_present: boolean;
    is_usable: boolean;
  }>(
    `SELECT c.class_id, c.name, c.capacity, l.level_id, l.name AS level_name, s.section_id,
            s.section_code,
            EXISTS (SELECT 1 FROM classes d
                     WHERE d.school_year_id = $2 AND lower(d.name) = lower(c.name)) AS is_present,
            l.is_active AND s.is_active AS is_usable
       FROM classes c
       JOIN levels l ON l.level_id = c.level_id
       JOIN sections s ON s.section_id = l.section_id
      WHERE c.school_year_id = $1 AND c.is_active
      ORDER BY s.sort_order, l.sort_order, lower(c.name)`,
    [sourceYear.school_year_id, targetYearId],
  );
  const ready = rows.rows
    .filter((row) => !row.is_present && row.is_usable)
    .map((row) => row.class_id);
  const subjects = includesSubjects
    ? await subjectsOfClasses(db, ready)
    : new Map<string, SubjectLine[]>();
  const fees = includesFees ? await feeLinesOfClasses(db, ready) : new Map<string, FeeLine[]>();
  const locked = includesSubjects ? await lockedSections(db, targetYearId) : new Set<string>();
  const used = new Set([...fees.values()].flat().map((line) => line.feeTypeId));
  const feeTypes = includesFees
    ? (await planFeeTypeCopy(db, sourceYear.school_year_id, targetYearId)).filter((plan) =>
        used.has(plan.sourceFeeTypeId),
      )
    : [];
  const reaching = new Set(
    feeTypes.filter((plan) => plan.state !== 'CONFLICT').map((plan) => plan.sourceFeeTypeId),
  );

  const classes: SourceClass[] = rows.rows.map((row) => {
    const state: ClassCopyState = row.is_present
      ? 'ALREADY_PRESENT'
      : row.is_usable
        ? 'READY'
        : 'LEVEL_INACTIVE';
    const isReady = state === 'READY';
    return {
      classId: row.class_id,
      name: row.name,
      capacity: row.capacity,
      levelId: row.level_id,
      levelName: row.level_name,
      sectionId: row.section_id,
      sectionCode: row.section_code,
      state,
      subjectCount:
        isReady && !locked.has(row.section_id) ? (subjects.get(row.class_id)?.length ?? 0) : 0,
      feeCount: isReady
        ? (fees.get(row.class_id) ?? []).filter((line) => reaching.has(line.feeTypeId)).length
        : 0,
    };
  });

  return {
    public: {
      ...empty.public,
      sourceYear: { schoolYearId: sourceYear.school_year_id, label: sourceYear.label },
      classes: classes.map((line): ClassCopyLine => ({
        classId: line.classId,
        name: line.name,
        capacity: line.capacity,
        levelName: line.levelName,
        sectionCode: line.sectionCode,
        state: line.state,
        subjectCount: line.subjectCount,
        feeCount: line.feeCount,
      })),
      feeTypes: feeTypes.map((plan) => ({
        name: plan.name,
        category: plan.category,
        state: plan.state,
        dueOn: plan.dueOn,
        isDueDateDropped: plan.isDueDateDropped,
      })),
    },
    classes,
    feeTypes,
    subjects,
    fees,
    locked,
  };
}

/**
 * What a copy of the classes of the previous year into this one would do (decision of
 * 01/12/2026): the screen shows it, the user ticks the classes kept, then confirms.
 */
export const previewClassCopy = (
  school: SchoolContext,
  actor: Actor,
  targetYearId: string,
): Promise<ClassCopyPlan> =>
  withTenant(school, async (db) => (await readPlan(db, actor, targetYearId, false)).public);

export interface ClassCopyResult {
  created: number;
  skipped: number;
  feeTypesCreated: number;
}

/**
 * Copies the classes ticked from the previous year into this one, with their subjects and
 * coefficients and their grid of fees, in a single transaction. The plan is read again under the
 * lock of the year, so a class that appeared meanwhile is skipped, never doubled.
 */
export async function copyClasses(
  school: SchoolContext,
  actor: Actor,
  targetYearId: string,
  input: { sourceYearId: string; classIds: string[] },
  correlationId: string,
): Promise<ClassCopyResult> {
  try {
    return await withTenant(school, async (db) => {
      const plan = await readPlan(db, actor, targetYearId, true);
      // The source the user saw is no longer the previous year: a year was created meanwhile.
      if (plan.public.sourceYear?.schoolYearId !== input.sourceYearId)
        throw new AppError('CLASS_COPY_STALE', 409, 'The previous school year changed');
      const requested = [...new Set(input.classIds)];
      const chosen = plan.classes.filter((line) => requested.includes(line.classId));
      if (chosen.length !== requested.length)
        throw new AppError('CLASS_UNKNOWN', 400, 'Unknown class for the previous school year');
      const ready = chosen.filter((line) => line.state === 'READY');

      const used = new Set(
        ready.flatMap((line) => plan.fees.get(line.classId) ?? []).map((line) => line.feeTypeId),
      );
      const newTypes = plan.feeTypes.filter((type) => used.has(type.sourceFeeTypeId));
      const mapping = await copyFeeTypes(db, actor, targetYearId, newTypes, correlationId);

      let created = 0;
      for (const line of ready) {
        const inserted = await db.query<{ class_id: string }>(
          `INSERT INTO classes (school_year_id, level_id, name, capacity, created_by, updated_by)
           VALUES ($1, $2, $3, $4, $5, $5) RETURNING class_id`,
          [targetYearId, line.levelId, line.name, line.capacity, actor.userId],
        );
        const classId = inserted.rows[0]?.class_id ?? '';
        created += 1;
        await record(db, {
          action: 'CREATE',
          entity: 'classes',
          entityId: classId,
          actorId: actor.userId,
          actorKind: 'SCHOOL_USER',
          dataClass: 'D1_OPERATIONAL',
          description: 'Class copied from a previous school year',
          afterState: {
            schoolYearId: targetYearId,
            levelId: line.levelId,
            name: line.name,
            capacity: line.capacity,
            copiedFromClassId: line.classId,
          },
          correlationId,
        });
        const target = { classId, schoolYearId: targetYearId, copiedFromClassId: line.classId };
        if (plan.public.includesSubjects && !plan.locked.has(line.sectionId))
          await copyClassSubjects(
            db,
            actor,
            target,
            plan.subjects.get(line.classId) ?? [],
            correlationId,
          );
        if (plan.public.includesFees)
          await copyClassFeeLines(
            db,
            actor,
            target,
            plan.fees.get(line.classId) ?? [],
            mapping,
            correlationId,
          );
      }
      return {
        created,
        skipped: requested.length - created,
        feeTypesCreated: newTypes.filter((type) => type.state === 'NEW').length,
      };
    });
  } catch (error) {
    // The lock of the year keeps the copies apart; a name taken anyway is a change meanwhile.
    if (isUniqueViolation(error))
      throw new AppError('CLASS_COPY_STALE', 409, 'The school year changed meanwhile');
    throw error;
  }
}

export interface ClassDuplicate {
  classId: string;
  name: string;
  subjectCount: number;
  feeCount: number;
}

/**
 * Duplicates a class within its own year (decision of 05/12/2026): same level and capacity
 * unless another is given, its subjects with their coefficients and its grid of fees, as the copy
 * from the previous year does. Neither students nor teachers follow. Subjects need
 * ACADEMICS_MANAGE and a section whose periods are not frozen, fees need FEE_MANAGE; without
 * them, the class is duplicated alone. One transaction, under the lock of the year.
 */
export async function duplicateClass(
  school: SchoolContext,
  actor: Actor,
  sourceClassId: string,
  input: { name: string; capacity?: number | null },
  correlationId: string,
): Promise<ClassDuplicate> {
  try {
    return await withTenant(school, async (db) => {
      const found = await db.query<{
        school_year_id: string;
        level_id: string;
        section_id: string;
        capacity: number | null;
        is_usable: boolean;
      }>(
        `SELECT c.school_year_id, c.level_id, l.section_id, c.capacity,
                l.is_active AND s.is_active AS is_usable
           FROM classes c
           JOIN levels l ON l.level_id = c.level_id
           JOIN sections s ON s.section_id = l.section_id
          WHERE c.class_id = $1 AND c.is_active`,
        [sourceClassId],
      );
      const source = found.rows[0];
      if (!source) throw notFound();
      await findTarget(db, source.school_year_id, true);
      if (!source.is_usable) throw new AppError('LEVEL_INACTIVE', 409, 'The level is switched off');

      const name = input.name.trim();
      const capacity = input.capacity === undefined ? source.capacity : input.capacity;
      const inserted = await db.query<{ class_id: string }>(
        `INSERT INTO classes (school_year_id, level_id, name, capacity, created_by, updated_by)
         VALUES ($1, $2, $3, $4, $5, $5) RETURNING class_id`,
        [source.school_year_id, source.level_id, name, capacity, actor.userId],
      );
      const classId = inserted.rows[0]?.class_id ?? '';
      await record(db, {
        action: 'CREATE',
        entity: 'classes',
        entityId: classId,
        actorId: actor.userId,
        actorKind: 'SCHOOL_USER',
        dataClass: 'D1_OPERATIONAL',
        description: 'Class duplicated from a class of the same year',
        afterState: {
          schoolYearId: source.school_year_id,
          levelId: source.level_id,
          name,
          capacity,
          copiedFromClassId: sourceClassId,
        },
        correlationId,
      });

      const target = {
        classId,
        schoolYearId: source.school_year_id,
        copiedFromClassId: sourceClassId,
        isSameYear: true,
      };
      let subjectCount = 0;
      if (
        decide(actor, 'ACADEMICS_MANAGE').allowed &&
        !(await lockedSections(db, source.school_year_id)).has(source.section_id)
      ) {
        const subjects = (await subjectsOfClasses(db, [sourceClassId])).get(sourceClassId) ?? [];
        await copyClassSubjects(db, actor, target, subjects, correlationId);
        subjectCount = subjects.length;
      }
      let feeCount = 0;
      if (decide(actor, 'FEE_MANAGE').allowed) {
        const fees = (await feeLinesOfClasses(db, [sourceClassId])).get(sourceClassId) ?? [];
        // Same year, same fee types: each one maps onto itself.
        const mapping = new Map(fees.map((line) => [line.feeTypeId, line.feeTypeId]));
        feeCount = await copyClassFeeLines(db, actor, target, fees, mapping, correlationId);
      }
      return { classId, name, subjectCount, feeCount };
    });
  } catch (error) {
    if (isUniqueViolation(error))
      throw new AppError('CLASS_EXISTS', 409, 'A class of this year has this name');
    throw error;
  }
}
