import { record } from '../../common/audit/audit.js';
import { type Actor } from '../../common/auth/authorize.js';
import { type SchoolContext } from '../../common/auth/school-context.js';
import { AppError, notFound } from '../../common/errors/app-error.js';
import { isUniqueViolation } from '../../common/errors/pg.js';
import { type Db, withTenant } from '../../db/tenant.js';
import { assertYearWritable } from '../structure/year.service.js';

// Tariffs are no personal data: their figures may be kept in the audit log.
const tariffAudit = (actor: Actor, correlationId: string) => ({
  actorId: actor.userId,
  actorKind: 'SCHOOL_USER' as const,
  dataClass: 'D1_OPERATIONAL' as const,
  correlationId,
});

export interface CanteenCategory {
  canteenCategoryId: string;
  name: string;
  dayAmount: string;
  weekAmount: string;
  monthAmount: string;
  isActive: boolean;
  classCount: number;
}

export interface CanteenSettings {
  schoolYearId: string;
  currencyCode: string;
  categories: CanteenCategory[];
  classes: { classId: string; className: string; canteenCategoryId: string | null }[];
  brackets: { pickedUpBefore: string; amount: string }[];
}

/** Tariffs of the canteen and the daycare of a year (US-38). */
export function getCanteenSettings(
  school: SchoolContext,
  schoolYearId: string,
): Promise<CanteenSettings> {
  return withTenant(school, async (db) => {
    const categories = await db.query<{
      canteen_category_id: string;
      name: string;
      day_amount: string;
      week_amount: string;
      month_amount: string;
      is_active: boolean;
      class_count: number;
    }>(
      `SELECT k.canteen_category_id, k.name, k.day_amount::text, k.week_amount::text,
              k.month_amount::text, k.is_active,
              (SELECT count(*)::int FROM canteen_class_categories a
                WHERE a.canteen_category_id = k.canteen_category_id AND a.is_active) AS class_count
         FROM canteen_categories k WHERE k.school_year_id = $1 ORDER BY lower(k.name)`,
      [schoolYearId],
    );
    const classes = await db.query<{ class_id: string; name: string; category_id: string | null }>(
      `SELECT c.class_id, c.name, a.canteen_category_id AS category_id
         FROM classes c
         LEFT JOIN canteen_class_categories a ON a.class_id = c.class_id AND a.is_active
        WHERE c.school_year_id = $1 AND c.is_active ORDER BY lower(c.name)`,
      [schoolYearId],
    );
    const brackets = await db.query<{ picked_up_before: string; amount: string }>(
      `SELECT to_char(picked_up_before, 'HH24:MI') AS picked_up_before, amount::text
         FROM daycare_brackets WHERE school_year_id = $1 AND is_active ORDER BY picked_up_before`,
      [schoolYearId],
    );
    return {
      schoolYearId,
      currencyCode: school.currencyCode,
      categories: categories.rows.map((row) => ({
        canteenCategoryId: row.canteen_category_id,
        name: row.name,
        dayAmount: row.day_amount,
        weekAmount: row.week_amount,
        monthAmount: row.month_amount,
        isActive: row.is_active,
        classCount: row.class_count,
      })),
      classes: classes.rows.map((row) => ({
        classId: row.class_id,
        className: row.name,
        canteenCategoryId: row.category_id,
      })),
      brackets: brackets.rows.map((row) => ({
        pickedUpBefore: row.picked_up_before,
        amount: row.amount,
      })),
    };
  });
}

const categoryTaken = (error: unknown): never => {
  if (isUniqueViolation(error))
    throw new AppError('CANTEEN_CATEGORY_EXISTS', 409, 'A category of this year has this name');
  throw error;
};

export interface CategoryInput {
  name: string;
  dayAmount: string;
  weekAmount: string;
  monthAmount: string;
}

/** A canteen category with its price by the day, the week and the month (US-38). */
export async function createCanteenCategory(
  school: SchoolContext,
  actor: Actor,
  schoolYearId: string,
  input: CategoryInput,
  correlationId: string,
): Promise<CanteenSettings> {
  try {
    await withTenant(school, async (db) => {
      await assertYearWritable(db, schoolYearId);
      const created = await db.query<{ canteen_category_id: string }>(
        `INSERT INTO canteen_categories (school_year_id, name, day_amount, week_amount,
                                         month_amount, currency_code, created_by, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $7) RETURNING canteen_category_id`,
        [
          schoolYearId,
          input.name.trim(),
          input.dayAmount,
          input.weekAmount,
          input.monthAmount,
          school.currencyCode,
          actor.userId,
        ],
      );
      await record(db, {
        ...tariffAudit(actor, correlationId),
        action: 'CREATE',
        entity: 'canteen_categories',
        entityId: created.rows[0]?.canteen_category_id,
        description: 'Canteen category created',
        afterState: { ...input, name: input.name.trim() },
      });
    });
  } catch (error) {
    categoryTaken(error);
  }
  return getCanteenSettings(school, schoolYearId);
}

/**
 * Changes a category, or switches it off. Subscriptions keep the price they were taken at;
 * the new price applies to the next ones.
 */
export async function updateCanteenCategory(
  school: SchoolContext,
  actor: Actor,
  canteenCategoryId: string,
  change: Partial<CategoryInput> & { isActive?: boolean },
  correlationId: string,
): Promise<CanteenSettings> {
  let yearId = '';
  try {
    await withTenant(school, async (db) => {
      const found = await db.query<{
        school_year_id: string;
        name: string;
        day_amount: string;
        week_amount: string;
        month_amount: string;
        is_active: boolean;
      }>(
        `SELECT school_year_id, name, day_amount::text, week_amount::text, month_amount::text,
                is_active
           FROM canteen_categories WHERE canteen_category_id = $1 FOR UPDATE`,
        [canteenCategoryId],
      );
      const before = found.rows[0];
      if (!before) throw notFound();
      yearId = before.school_year_id;
      await assertYearWritable(db, before.school_year_id);
      await db.query(
        `UPDATE canteen_categories SET name = $2, day_amount = $3, week_amount = $4,
                month_amount = $5, is_active = $6, updated_at = now(), updated_by = $7
          WHERE canteen_category_id = $1`,
        [
          canteenCategoryId,
          change.name?.trim() ?? before.name,
          change.dayAmount ?? before.day_amount,
          change.weekAmount ?? before.week_amount,
          change.monthAmount ?? before.month_amount,
          change.isActive ?? before.is_active,
          actor.userId,
        ],
      );
      await record(db, {
        ...tariffAudit(actor, correlationId),
        action: change.isActive === false ? 'STATUS_CHANGE' : 'UPDATE',
        entity: 'canteen_categories',
        entityId: canteenCategoryId,
        description: 'Canteen category changed',
        beforeState: before,
        afterState: change,
      });
    });
  } catch (error) {
    categoryTaken(error);
  }
  return getCanteenSettings(school, yearId);
}

/** Category of each class (US-38); null takes the class out of the canteen. */
export async function setClassCategories(
  school: SchoolContext,
  actor: Actor,
  schoolYearId: string,
  assignments: readonly { classId: string; canteenCategoryId: string | null }[],
  correlationId: string,
): Promise<CanteenSettings> {
  await withTenant(school, async (db) => {
    await assertYearWritable(db, schoolYearId);
    for (const assignment of assignments) {
      const known = await db.query(
        'SELECT 1 FROM classes WHERE class_id = $1 AND school_year_id = $2',
        [assignment.classId, schoolYearId],
      );
      if (!known.rowCount) throw new AppError('CLASS_UNKNOWN', 400, 'Unknown class for this year');
      if (assignment.canteenCategoryId === null) {
        await db.query(
          `UPDATE canteen_class_categories SET is_active = FALSE, updated_at = now(),
                  updated_by = $2 WHERE class_id = $1 AND is_active`,
          [assignment.classId, actor.userId],
        );
        continue;
      }
      const category = await db.query(
        `SELECT 1 FROM canteen_categories
          WHERE canteen_category_id = $1 AND school_year_id = $2 AND is_active`,
        [assignment.canteenCategoryId, schoolYearId],
      );
      if (!category.rowCount)
        throw new AppError('CANTEEN_CATEGORY_UNKNOWN', 400, 'Unknown canteen category');
      await db.query(
        `INSERT INTO canteen_class_categories (school_year_id, class_id, canteen_category_id,
                                               created_by, updated_by)
         VALUES ($1, $2, $3, $4, $4)
         ON CONFLICT (class_id) DO UPDATE
           SET canteen_category_id = EXCLUDED.canteen_category_id, is_active = TRUE,
               updated_at = now(), updated_by = EXCLUDED.updated_by`,
        [schoolYearId, assignment.classId, assignment.canteenCategoryId, actor.userId],
      );
    }
    await record(db, {
      ...tariffAudit(actor, correlationId),
      action: 'UPDATE',
      entity: 'canteen_class_categories',
      description: 'Canteen categories of the classes set',
      afterState: { assignments },
    });
  });
  return getCanteenSettings(school, schoolYearId);
}

/**
 * The daycare schedule of the year (US-38): brackets by the time the child is picked up. The
 * brackets left out are switched off; a day already pointed keeps the amount it was charged.
 */
export async function setDaycareBrackets(
  school: SchoolContext,
  actor: Actor,
  schoolYearId: string,
  brackets: readonly { pickedUpBefore: string; amount: string }[],
  correlationId: string,
): Promise<CanteenSettings> {
  if (new Set(brackets.map((bracket) => bracket.pickedUpBefore)).size !== brackets.length)
    throw new AppError('VALIDATION_FAILED', 400, 'Two brackets have the same time');
  await withTenant(school, async (db) => {
    await assertYearWritable(db, schoolYearId);
    const before = await db.query(
      `SELECT to_char(picked_up_before, 'HH24:MI') AS time, amount::text FROM daycare_brackets
        WHERE school_year_id = $1 AND is_active ORDER BY picked_up_before`,
      [schoolYearId],
    );
    await db.query(
      `UPDATE daycare_brackets SET is_active = FALSE, updated_at = now(), updated_by = $2
        WHERE school_year_id = $1 AND is_active`,
      [schoolYearId, actor.userId],
    );
    for (const bracket of brackets)
      await db.query(
        `INSERT INTO daycare_brackets (school_year_id, picked_up_before, amount, currency_code,
                                       created_by, updated_by)
         VALUES ($1, $2, $3, $4, $5, $5)
         ON CONFLICT (school_year_id, picked_up_before) DO UPDATE
           SET amount = EXCLUDED.amount, is_active = TRUE, updated_at = now(),
               updated_by = EXCLUDED.updated_by`,
        [schoolYearId, bracket.pickedUpBefore, bracket.amount, school.currencyCode, actor.userId],
      );
    await record(db, {
      ...tariffAudit(actor, correlationId),
      action: 'CONFIG_PUBLISH',
      entity: 'daycare_brackets',
      description: 'Daycare brackets set',
      beforeState: { brackets: before.rows },
      afterState: { brackets },
    });
  });
  return getCanteenSettings(school, schoolYearId);
}

/** Active brackets of a year, for the amount of a day of daycare. */
export async function bracketsOf(
  db: Db,
  schoolYearId: string,
): Promise<{ pickedUpBefore: string; amount: string }[]> {
  const rows = await db.query<{ picked_up_before: string; amount: string }>(
    `SELECT to_char(picked_up_before, 'HH24:MI') AS picked_up_before, amount::text
       FROM daycare_brackets WHERE school_year_id = $1 AND is_active`,
    [schoolYearId],
  );
  return rows.rows.map((row) => ({ pickedUpBefore: row.picked_up_before, amount: row.amount }));
}
