import { type Actor } from '../../common/auth/authorize.js';
import { type SchoolContext } from '../../common/auth/school-context.js';
import { AppError, notFound } from '../../common/errors/app-error.js';
import { type Db, withTenant } from '../../db/tenant.js';
import { countOpenPeriods } from '../academics/grading.service.js';
import { countPendingExpenses } from '../expenses/expense.service.js';
import { schoolToday } from '../fees/dues.service.js';
import { countPendingPayments } from '../payments/payment.service.js';
import { payrollClosingFigures } from '../payroll/payroll.service.js';
import { countNotReenrolled } from '../students/reenrollment.service.js';
import { applyYearStatus, lockYears, type SchoolYear, type YearStatus } from './year.service.js';

/** A point of the closing of a year (step 7.4), in the order the operation goes. */
export type ClosingCode =
  | 'PENDING_PAYMENTS'
  | 'PENDING_EXPENSES'
  | 'OPEN_PERIODS'
  | 'UNPAID_LAST_MONTH'
  | 'PENDING_ADVANCES'
  | 'NOT_REENROLLED'
  | 'BEFORE_END_DATE';

export interface ClosingItem {
  code: ClosingCode;
  count: number;
  /** Blocking points forbid the closing; the others are warned about. */
  isBlocking: boolean;
}

export interface ClosingCheck {
  schoolYearId: string;
  label: string;
  status: YearStatus;
  endsOn: string;
  /** Last month of the year: the pay of that month is checked. */
  lastMonth: string;
  canClose: boolean;
  items: ClosingItem[];
}

/**
 * What a year leaves open before its closing (step 7.4): receipts and expenses still waiting
 * and grading periods still open block it, since a closed year is read-only for good; the pay
 * of the last month, the advances, the re-enrollments and an early date are warned about.
 * Each module counts its own data.
 */
async function inspect(db: Db, schoolYearId: string, today: string): Promise<ClosingCheck> {
  const found = await db.query<{
    label: string;
    status: YearStatus;
    ends_on: string;
    last_month: string;
  }>(
    `SELECT label, status, to_char(ends_on, 'YYYY-MM-DD') AS ends_on,
            to_char(ends_on, 'YYYY-MM') AS last_month
       FROM school_years WHERE school_year_id = $1`,
    [schoolYearId],
  );
  const year = found.rows[0];
  if (!year) throw notFound();
  const payroll = await payrollClosingFigures(db, schoolYearId, year.last_month);
  const counts: [ClosingCode, number, boolean][] = [
    ['PENDING_PAYMENTS', await countPendingPayments(db, schoolYearId), true],
    ['PENDING_EXPENSES', await countPendingExpenses(db, schoolYearId), true],
    ['OPEN_PERIODS', await countOpenPeriods(db, schoolYearId), true],
    ['UNPAID_LAST_MONTH', payroll.unpaidStaff, false],
    ['PENDING_ADVANCES', payroll.pendingAdvances, false],
    ['NOT_REENROLLED', await countNotReenrolled(db, schoolYearId), false],
    ['BEFORE_END_DATE', today < year.ends_on ? 1 : 0, false],
  ];
  const items = counts
    .filter(([, count]) => count > 0)
    .map(([code, count, isBlocking]) => ({ code, count, isBlocking }));
  return {
    schoolYearId,
    label: year.label,
    status: year.status,
    endsOn: year.ends_on,
    lastMonth: year.last_month,
    canClose: year.status === 'OPEN' && !items.some((item) => item.isBlocking),
    items,
  };
}

/** The points of the closing of a year, for the screen that prepares it. */
export const closingCheck = (school: SchoolContext, schoolYearId: string): Promise<ClosingCheck> =>
  withTenant(school, async (db) =>
    inspect(db, schoolYearId, await schoolToday(db, school.timezone)),
  );

/**
 * Closes the open year with its reason, unless a point still blocks it. The check runs under the
 * lock of the years, in the transaction of the closing: a receipt recorded meanwhile waits for it,
 * then finds the year closed.
 */
export function closeYear(
  school: SchoolContext,
  actor: Actor,
  schoolYearId: string,
  reason: string,
  correlationId: string,
): Promise<SchoolYear> {
  return withTenant(school, async (db) => {
    await lockYears(db);
    const check = await inspect(db, schoolYearId, await schoolToday(db, school.timezone));
    const blockers = check.items.filter((item) => item.isBlocking);
    if (check.status === 'OPEN' && blockers.length)
      throw new AppError('SCHOOL_YEAR_CLOSE_BLOCKED', 409, 'The year still has open operations', {
        blockers,
      });
    return applyYearStatus(db, actor, schoolYearId, { to: 'CLOSED', reason }, correlationId);
  });
}
