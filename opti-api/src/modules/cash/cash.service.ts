import { record } from '../../common/audit/audit.js';
import { type Actor } from '../../common/auth/authorize.js';
import { type SchoolContext } from '../../common/auth/school-context.js';
import { withTenant } from '../../db/tenant.js';
import { EXPORT_ROW_LIMIT } from '../structure/class.service.js';

export type Direction = 'IN' | 'OUT';
export type MovementStatus = 'PENDING' | 'VALIDATED' | 'CANCELLED';

export interface CashMovement {
  cashMovementId: string;
  direction: Direction;
  category: string;
  amount: string;
  method: string | null;
  occurredOn: string;
  isBackdated: boolean;
  description: string;
  status: MovementStatus;
  agent: string;
}

interface MovementRow {
  cash_movement_id: string;
  direction: Direction;
  category: string;
  amount: string;
  method: string | null;
  occurred_on: string;
  is_backdated: boolean;
  description: string;
  status: MovementStatus;
  agent: string;
}

const MOVEMENT_SELECT = `SELECT m.cash_movement_id, m.direction, m.category, m.amount::text,
    m.method, to_char(m.occurred_on, 'YYYY-MM-DD') AS occurred_on, m.is_backdated, m.description,
    m.status, concat_ws(' ', a.first_name, a.last_name) AS agent
  FROM cash_movements m LEFT JOIN users a ON a.user_id = m.created_by`;

const toMovement = (row: MovementRow): CashMovement => ({
  cashMovementId: row.cash_movement_id,
  direction: row.direction,
  category: row.category,
  amount: row.amount,
  method: row.method,
  occurredOn: row.occurred_on,
  isBackdated: row.is_backdated,
  description: row.description,
  status: row.status,
  agent: row.agent,
});

interface Flow {
  inAmount: string;
  outAmount: string;
}

export interface CashSummary {
  currencyCode: string;
  /** Validated entries less validated exits, recomputed on every read (rules.md section 16). */
  balance: string;
  /** Receipts recorded and still waiting for their validation: not in the balance. */
  pendingInAmount: string;
  today: Flow;
  month: Flow;
  byCategory: { category: string; direction: Direction; amount: string }[];
  byMethod: { method: string | null; amount: string }[];
  monthly: ({ month: string } & Flow)[];
  lastMovements: CashMovement[];
}

const SUM_IN = "COALESCE(sum(amount) FILTER (WHERE direction = 'IN'), 0)::numeric(14,2)";
const SUM_OUT = "COALESCE(sum(amount) FILTER (WHERE direction = 'OUT'), 0)::numeric(14,2)";

/** The cash register of a school year (US-22): only validated movements make the balance. */
export function getCashSummary(school: SchoolContext, schoolYearId: string): Promise<CashSummary> {
  return withTenant(school, async (db) => {
    const totals = await db.query<{
      balance: string;
      pending_in: string;
      today_in: string;
      today_out: string;
      month_in: string;
      month_out: string;
    }>(
      `SELECT
         (COALESCE(sum(amount) FILTER (WHERE direction = 'IN' AND status = 'VALIDATED'), 0)
          - COALESCE(sum(amount) FILTER (WHERE direction = 'OUT' AND status = 'VALIDATED'), 0)
         )::numeric(14,2)::text AS balance,
         COALESCE(sum(amount) FILTER (WHERE direction = 'IN' AND status = 'PENDING'), 0)
           ::numeric(14,2)::text AS pending_in,
         COALESCE(sum(amount) FILTER (WHERE direction = 'IN' AND status = 'VALIDATED'
                                        AND occurred_on = t.today), 0)::numeric(14,2)::text AS today_in,
         COALESCE(sum(amount) FILTER (WHERE direction = 'OUT' AND status = 'VALIDATED'
                                        AND occurred_on = t.today), 0)::numeric(14,2)::text AS today_out,
         COALESCE(sum(amount) FILTER (WHERE direction = 'IN' AND status = 'VALIDATED'
           AND date_trunc('month', occurred_on) = date_trunc('month', t.today)), 0)
           ::numeric(14,2)::text AS month_in,
         COALESCE(sum(amount) FILTER (WHERE direction = 'OUT' AND status = 'VALIDATED'
           AND date_trunc('month', occurred_on) = date_trunc('month', t.today)), 0)
           ::numeric(14,2)::text AS month_out
       FROM (SELECT (now() AT TIME ZONE $2)::date AS today) t
       LEFT JOIN cash_movements ON school_year_id = $1
       GROUP BY t.today`,
      [schoolYearId, school.timezone],
    );
    const validated = "school_year_id = $1 AND status = 'VALIDATED'";
    const byCategory = await db.query<{ category: string; direction: Direction; amount: string }>(
      `SELECT category, direction, sum(amount)::numeric(14,2)::text AS amount
         FROM cash_movements WHERE ${validated} GROUP BY category, direction
        ORDER BY direction, category`,
      [schoolYearId],
    );
    const byMethod = await db.query<{ method: string | null; amount: string }>(
      `SELECT method, sum(amount)::numeric(14,2)::text AS amount
         FROM cash_movements WHERE ${validated} AND direction = 'IN'
        GROUP BY method ORDER BY method NULLS LAST`,
      [schoolYearId],
    );
    const monthly = await db.query<{ month: string; in_amount: string; out_amount: string }>(
      `SELECT to_char(occurred_on, 'YYYY-MM') AS month, ${SUM_IN}::text AS in_amount,
              ${SUM_OUT}::text AS out_amount
         FROM cash_movements WHERE ${validated} GROUP BY 1 ORDER BY 1`,
      [schoolYearId],
    );
    const last = await db.query<MovementRow>(
      `${MOVEMENT_SELECT} WHERE m.school_year_id = $1
        ORDER BY m.created_at DESC, m.cash_movement_id LIMIT 8`,
      [schoolYearId],
    );
    const sum = totals.rows[0];
    return {
      currencyCode: school.currencyCode,
      balance: sum?.balance ?? '0.00',
      pendingInAmount: sum?.pending_in ?? '0.00',
      today: { inAmount: sum?.today_in ?? '0.00', outAmount: sum?.today_out ?? '0.00' },
      month: { inAmount: sum?.month_in ?? '0.00', outAmount: sum?.month_out ?? '0.00' },
      byCategory: byCategory.rows,
      byMethod: byMethod.rows,
      monthly: monthly.rows.map((row) => ({
        month: row.month,
        inAmount: row.in_amount,
        outAmount: row.out_amount,
      })),
      lastMovements: last.rows.map(toMovement),
    };
  });
}

const SORTS = {
  occurredOn: 'm.occurred_on',
  amount: 'm.amount',
  category: 'm.category',
  direction: 'm.direction',
  status: 'm.status',
} as const;
export type MovementSort = keyof typeof SORTS;

export interface MovementQuery {
  schoolYearId: string;
  from?: string;
  to?: string;
  direction?: Direction;
  status?: MovementStatus;
  search?: string;
  sort?: MovementSort;
  sortDirection?: 'asc' | 'desc';
  page: number;
  pageSize: number;
  exportFormat?: 'COPY' | 'CSV' | 'XLSX' | 'PDF' | 'PRINT';
}

/** Journal of the movements of a period, with the totals by type of the filtered rows (US-23). */
export async function listMovements(
  school: SchoolContext,
  actor: Actor,
  query: MovementQuery,
  correlationId: string,
): Promise<{
  items: CashMovement[];
  total: number;
  currencyCode: string;
  totals: { category: string; direction: Direction; count: number; amount: string }[];
}> {
  return withTenant(school, async (db) => {
    const filters = ['m.school_year_id = $1'];
    const values: unknown[] = [query.schoolYearId];
    const add = (sql: string, value: unknown): void => {
      values.push(value);
      filters.push(sql.replace('?', `$${values.length}`));
    };
    if (query.from) add('m.occurred_on >= ?::date', query.from);
    if (query.to) add('m.occurred_on <= ?::date', query.to);
    if (query.direction) add('m.direction = ?', query.direction);
    if (query.status) add('m.status = ?', query.status);
    if (query.search?.trim())
      add('m.description ILIKE ?', `%${query.search.trim().replace(/[\\%_]/g, '\\$&')}%`);
    const where = `WHERE ${filters.join(' AND ')}`;
    const direction = query.sortDirection === 'asc' ? 'ASC' : 'DESC';
    const order = query.sort
      ? `${SORTS[query.sort]} ${direction}, m.created_at DESC`
      : 'm.occurred_on DESC, m.created_at DESC';
    const totals = await db.query<{
      category: string;
      direction: Direction;
      count: number;
      amount: string;
    }>(
      `SELECT m.category, m.direction, count(*)::int AS count,
              sum(m.amount)::numeric(14,2)::text AS amount
         FROM cash_movements m ${where} GROUP BY m.category, m.direction
        ORDER BY m.direction, m.category`,
      values,
    );
    const limit = query.exportFormat ? EXPORT_ROW_LIMIT : query.pageSize;
    const offset = query.exportFormat ? 0 : (query.page - 1) * query.pageSize;
    const rows = await db.query<MovementRow>(
      `${MOVEMENT_SELECT} ${where} ORDER BY ${order} LIMIT ${limit} OFFSET ${offset}`,
      values,
    );
    if (query.exportFormat)
      await record(db, {
        action: 'EXPORT',
        entity: 'cash_movements',
        actorId: actor.userId,
        actorKind: 'SCHOOL_USER',
        dataClass: 'D1_OPERATIONAL',
        description: 'Journal of cash movements exported',
        afterState: {
          format: query.exportFormat,
          rowCount: rows.rows.length,
          schoolYearId: query.schoolYearId,
          from: query.from ?? null,
          to: query.to ?? null,
          direction: query.direction ?? null,
          status: query.status ?? null,
        },
        correlationId,
      });
    return {
      items: rows.rows.map(toMovement),
      total: totals.rows.reduce((sum, row) => sum + row.count, 0),
      currencyCode: school.currencyCode,
      totals: totals.rows,
    };
  });
}
