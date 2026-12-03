import { record } from '../../common/audit/audit.js';
import { type Actor, authorize } from '../../common/auth/authorize.js';
import { type SchoolContext } from '../../common/auth/school-context.js';
import { AppError, notFound } from '../../common/errors/app-error.js';
import { type Db, withTenant } from '../../db/tenant.js';
import { type PaymentMethod } from '../payments/payment.service.js';
import { EXPORT_ROW_LIMIT } from '../structure/class.service.js';
import { assertYearWritable } from '../structure/year.service.js';

export const EXPENSE_STATUSES = [
  'PENDING_VALIDATION',
  'VALIDATED',
  'CANCELLED',
  'REVERSED',
] as const;
export type ExpenseStatus = (typeof EXPENSE_STATUSES)[number];

const expenseAudit = (actor: Actor, correlationId: string) => ({
  actorId: actor.userId,
  actorKind: 'SCHOOL_USER' as const,
  dataClass: 'D1_OPERATIONAL' as const,
  correlationId,
});

export interface Expense {
  expenseId: string;
  schoolYearId: string;
  expenseTypeId: string;
  accountCode: string;
  typeName: string;
  amount: string;
  currencyCode: string;
  spentOn: string;
  description: string;
  method: PaymentMethod | null;
  status: ExpenseStatus;
  recordedBy: string;
  validatedBy: string | null;
  closeReason: string | null;
  receiptAttachmentId: string | null;
  receiptName: string | null;
}

interface ExpenseRow {
  expense_id: string;
  school_year_id: string;
  expense_type_id: string;
  account_code: string;
  type_name: string;
  amount: string;
  currency_code: string;
  spent_on: string;
  description: string;
  method: PaymentMethod | null;
  status: ExpenseStatus;
  recorded_by: string;
  validated_by: string | null;
  close_reason: string | null;
  receipt_attachment_id: string | null;
  receipt_name: string | null;
}

const SELECT = `SELECT x.expense_id, x.school_year_id, x.expense_type_id, t.account_code,
       t.name AS type_name, x.amount::text, x.currency_code,
       to_char(x.spent_on, 'YYYY-MM-DD') AS spent_on, x.description, x.method, x.status,
       concat_ws(' ', a.first_name, a.last_name) AS recorded_by,
       concat_ws(' ', v.first_name, v.last_name) AS validated_by, x.close_reason,
       r.attachment_id AS receipt_attachment_id, r.original_name AS receipt_name`;
const FROM = `FROM expenses x
  JOIN expense_types t ON t.expense_type_id = x.expense_type_id
  LEFT JOIN users a ON a.user_id = x.created_by
  LEFT JOIN users v ON v.user_id = x.validated_by
  LEFT JOIN LATERAL (
    SELECT f.attachment_id, f.original_name FROM attachments f
     WHERE f.entity = 'expense' AND f.entity_id = x.expense_id AND f.is_active
       AND f.scan_status IN ('CLEAN', 'SKIPPED')
     ORDER BY f.created_at DESC LIMIT 1
  ) r ON TRUE`;

const toExpense = (row: ExpenseRow): Expense => ({
  expenseId: row.expense_id,
  schoolYearId: row.school_year_id,
  expenseTypeId: row.expense_type_id,
  accountCode: row.account_code,
  typeName: row.type_name,
  amount: row.amount,
  currencyCode: row.currency_code,
  spentOn: row.spent_on,
  description: row.description,
  method: row.method,
  status: row.status,
  recordedBy: row.recorded_by,
  validatedBy: row.validated_by || null,
  closeReason: row.close_reason,
  receiptAttachmentId: row.receipt_attachment_id,
  receiptName: row.receipt_name,
});

async function selectExpense(db: Db, expenseId: string): Promise<Expense> {
  const found = await db.query<ExpenseRow>(`${SELECT} ${FROM} WHERE x.expense_id = $1`, [
    expenseId,
  ]);
  const row = found.rows[0];
  if (!row) throw notFound();
  return toExpense(row);
}

export interface ExpenseInput {
  schoolYearId: string;
  expenseTypeId: string;
  amount: string;
  spentOn: string;
  description: string;
  method?: PaymentMethod | null;
}

async function assertUsable(
  db: Db,
  school: SchoolContext,
  input: { expenseTypeId: string; spentOn: string; amount: string },
): Promise<void> {
  if (Number(input.amount) <= 0)
    throw new AppError('VALIDATION_FAILED', 400, 'The amount must be positive');
  const checked = await db.query<{ is_active: boolean | null; in_future: boolean }>(
    `SELECT (SELECT is_active FROM expense_types WHERE expense_type_id = $1) AS is_active,
            $2::date > (now() AT TIME ZONE $3)::date AS in_future`,
    [input.expenseTypeId, input.spentOn, school.timezone],
  );
  if (checked.rows[0]?.is_active !== true)
    throw new AppError('EXPENSE_TYPE_UNKNOWN', 400, 'Unknown or inactive expense type');
  if (checked.rows[0]?.in_future)
    throw new AppError('EXPENSE_DATE_IN_FUTURE', 400, 'An expense cannot be dated in the future');
}

/** Records an expense (US-27). It waits for the validation and moves no cash until then. */
export async function recordExpense(
  school: SchoolContext,
  actor: Actor,
  input: ExpenseInput,
  correlationId: string,
): Promise<Expense> {
  return withTenant(school, async (db) => {
    await assertYearWritable(db, input.schoolYearId);
    await assertUsable(db, school, input);
    const created = await db.query<{ expense_id: string }>(
      `INSERT INTO expenses (school_year_id, expense_type_id, amount, currency_code, spent_on,
                             description, method, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8) RETURNING expense_id`,
      [
        input.schoolYearId,
        input.expenseTypeId,
        input.amount,
        school.currencyCode,
        input.spentOn,
        input.description.trim(),
        input.method ?? null,
        actor.userId,
      ],
    );
    const expenseId = created.rows[0]?.expense_id;
    if (!expenseId) throw new Error('Expense not created');
    await record(db, {
      ...expenseAudit(actor, correlationId),
      action: 'CREATE',
      entity: 'expenses',
      entityId: expenseId,
      description: 'Expense recorded',
      afterState: {
        expenseTypeId: input.expenseTypeId,
        amount: input.amount,
        spentOn: input.spentOn,
        status: 'PENDING_VALIDATION',
      },
    });
    return selectExpense(db, expenseId);
  });
}

async function lockExpenses(
  db: Db,
  expenseIds: string[],
): Promise<
  {
    expense_id: string;
    status: ExpenseStatus;
    school_year_id: string;
    amount: string;
    currency_code: string;
    method: PaymentMethod | null;
    spent_on: string;
    expense_type_id: string;
    account_code: string;
  }[]
> {
  const locked = await db.query<{
    expense_id: string;
    status: ExpenseStatus;
    school_year_id: string;
    amount: string;
    currency_code: string;
    method: PaymentMethod | null;
    spent_on: string;
    expense_type_id: string;
    account_code: string;
  }>(
    `SELECT x.expense_id, x.status, x.school_year_id, x.amount::text, x.currency_code, x.method,
            to_char(x.spent_on, 'YYYY-MM-DD') AS spent_on, x.expense_type_id, t.account_code
       FROM expenses x JOIN expense_types t ON t.expense_type_id = x.expense_type_id
      WHERE x.expense_id = ANY($1::uuid[]) ORDER BY x.created_at, x.expense_id FOR UPDATE OF x`,
    [expenseIds],
  );
  if (locked.rowCount !== new Set(expenseIds).size) throw notFound();
  return locked.rows;
}

/**
 * Corrects a pending expense (US-27). Allowed only when the central administration switched
 * the editing on for the school; a validated expense is never rewritten.
 */
export async function updateExpense(
  school: SchoolContext,
  actor: Actor,
  expenseId: string,
  change: Partial<Omit<ExpenseInput, 'schoolYearId'>>,
  correlationId: string,
): Promise<Expense> {
  if (!school.expenseEditEnabled)
    throw new AppError('EXPENSE_EDIT_DISABLED', 403, 'Editing expenses is not enabled');
  return withTenant(school, async (db) => {
    const [expense] = await lockExpenses(db, [expenseId]);
    if (!expense) throw notFound();
    if (expense.status !== 'PENDING_VALIDATION')
      throw new AppError('EXPENSE_NOT_PENDING', 409, 'Only a pending expense can be edited');
    await assertYearWritable(db, expense.school_year_id);
    const next = {
      expenseTypeId: change.expenseTypeId ?? expense.expense_type_id,
      amount: change.amount ?? expense.amount,
      spentOn: change.spentOn ?? expense.spent_on,
    };
    await assertUsable(db, school, next);
    await db.query(
      `UPDATE expenses SET expense_type_id = $2, amount = $3, spent_on = $4,
              description = COALESCE($5::varchar, description),
              method = CASE WHEN $6::boolean THEN $7::varchar ELSE method END,
              updated_at = now(), updated_by = $8
        WHERE expense_id = $1`,
      [
        expenseId,
        next.expenseTypeId,
        next.amount,
        next.spentOn,
        change.description?.trim() ?? null,
        change.method !== undefined,
        change.method ?? null,
        actor.userId,
      ],
    );
    await record(db, {
      ...expenseAudit(actor, correlationId),
      action: 'UPDATE',
      entity: 'expenses',
      entityId: expenseId,
      description: 'Pending expense edited',
      beforeState: {
        expenseTypeId: expense.expense_type_id,
        amount: expense.amount,
        spentOn: expense.spent_on,
      },
      afterState: next,
    });
    return selectExpense(db, expenseId);
  });
}

/**
 * Validates a batch of expenses (US-28): all of them, or none when one is no longer pending.
 * Each validated expense takes its amount out of the cash.
 */
export async function validateExpenses(
  school: SchoolContext,
  actor: Actor,
  expenseIds: string[],
  correlationId: string,
): Promise<{ validated: number }> {
  return withTenant(school, async (db) => {
    const expenses = await lockExpenses(db, expenseIds);
    for (const yearId of new Set(expenses.map((expense) => expense.school_year_id)))
      await assertYearWritable(db, yearId);
    if (expenses.some((expense) => expense.status !== 'PENDING_VALIDATION'))
      throw new AppError('EXPENSE_NOT_PENDING', 409, 'An expense is no longer pending');
    for (const expense of expenses) {
      await db.query(
        `UPDATE expenses SET status = 'VALIDATED', validated_at = now(), validated_by = $2,
                updated_at = now(), updated_by = $2 WHERE expense_id = $1`,
        [expense.expense_id, actor.userId],
      );
      await db.query(
        `INSERT INTO cash_movements (school_year_id, direction, category, amount, currency_code,
                                     method, occurred_on, is_backdated, source_type, source_id,
                                     description, status, created_by, updated_by)
         VALUES ($1, 'OUT', 'EXPENSE', $2, $3, $4, $5::date,
                 $5::date < (now() AT TIME ZONE $6)::date, 'EXPENSE', $7, $8, 'VALIDATED', $9, $9)`,
        [
          expense.school_year_id,
          expense.amount,
          expense.currency_code,
          expense.method,
          expense.spent_on,
          school.timezone,
          expense.expense_id,
          `Expense on account ${expense.account_code}`,
          actor.userId,
        ],
      );
      await record(db, {
        ...expenseAudit(actor, correlationId),
        action: 'STATUS_CHANGE',
        entity: 'expenses',
        entityId: expense.expense_id,
        description: 'Expense validated',
        beforeState: { status: 'PENDING_VALIDATION' },
        afterState: { status: 'VALIDATED', amount: expense.amount },
      });
    }
    return { validated: expenses.length };
  });
}

/**
 * Undoes an expense, with its reason (rules.md section 16). Pending, it is CANCELLED by who
 * records expenses. Validated, it is REVERSED by who validates them: the money comes back to
 * the cash through an opposite movement, and nothing is rewritten.
 */
export async function cancelExpense(
  school: SchoolContext,
  actor: Actor,
  expenseId: string,
  reason: string,
  correlationId: string,
): Promise<Expense> {
  return withTenant(school, async (db) => {
    const [expense] = await lockExpenses(db, [expenseId]);
    if (!expense) throw notFound();
    const isReversal = expense.status === 'VALIDATED';
    if (!isReversal && expense.status !== 'PENDING_VALIDATION')
      throw new AppError('EXPENSE_CLOSED', 409, 'The expense is already cancelled or reversed');
    authorize(actor, isReversal ? 'EXPENSE_VALIDATE' : 'EXPENSE_MANAGE');
    await assertYearWritable(db, expense.school_year_id);
    const status: ExpenseStatus = isReversal ? 'REVERSED' : 'CANCELLED';
    await db.query(
      `UPDATE expenses SET status = $2, closed_at = now(), closed_by = $3, close_reason = $4,
              updated_at = now(), updated_by = $3 WHERE expense_id = $1`,
      [expenseId, status, actor.userId, reason.trim()],
    );
    if (isReversal)
      await db.query(
        `INSERT INTO cash_movements (school_year_id, direction, category, amount, currency_code,
                                     method, occurred_on, source_type, source_id, description,
                                     status, created_by, updated_by)
         VALUES ($1, 'IN', 'EXPENSE_REVERSAL', $2, $3, $4, (now() AT TIME ZONE $5)::date,
                 'EXPENSE_REVERSAL', $6, $7, 'VALIDATED', $8, $8)`,
        [
          expense.school_year_id,
          expense.amount,
          expense.currency_code,
          expense.method,
          school.timezone,
          expenseId,
          `Reversal of an expense on account ${expense.account_code}`,
          actor.userId,
        ],
      );
    await record(db, {
      ...expenseAudit(actor, correlationId),
      action: isReversal ? 'REVERSAL' : 'STATUS_CHANGE',
      entity: 'expenses',
      entityId: expenseId,
      description: isReversal ? 'Validated expense reversed' : 'Pending expense cancelled',
      reason: reason.trim(),
      beforeState: { status: expense.status },
      afterState: { status, amount: expense.amount },
    });
    return selectExpense(db, expenseId);
  });
}

export interface ExpenseFilter {
  schoolYearId?: string;
  status?: ExpenseStatus;
  expenseTypeId?: string;
  from?: string;
  to?: string;
  search?: string;
}

function where(filter: ExpenseFilter, countedOnly = false): { sql: string; values: unknown[] } {
  const filters: string[] = [];
  const values: unknown[] = [];
  const add = (sql: string, value: unknown): void => {
    values.push(value);
    filters.push(sql.replaceAll('?', `$${values.length}`));
  };
  if (filter.schoolYearId) add('x.school_year_id = ?', filter.schoolYearId);
  if (filter.status) add('x.status = ?', filter.status);
  else if (countedOnly) filters.push(`x.status IN ('PENDING_VALIDATION', 'VALIDATED')`);
  if (filter.expenseTypeId) add('x.expense_type_id = ?', filter.expenseTypeId);
  if (filter.from) add('x.spent_on >= ?::date', filter.from);
  if (filter.to) add('x.spent_on <= ?::date', filter.to);
  if (filter.search?.trim())
    add(
      '(x.description ILIKE ? OR t.name ILIKE ? OR t.account_code ILIKE ?)',
      `%${filter.search.trim().replace(/[\\%_]/g, '\\$&')}%`,
    );
  return { sql: filters.length ? `WHERE ${filters.join(' AND ')}` : '', values };
}

const SORTS = {
  spentOn: 'x.spent_on',
  amount: 'x.amount',
  type: 't.account_code',
  status: 'x.status',
} as const;
export type ExpenseSort = keyof typeof SORTS;

export interface ExpenseQuery extends ExpenseFilter {
  sort?: ExpenseSort;
  direction?: 'asc' | 'desc';
  page: number;
  pageSize: number;
  exportFormat?: 'COPY' | 'CSV' | 'XLSX' | 'PDF' | 'PRINT';
}

/** Expenses, the latest first: the list the entry and the validation read (US-27, US-28). */
export async function listExpenses(
  school: SchoolContext,
  actor: Actor,
  query: ExpenseQuery,
  correlationId: string,
): Promise<{
  items: Expense[];
  total: number;
  totalAmount: string;
  currencyCode: string;
  editEnabled: boolean;
}> {
  return withTenant(school, async (db) => {
    const filter = where(query);
    const direction = query.direction === 'asc' ? 'ASC' : 'DESC';
    const order = `${SORTS[query.sort ?? 'spentOn']} ${direction}, x.created_at DESC`;
    const counted = await db.query<{ total: number; total_amount: string }>(
      `SELECT count(*)::int AS total, COALESCE(sum(x.amount), 0)::numeric(14,2)::text AS total_amount
         FROM expenses x JOIN expense_types t ON t.expense_type_id = x.expense_type_id
         ${filter.sql}`,
      filter.values,
    );
    const limit = query.exportFormat ? EXPORT_ROW_LIMIT : query.pageSize;
    const offset = query.exportFormat ? 0 : (query.page - 1) * query.pageSize;
    const rows = await db.query<ExpenseRow>(
      `${SELECT} ${FROM} ${filter.sql} ORDER BY ${order} LIMIT ${limit} OFFSET ${offset}`,
      filter.values,
    );
    if (query.exportFormat)
      await record(db, {
        ...expenseAudit(actor, correlationId),
        action: 'EXPORT',
        entity: 'expenses',
        description: 'List of expenses exported',
        afterState: {
          format: query.exportFormat,
          rowCount: rows.rows.length,
          status: query.status ?? null,
          from: query.from ?? null,
          to: query.to ?? null,
        },
      });
    return {
      items: rows.rows.map(toExpense),
      total: counted.rows[0]?.total ?? 0,
      totalAmount: counted.rows[0]?.total_amount ?? '0.00',
      currencyCode: school.currencyCode,
      editEnabled: school.expenseEditEnabled,
    };
  });
}

export interface ExpenseStats {
  currencyCode: string;
  count: number;
  totalAmount: string;
  validatedAmount: string;
  pendingAmount: string;
  averageAmount: string;
  largestAmount: string;
  /** By day when the range holds within 31 days, by month otherwise. */
  evolution: { period: string; amount: string }[];
  byType: {
    expenseTypeId: string;
    accountCode: string;
    name: string;
    count: number;
    amount: string;
  }[];
  top: {
    expenseId: string;
    description: string;
    spentOn: string;
    typeName: string;
    amount: string;
  }[];
}

/**
 * Analysis of the expenses of a range (US-29). Cancelled and reversed expenses do not count
 * unless the status filter asks for them.
 */
export async function expenseStats(
  school: SchoolContext,
  filter: ExpenseFilter,
): Promise<ExpenseStats> {
  return withTenant(school, async (db) => {
    const scope = where(filter, true);
    const from = `FROM expenses x JOIN expense_types t ON t.expense_type_id = x.expense_type_id
      ${scope.sql}`;
    const money = (sql: string): string => `COALESCE(${sql}, 0)::numeric(14,2)::text`;
    const totals = await db.query<{
      count: number;
      total: string;
      validated: string;
      pending: string;
      average: string;
      largest: string;
      span_days: number | null;
    }>(
      `SELECT count(*)::int AS count, ${money('sum(x.amount)')} AS total,
              ${money(`sum(x.amount) FILTER (WHERE x.status = 'VALIDATED')`)} AS validated,
              ${money(`sum(x.amount) FILTER (WHERE x.status = 'PENDING_VALIDATION')`)} AS pending,
              ${money('avg(x.amount)')} AS average, ${money('max(x.amount)')} AS largest,
              (max(x.spent_on) - min(x.spent_on))::int AS span_days
         ${from}`,
      scope.values,
    );
    const head = totals.rows[0];
    const byDay = (head?.span_days ?? 0) <= 31;
    const evolution = await db.query<{ period: string; amount: string }>(
      `SELECT to_char(x.spent_on, '${byDay ? 'YYYY-MM-DD' : 'YYYY-MM'}') AS period,
              sum(x.amount)::numeric(14,2)::text AS amount
         ${from} GROUP BY 1 ORDER BY 1`,
      scope.values,
    );
    const byType = await db.query<{
      expense_type_id: string;
      account_code: string;
      name: string;
      count: number;
      amount: string;
    }>(
      `SELECT t.expense_type_id, t.account_code, t.name, count(*)::int AS count,
              sum(x.amount)::numeric(14,2)::text AS amount
         ${from} GROUP BY t.expense_type_id, t.account_code, t.name
        ORDER BY sum(x.amount) DESC, t.account_code`,
      scope.values,
    );
    const top = await db.query<{
      expense_id: string;
      description: string;
      spent_on: string;
      type_name: string;
      amount: string;
    }>(
      `SELECT x.expense_id, x.description, to_char(x.spent_on, 'YYYY-MM-DD') AS spent_on,
              t.name AS type_name, x.amount::text
         ${from} ORDER BY x.amount DESC, x.spent_on DESC LIMIT 5`,
      scope.values,
    );
    return {
      currencyCode: school.currencyCode,
      count: head?.count ?? 0,
      totalAmount: head?.total ?? '0.00',
      validatedAmount: head?.validated ?? '0.00',
      pendingAmount: head?.pending ?? '0.00',
      averageAmount: head?.average ?? '0.00',
      largestAmount: head?.largest ?? '0.00',
      evolution: evolution.rows,
      byType: byType.rows.map((row) => ({
        expenseTypeId: row.expense_type_id,
        accountCode: row.account_code,
        name: row.name,
        count: row.count,
        amount: row.amount,
      })),
      top: top.rows.map((row) => ({
        expenseId: row.expense_id,
        description: row.description,
        spentOn: row.spent_on,
        typeName: row.type_name,
        amount: row.amount,
      })),
    };
  });
}

/** Expenses of a year still waiting for their validation: a year never closes with them. */
export async function countPendingExpenses(db: Db, schoolYearId: string): Promise<number> {
  const found = await db.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM expenses
      WHERE school_year_id = $1 AND status = 'PENDING_VALIDATION'`,
    [schoolYearId],
  );
  return found.rows[0]?.count ?? 0;
}
