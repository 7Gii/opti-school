import { record } from '../../common/audit/audit.js';
import { type Actor } from '../../common/auth/authorize.js';
import { type SchoolContext } from '../../common/auth/school-context.js';
import { AppError, notFound } from '../../common/errors/app-error.js';
import { isUniqueViolation } from '../../common/errors/pg.js';
import { type Db, withTenant } from '../../db/tenant.js';
import { assertYearWritable } from '../structure/year.service.js';

export const FEE_CATEGORIES = ['REGISTRATION', 'RE_REGISTRATION', 'TUITION', 'INSURANCE'] as const;
/** Fee types of the services (Lot 6): one per year, owed through the subscriptions, never the grid. */
export const SERVICE_FEE_CATEGORIES = ['CANTEEN', 'DAYCARE', 'TRANSPORT'] as const;
export type ServiceFeeCategory = (typeof SERVICE_FEE_CATEGORIES)[number];
export type FeeCategory = (typeof FEE_CATEGORIES)[number] | ServiceFeeCategory;

// The grid, its screens and its copies never see the fee types of the services.
const GRID_ONLY = `category NOT IN ('CANTEEN', 'DAYCARE', 'TRANSPORT')`;

export interface FeeType {
  feeTypeId: string;
  schoolYearId: string;
  name: string;
  category: FeeCategory;
  sortOrder: number;
  dueOn: string | null;
  reminderDays: number | null;
  /** Decimal string, a percentage (rules.md section 16). */
  penaltyRate: string | null;
  isActive: boolean;
}

interface FeeTypeRow {
  fee_type_id: string;
  school_year_id: string;
  name: string;
  category: FeeCategory;
  sort_order: number;
  due_on: string | null;
  reminder_days: number | null;
  penalty_rate: string | null;
  is_active: boolean;
}

const FEE_TYPE_SELECT = `SELECT fee_type_id, school_year_id, name, category, sort_order,
    to_char(due_on, 'YYYY-MM-DD') AS due_on, reminder_days, penalty_rate::text, is_active
  FROM fee_types`;

const toFeeType = (row: FeeTypeRow): FeeType => ({
  feeTypeId: row.fee_type_id,
  schoolYearId: row.school_year_id,
  name: row.name,
  category: row.category,
  sortOrder: row.sort_order,
  dueOn: row.due_on,
  reminderDays: row.reminder_days,
  penaltyRate: row.penalty_rate,
  isActive: row.is_active,
});

const feeAudit = (actor: Actor, correlationId: string) => ({
  actorId: actor.userId,
  actorKind: 'SCHOOL_USER' as const,
  dataClass: 'D1_OPERATIONAL' as const,
  correlationId,
});

const feeTypeExists = (): AppError =>
  new AppError('FEE_TYPE_EXISTS', 409, 'A fee type of this year has this name');

async function selectFeeTypes(
  db: Db,
  schoolYearId: string,
  includeInactive: boolean,
): Promise<FeeType[]> {
  const rows = await db.query<FeeTypeRow>(
    `${FEE_TYPE_SELECT} WHERE school_year_id = $1 AND ${GRID_ONLY}
        ${includeInactive ? '' : 'AND is_active'}
      ORDER BY sort_order, lower(name)`,
    [schoolYearId],
  );
  return rows.rows.map(toFeeType);
}

/** Fee types of a year in the order the school gave them (US-15). */
export const listFeeTypes = (
  school: SchoolContext,
  schoolYearId: string,
  includeInactive = false,
): Promise<FeeType[]> =>
  withTenant(school, (db) => selectFeeTypes(db, schoolYearId, includeInactive));

async function findFeeType(db: Db, feeTypeId: string, lock = false): Promise<FeeType> {
  const result = await db.query<FeeTypeRow>(
    `${FEE_TYPE_SELECT} WHERE fee_type_id = $1 AND ${GRID_ONLY} ${lock ? 'FOR UPDATE' : ''}`,
    [feeTypeId],
  );
  if (!result.rows[0]) throw notFound();
  return toFeeType(result.rows[0]);
}

export interface FeeTypeInput {
  schoolYearId: string;
  name: string;
  category: FeeCategory;
  sortOrder?: number;
  dueOn?: string | null;
  reminderDays?: number | null;
  penaltyRate?: string | null;
}

/** Without a due date there is neither reminder nor penalty (US-16). */
function assertSchedule(schedule: {
  dueOn: string | null;
  reminderDays: number | null;
  penaltyRate: string | null;
}): void {
  if (!schedule.dueOn && (schedule.reminderDays !== null || schedule.penaltyRate !== null))
    throw new AppError('DUE_DATE_REQUIRED', 400, 'A reminder or a penalty needs a due date');
}

async function assertDueDateInYear(db: Db, schoolYearId: string, dueOn: string | null) {
  if (!dueOn) return;
  const inside = await db.query(
    `SELECT 1 FROM school_years
      WHERE school_year_id = $1 AND $2::date BETWEEN starts_on - 120 AND ends_on + 120`,
    [schoolYearId, dueOn],
  );
  if (!inside.rowCount)
    throw new AppError('DUE_DATE_OUT_OF_YEAR', 400, 'The due date is far from the school year');
}

export async function createFeeType(
  school: SchoolContext,
  actor: Actor,
  input: FeeTypeInput,
  correlationId: string,
): Promise<FeeType> {
  const schedule = {
    dueOn: input.dueOn ?? null,
    reminderDays: input.reminderDays ?? null,
    penaltyRate: input.penaltyRate ?? null,
  };
  assertSchedule(schedule);
  try {
    return await withTenant(school, async (db) => {
      await assertYearWritable(db, input.schoolYearId);
      await assertDueDateInYear(db, input.schoolYearId, schedule.dueOn);
      // Without an order the fee type goes last.
      const created = await db.query<{ fee_type_id: string }>(
        `INSERT INTO fee_types (school_year_id, name, category, sort_order, due_on, reminder_days,
                                penalty_rate, created_by, updated_by)
         VALUES ($1, $2, $3, COALESCE($4, (SELECT COALESCE(max(sort_order), 0) + 1 FROM fee_types
                                            WHERE school_year_id = $1)), $5, $6, $7, $8, $8)
         RETURNING fee_type_id`,
        [
          input.schoolYearId,
          input.name.trim(),
          input.category,
          input.sortOrder ?? null,
          schedule.dueOn,
          schedule.reminderDays,
          schedule.penaltyRate,
          actor.userId,
        ],
      );
      const saved = await findFeeType(db, created.rows[0]?.fee_type_id ?? '');
      await record(db, {
        ...feeAudit(actor, correlationId),
        action: 'CREATE',
        entity: 'fee_types',
        entityId: saved.feeTypeId,
        description: 'Fee type created',
        afterState: saved,
      });
      return saved;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw feeTypeExists();
    throw error;
  }
}

export interface FeeTypeChange {
  name?: string;
  sortOrder?: number;
  dueOn?: string | null;
  reminderDays?: number | null;
  penaltyRate?: string | null;
  isActive?: boolean;
}

/** The category of a fee type never changes: it decides who owes it. */
export async function updateFeeType(
  school: SchoolContext,
  actor: Actor,
  feeTypeId: string,
  change: FeeTypeChange,
  correlationId: string,
): Promise<FeeType> {
  try {
    return await withTenant(school, async (db) => {
      const before = await findFeeType(db, feeTypeId, true);
      await assertYearWritable(db, before.schoolYearId);
      const schedule = {
        dueOn: change.dueOn === undefined ? before.dueOn : change.dueOn,
        reminderDays: change.reminderDays === undefined ? before.reminderDays : change.reminderDays,
        penaltyRate: change.penaltyRate === undefined ? before.penaltyRate : change.penaltyRate,
      };
      assertSchedule(schedule);
      if (schedule.dueOn !== before.dueOn)
        await assertDueDateInYear(db, before.schoolYearId, schedule.dueOn);
      await db.query(
        `UPDATE fee_types SET name = $2, sort_order = $3, due_on = $4, reminder_days = $5,
                penalty_rate = $6, is_active = $7, updated_at = now(), updated_by = $8
          WHERE fee_type_id = $1`,
        [
          feeTypeId,
          change.name?.trim() ?? before.name,
          change.sortOrder ?? before.sortOrder,
          schedule.dueOn,
          schedule.reminderDays,
          schedule.penaltyRate,
          change.isActive ?? before.isActive,
          actor.userId,
        ],
      );
      const saved = await findFeeType(db, feeTypeId);
      await record(db, {
        ...feeAudit(actor, correlationId),
        action: 'UPDATE',
        entity: 'fee_types',
        entityId: feeTypeId,
        description: 'Fee type changed',
        beforeState: before,
        afterState: saved,
      });
      return saved;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw feeTypeExists();
    throw error;
  }
}

export interface GridClass {
  classId: string;
  name: string;
  levelName: string;
  sectionId: string;
  sectionCode: string;
  /** Amount by fee type, as decimal strings; a fee type left out is not owed by the class. */
  amounts: Record<string, string>;
}

export interface FeeGrid {
  currencyCode: string;
  feeTypes: FeeType[];
  classes: GridClass[];
}

/** The fee grid of a year: every active class against every active fee type (US-15). */
export function getFeeGrid(school: SchoolContext, schoolYearId: string): Promise<FeeGrid> {
  return withTenant(school, async (db) => {
    const feeTypes = await selectFeeTypes(db, schoolYearId, false);
    const classes = await db.query<{
      class_id: string;
      name: string;
      level_name: string;
      section_id: string;
      section_code: string;
    }>(
      `SELECT c.class_id, c.name, l.name AS level_name, s.section_id, s.section_code
         FROM classes c
         JOIN levels l ON l.level_id = c.level_id
         JOIN sections s ON s.section_id = l.section_id
        WHERE c.school_year_id = $1 AND c.is_active
        ORDER BY s.sort_order, l.sort_order, lower(c.name)`,
      [schoolYearId],
    );
    const amounts = await db.query<{ class_id: string; fee_type_id: string; amount: string }>(
      `SELECT cf.class_id, cf.fee_type_id, cf.amount::text
         FROM class_fees cf
         JOIN fee_types ft ON ft.fee_type_id = cf.fee_type_id AND ft.is_active
        WHERE cf.school_year_id = $1 AND cf.is_active`,
      [schoolYearId],
    );
    const byClass = new Map<string, Record<string, string>>();
    for (const row of amounts.rows) {
      const line = byClass.get(row.class_id) ?? {};
      line[row.fee_type_id] = row.amount;
      byClass.set(row.class_id, line);
    }
    return {
      currencyCode: school.currencyCode,
      feeTypes,
      classes: classes.rows.map((row) => ({
        classId: row.class_id,
        name: row.name,
        levelName: row.level_name,
        sectionId: row.section_id,
        sectionCode: row.section_code,
        amounts: byClass.get(row.class_id) ?? {},
      })),
    };
  });
}

interface ClassOfYear {
  classId: string;
  schoolYearId: string;
}

async function findClassOfYear(db: Db, classId: string): Promise<ClassOfYear> {
  const result = await db.query<{ class_id: string; school_year_id: string }>(
    'SELECT class_id, school_year_id FROM classes WHERE class_id = $1',
    [classId],
  );
  const row = result.rows[0];
  if (!row) throw notFound();
  return { classId: row.class_id, schoolYearId: row.school_year_id };
}

async function activeAmounts(db: Db, classId: string): Promise<Record<string, string>> {
  const rows = await db.query<{ fee_type_id: string; amount: string }>(
    `SELECT fee_type_id, amount::text FROM class_fees WHERE class_id = $1 AND is_active
      ORDER BY fee_type_id`,
    [classId],
  );
  return Object.fromEntries(rows.rows.map((row) => [row.fee_type_id, row.amount]));
}

/** Writes one line of the grid; a null amount switches the line off (owed by nobody). */
async function writeAmount(
  db: Db,
  school: SchoolContext,
  actor: Actor,
  target: ClassOfYear,
  feeTypeId: string,
  amount: string | null,
): Promise<void> {
  if (amount === null) {
    await db.query(
      `UPDATE class_fees SET is_active = FALSE, updated_at = now(), updated_by = $3
        WHERE class_id = $1 AND fee_type_id = $2 AND is_active`,
      [target.classId, feeTypeId, actor.userId],
    );
    return;
  }
  await db.query(
    `INSERT INTO class_fees (school_year_id, class_id, fee_type_id, amount, currency_code,
                             created_by, updated_by)
     VALUES ($1, $2, $3, $4, $5, $6, $6)
     ON CONFLICT (class_id, fee_type_id) DO UPDATE
       SET amount = EXCLUDED.amount, currency_code = EXCLUDED.currency_code, is_active = TRUE,
           updated_at = now(), updated_by = EXCLUDED.updated_by`,
    [target.schoolYearId, target.classId, feeTypeId, amount, school.currencyCode, actor.userId],
  );
}

async function assertFeeTypesOfYear(
  db: Db,
  schoolYearId: string,
  feeTypeIds: string[],
): Promise<void> {
  const known = await db.query<{ fee_type_id: string }>(
    `SELECT fee_type_id FROM fee_types
      WHERE school_year_id = $1 AND is_active AND ${GRID_ONLY} AND fee_type_id = ANY($2::uuid[])`,
    [schoolYearId, feeTypeIds],
  );
  if (known.rowCount !== new Set(feeTypeIds).size)
    throw new AppError('FEE_TYPE_UNKNOWN', 400, 'Unknown fee type for this school year');
}

/**
 * Sets the amounts of a class (US-15). What the students owe is computed from the grid, so the
 * change reaches every student of the class at once and no payment is touched.
 */
export async function setClassFees(
  school: SchoolContext,
  actor: Actor,
  classId: string,
  items: { feeTypeId: string; amount: string | null }[],
  correlationId: string,
): Promise<Record<string, string>> {
  return withTenant(school, async (db) => {
    const target = await findClassOfYear(db, classId);
    await assertYearWritable(db, target.schoolYearId);
    await assertFeeTypesOfYear(
      db,
      target.schoolYearId,
      items.map((item) => item.feeTypeId),
    );
    const before = await activeAmounts(db, classId);
    for (const item of items)
      await writeAmount(db, school, actor, target, item.feeTypeId, item.amount);
    const after = await activeAmounts(db, classId);
    await record(db, {
      ...feeAudit(actor, correlationId),
      action: 'UPDATE',
      entity: 'class_fees',
      entityId: classId,
      description: 'Fees of the class changed',
      beforeState: before,
      afterState: after,
    });
    return after;
  });
}

/** Copies the whole grid of a class onto other classes of the same year (US-15). */
export async function copyClassFees(
  school: SchoolContext,
  actor: Actor,
  classId: string,
  targetClassIds: string[],
  correlationId: string,
): Promise<{ copied: number }> {
  return withTenant(school, async (db) => {
    const source = await findClassOfYear(db, classId);
    await assertYearWritable(db, source.schoolYearId);
    const targets = [...new Set(targetClassIds)].filter((id) => id !== classId);
    const known = await db.query<{ class_id: string }>(
      `SELECT class_id FROM classes
        WHERE school_year_id = $1 AND is_active AND class_id = ANY($2::uuid[])`,
      [source.schoolYearId, targets],
    );
    if (!targets.length || known.rowCount !== targets.length)
      throw new AppError('CLASS_UNKNOWN', 400, 'Unknown class for this school year');
    const amounts = await activeAmounts(db, classId);
    for (const targetId of targets) {
      const target = { classId: targetId, schoolYearId: source.schoolYearId };
      const before = await activeAmounts(db, targetId);
      // The target ends with exactly the lines of the source.
      for (const feeTypeId of Object.keys(before))
        if (!(feeTypeId in amounts)) await writeAmount(db, school, actor, target, feeTypeId, null);
      for (const [feeTypeId, amount] of Object.entries(amounts))
        await writeAmount(db, school, actor, target, feeTypeId, amount);
      await record(db, {
        ...feeAudit(actor, correlationId),
        action: 'UPDATE',
        entity: 'class_fees',
        entityId: targetId,
        description: 'Fees of the class copied from another class',
        beforeState: before,
        afterState: { ...amounts, copiedFromClassId: classId },
      });
    }
    return { copied: targets.length };
  });
}

/** Sets one fee type to the same amount for every class of the year, or of a section (US-15). */
export async function applyFeeToClasses(
  school: SchoolContext,
  actor: Actor,
  feeTypeId: string,
  input: { amount: string; sectionId?: string },
  correlationId: string,
): Promise<{ applied: number }> {
  return withTenant(school, async (db) => {
    const feeType = await findFeeType(db, feeTypeId);
    if (!feeType.isActive) throw new AppError('FEE_TYPE_UNKNOWN', 400, 'The fee type is off');
    await assertYearWritable(db, feeType.schoolYearId);
    const classes = await db.query<{ class_id: string }>(
      `SELECT c.class_id FROM classes c
         JOIN levels l ON l.level_id = c.level_id
        WHERE c.school_year_id = $1 AND c.is_active AND ($2::uuid IS NULL OR l.section_id = $2)`,
      [feeType.schoolYearId, input.sectionId ?? null],
    );
    for (const row of classes.rows)
      await writeAmount(
        db,
        school,
        actor,
        { classId: row.class_id, schoolYearId: feeType.schoolYearId },
        feeTypeId,
        input.amount,
      );
    await record(db, {
      ...feeAudit(actor, correlationId),
      action: 'UPDATE',
      entity: 'class_fees',
      entityId: feeTypeId,
      description: 'Fee type set to one amount for several classes',
      afterState: {
        amount: input.amount,
        sectionId: input.sectionId ?? null,
        classCount: classes.rows.length,
      },
    });
    return { applied: classes.rows.length };
  });
}

/**
 * What a grid fee type of an earlier year becomes in a later one when classes are copied
 * (decision of 01/12/2026). NEW is created in the later year; EXISTING reuses the fee type of the
 * same name there; CONFLICT means the name is taken by a fee type of another category or one
 * switched off, so the lines of the grid that use it are left out.
 */
export interface FeeTypeCopy {
  sourceFeeTypeId: string;
  targetFeeTypeId: string | null;
  state: 'NEW' | 'EXISTING' | 'CONFLICT';
  name: string;
  category: FeeCategory;
  sortOrder: number;
  /** Moved by the months between the two year starts; null when it would leave the later year. */
  dueOn: string | null;
  reminderDays: number | null;
  penaltyRate: string | null;
  /** The due date left the later year: it is not copied, nor its reminder and its penalty. */
  isDueDateDropped: boolean;
}

/** How the active grid fee types of a year map onto a later year, matched by name. */
export async function planFeeTypeCopy(
  db: Db,
  sourceYearId: string,
  targetYearId: string,
): Promise<FeeTypeCopy[]> {
  const rows = await db.query<{
    fee_type_id: string;
    name: string;
    category: FeeCategory;
    sort_order: number;
    due_on: string | null;
    reminder_days: number | null;
    penalty_rate: string | null;
    is_out: boolean;
    existing_id: string | null;
    is_reusable: boolean | null;
  }>(
    // A due date in October stays in October: whole months keep the day of the month.
    `WITH shift AS (
       SELECT ((extract(year FROM t.starts_on) - extract(year FROM s.starts_on)) * 12
               + extract(month FROM t.starts_on) - extract(month FROM s.starts_on))::int AS months,
              t.starts_on, t.ends_on
         FROM school_years s CROSS JOIN school_years t
        WHERE s.school_year_id = $1 AND t.school_year_id = $2)
     SELECT f.fee_type_id, f.name, f.category, f.sort_order, f.reminder_days,
            f.penalty_rate::text AS penalty_rate,
            to_char(moved.due_on, 'YYYY-MM-DD') AS due_on,
            COALESCE(moved.due_on NOT BETWEEN shift.starts_on - 120 AND shift.ends_on + 120, FALSE)
              AS is_out,
            existing.fee_type_id AS existing_id,
            existing.category = f.category AND existing.is_active AS is_reusable
       FROM fee_types f
       CROSS JOIN shift
       CROSS JOIN LATERAL (
         SELECT (f.due_on + make_interval(months => shift.months))::date AS due_on) moved
       LEFT JOIN fee_types existing
         ON existing.school_year_id = $2 AND lower(existing.name) = lower(f.name)
      WHERE f.school_year_id = $1 AND f.is_active
        AND f.category NOT IN ('CANTEEN', 'DAYCARE', 'TRANSPORT')
      ORDER BY f.sort_order, lower(f.name)`,
    [sourceYearId, targetYearId],
  );
  return rows.rows.map((row) => ({
    sourceFeeTypeId: row.fee_type_id,
    targetFeeTypeId: row.is_reusable ? row.existing_id : null,
    state: !row.existing_id ? 'NEW' : row.is_reusable ? 'EXISTING' : 'CONFLICT',
    name: row.name,
    category: row.category,
    sortOrder: row.sort_order,
    dueOn: row.is_out ? null : row.due_on,
    reminderDays: row.is_out ? null : row.reminder_days,
    penaltyRate: row.is_out ? null : row.penalty_rate,
    isDueDateDropped: row.is_out,
  }));
}

/**
 * Creates the NEW fee types of a plan in the later year and returns, for every fee type that
 * reaches it (created or reused), the fee type of the later year. Runs in the caller's
 * transaction.
 */
export async function copyFeeTypes(
  db: Db,
  actor: Actor,
  targetYearId: string,
  plans: FeeTypeCopy[],
  correlationId: string,
): Promise<Map<string, string>> {
  const mapping = new Map<string, string>();
  for (const plan of plans) {
    if (plan.state === 'EXISTING' && plan.targetFeeTypeId)
      mapping.set(plan.sourceFeeTypeId, plan.targetFeeTypeId);
    if (plan.state !== 'NEW') continue;
    const created = await db.query<{ fee_type_id: string }>(
      `INSERT INTO fee_types (school_year_id, name, category, sort_order, due_on, reminder_days,
                              penalty_rate, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8) RETURNING fee_type_id`,
      [
        targetYearId,
        plan.name,
        plan.category,
        plan.sortOrder,
        plan.dueOn,
        plan.reminderDays,
        plan.penaltyRate,
        actor.userId,
      ],
    );
    const feeTypeId = created.rows[0]?.fee_type_id ?? '';
    mapping.set(plan.sourceFeeTypeId, feeTypeId);
    await record(db, {
      ...feeAudit(actor, correlationId),
      action: 'CREATE',
      entity: 'fee_types',
      entityId: feeTypeId,
      description: 'Fee type copied from a previous school year',
      afterState: {
        schoolYearId: targetYearId,
        name: plan.name,
        category: plan.category,
        sortOrder: plan.sortOrder,
        dueOn: plan.dueOn,
        reminderDays: plan.reminderDays,
        penaltyRate: plan.penaltyRate,
        copiedFromFeeTypeId: plan.sourceFeeTypeId,
      },
    });
  }
  return mapping;
}

export interface FeeLine {
  feeTypeId: string;
  amount: string;
  currencyCode: string;
}

/** Active lines of the grid of classes, on active grid fee types only. */
export async function feeLinesOfClasses(
  db: Db,
  classIds: string[],
): Promise<Map<string, FeeLine[]>> {
  const rows = await db.query<{
    class_id: string;
    fee_type_id: string;
    amount: string;
    currency_code: string;
  }>(
    `SELECT cf.class_id, cf.fee_type_id, cf.amount::text AS amount, cf.currency_code
       FROM class_fees cf
       JOIN fee_types ft ON ft.fee_type_id = cf.fee_type_id AND ft.is_active
                        AND ft.category NOT IN ('CANTEEN', 'DAYCARE', 'TRANSPORT')
      WHERE cf.class_id = ANY($1::uuid[]) AND cf.is_active
      ORDER BY ft.sort_order, lower(ft.name)`,
    [classIds],
  );
  const lines = new Map<string, FeeLine[]>();
  for (const row of rows.rows)
    lines.set(row.class_id, [
      ...(lines.get(row.class_id) ?? []),
      { feeTypeId: row.fee_type_id, amount: row.amount, currencyCode: row.currency_code },
    ]);
  return lines;
}

/**
 * Writes the grid of a class copied from a previous year: same amounts, same currency, on the
 * fee types the mapping gives; a line whose fee type does not reach the later year is left out.
 */
export async function copyClassFeeLines(
  db: Db,
  actor: Actor,
  target: {
    classId: string;
    schoolYearId: string;
    copiedFromClassId: string;
    /** A duplicate of a class of the same year, rather than a class of the previous year. */
    isSameYear?: boolean;
  },
  lines: FeeLine[],
  mapping: Map<string, string>,
  correlationId: string,
): Promise<number> {
  const amounts: Record<string, string> = {};
  for (const line of lines) {
    const feeTypeId = mapping.get(line.feeTypeId);
    if (!feeTypeId) continue;
    await db.query(
      `INSERT INTO class_fees (school_year_id, class_id, fee_type_id, amount, currency_code,
                               created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $6) RETURNING class_fee_id`,
      [
        target.schoolYearId,
        target.classId,
        feeTypeId,
        line.amount,
        line.currencyCode,
        actor.userId,
      ],
    );
    amounts[feeTypeId] = line.amount;
  }
  const count = Object.keys(amounts).length;
  if (count)
    await record(db, {
      ...feeAudit(actor, correlationId),
      action: 'UPDATE',
      entity: 'class_fees',
      entityId: target.classId,
      description: target.isSameYear
        ? 'Fees of the class copied from a class of the same year'
        : 'Fees of the class copied from a previous school year',
      afterState: { ...amounts, copiedFromClassId: target.copiedFromClassId },
    });
  return count;
}

const SERVICE_FEE_NAMES: Record<ServiceFeeCategory, string> = {
  CANTEEN: 'Cantine',
  DAYCARE: 'Garderie',
  TRANSPORT: 'Transport scolaire',
};

/**
 * Fee type through which a service of a year is paid (Lot 6), created with the first
 * subscription. Its name is the one shown on the receipts; it gives way to a fee type the
 * school already named so.
 */
export async function ensureServiceFeeType(
  db: Db,
  schoolYearId: string,
  category: ServiceFeeCategory,
  actorId: string,
  correlationId: string,
): Promise<string> {
  const found = await db.query<{ fee_type_id: string }>(
    'SELECT fee_type_id FROM fee_types WHERE school_year_id = $1 AND category = $2',
    [schoolYearId, category],
  );
  if (found.rows[0]) return found.rows[0].fee_type_id;
  const name = SERVICE_FEE_NAMES[category];
  const created = await db.query<{ fee_type_id: string }>(
    `INSERT INTO fee_types (school_year_id, name, category, sort_order, created_by, updated_by)
     SELECT $1, CASE WHEN EXISTS (SELECT 1 FROM fee_types WHERE school_year_id = $1
                                     AND lower(name) = lower($2))
                     THEN $2 || ' (service)' ELSE $2 END,
            $3, 900, $4, $4
     ON CONFLICT (school_year_id, category) WHERE category IN ('CANTEEN', 'DAYCARE', 'TRANSPORT')
       DO NOTHING
     RETURNING fee_type_id`,
    [schoolYearId, name, category, actorId],
  );
  const id = created.rows[0]?.fee_type_id;
  if (!id) return ensureServiceFeeType(db, schoolYearId, category, actorId, correlationId);
  await record(db, {
    action: 'CREATE',
    entity: 'fee_types',
    entityId: id,
    actorId,
    actorKind: 'SCHOOL_USER',
    dataClass: 'D1_OPERATIONAL',
    description: `Fee type of the service ${category} created`,
    afterState: { category, schoolYearId },
    correlationId,
  });
  return id;
}
