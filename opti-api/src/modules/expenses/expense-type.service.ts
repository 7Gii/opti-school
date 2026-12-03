import { record } from '../../common/audit/audit.js';
import { type Actor } from '../../common/auth/authorize.js';
import { type SchoolContext } from '../../common/auth/school-context.js';
import { AppError, notFound } from '../../common/errors/app-error.js';
import { isUniqueViolation } from '../../common/errors/pg.js';
import { withTenant } from '../../db/tenant.js';

export interface ExpenseType {
  expenseTypeId: string;
  accountCode: string;
  name: string;
  isActive: boolean;
}

interface Row {
  expense_type_id: string;
  account_code: string;
  name: string;
  is_active: boolean;
}

const toType = (row: Row): ExpenseType => ({
  expenseTypeId: row.expense_type_id,
  accountCode: row.account_code,
  name: row.name,
  isActive: row.is_active,
});

const COLUMNS = 'expense_type_id, account_code, name, is_active';
const taken = (): AppError =>
  new AppError('EXPENSE_TYPE_TAKEN', 409, 'This account code is already used');

/** Expense types of the school, by account code (US-27). */
export const listExpenseTypes = (school: SchoolContext): Promise<ExpenseType[]> =>
  withTenant(school, async (db) => {
    const rows = await db.query<Row>(`SELECT ${COLUMNS} FROM expense_types ORDER BY account_code`);
    return rows.rows.map(toType);
  });

export async function createExpenseType(
  school: SchoolContext,
  actor: Actor,
  input: { accountCode: string; name: string },
  correlationId: string,
): Promise<ExpenseType> {
  try {
    return await withTenant(school, async (db) => {
      const created = await db.query<Row>(
        `INSERT INTO expense_types (account_code, name, created_by, updated_by)
         VALUES ($1, $2, $3, $3) RETURNING ${COLUMNS}`,
        [input.accountCode, input.name.trim(), actor.userId],
      );
      const row = created.rows[0];
      if (!row) throw new Error('Expense type not created');
      await record(db, {
        action: 'CREATE',
        entity: 'expense_types',
        entityId: row.expense_type_id,
        actorId: actor.userId,
        actorKind: 'SCHOOL_USER',
        dataClass: 'D1_OPERATIONAL',
        description: 'Expense type created',
        afterState: { accountCode: row.account_code, name: row.name },
        correlationId,
      });
      return toType(row);
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw taken();
    throw error;
  }
}

/** Renames, recodes or switches off a type. A type already used keeps serving its expenses. */
export async function updateExpenseType(
  school: SchoolContext,
  actor: Actor,
  expenseTypeId: string,
  change: { accountCode?: string; name?: string; isActive?: boolean },
  correlationId: string,
): Promise<ExpenseType> {
  try {
    return await withTenant(school, async (db) => {
      const found = await db.query<Row>(
        `SELECT ${COLUMNS} FROM expense_types WHERE expense_type_id = $1 FOR UPDATE`,
        [expenseTypeId],
      );
      const before = found.rows[0];
      if (!before) throw notFound();
      const updated = await db.query<Row>(
        `UPDATE expense_types SET account_code = $2, name = $3, is_active = $4,
                updated_at = now(), updated_by = $5
          WHERE expense_type_id = $1 RETURNING ${COLUMNS}`,
        [
          expenseTypeId,
          change.accountCode ?? before.account_code,
          change.name?.trim() ?? before.name,
          change.isActive ?? before.is_active,
          actor.userId,
        ],
      );
      const row = updated.rows[0];
      if (!row) throw notFound();
      await record(db, {
        action: 'UPDATE',
        entity: 'expense_types',
        entityId: expenseTypeId,
        actorId: actor.userId,
        actorKind: 'SCHOOL_USER',
        dataClass: 'D1_OPERATIONAL',
        description: 'Expense type changed',
        beforeState: toType(before),
        afterState: toType(row),
        correlationId,
      });
      return toType(row);
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw taken();
    throw error;
  }
}
