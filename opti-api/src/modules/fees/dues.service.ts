import { type SchoolContext } from '../../common/auth/school-context.js';
import { notFound } from '../../common/errors/app-error.js';
import { fromCents, toCents } from '../../common/money.js';
import { type Db, withTenant } from '../../db/tenant.js';
import { serviceCharges } from '../services/service-charges.js';
import {
  type FeeCategory,
  SERVICE_FEE_CATEGORIES,
  type ServiceFeeCategory,
} from './fee.service.js';

export type LineSituation = 'EXEMPT' | 'SETTLED' | 'PARTIAL' | 'UNPAID';

/** One fee type an enrollment owes; every amount is a decimal string (rules.md section 16). */
export interface DueLine {
  feeTypeId: string;
  name: string;
  category: FeeCategory;
  dueOn: string | null;
  grossAmount: string;
  waivedAmount: string;
  penaltyAmount: string;
  /** gross - waived + penalty. */
  expectedAmount: string;
  /** Validated payments only: what the recovery counts. */
  paidAmount: string;
  /** Payments recorded and not yet validated. */
  pendingAmount: string;
  /** What can still be collected: expected - paid - pending, never below zero. */
  remainingAmount: string;
  situation: LineSituation;
}

export interface EnrollmentDues {
  enrollmentId: string;
  studentId: string;
  schoolYearId: string;
  classId: string;
  currencyCode: string;
  lines: DueLine[];
  totals: {
    grossAmount: string;
    waivedAmount: string;
    penaltyAmount: string;
    expectedAmount: string;
    paidAmount: string;
    pendingAmount: string;
    remainingAmount: string;
  };
}

interface LineRow {
  fee_type_id: string;
  name: string;
  category: FeeCategory;
  due_on: string | null;
  gross: string;
  waived: string;
  penalty: string;
  expected: string;
  paid: string;
  pending: string;
  remaining: string;
  situation: LineSituation;
}

/**
 * Amounts of the lines of the view, computed by PostgreSQL in exact decimals. The situation
 * follows the validated payments: a line fully waived is EXEMPT.
 */
export const LINE_AMOUNTS = `
  l.gross_amount::text AS gross,
  l.waived_amount::text AS waived,
  l.penalty_amount::text AS penalty,
  (l.gross_amount - l.waived_amount + l.penalty_amount)::text AS expected,
  l.paid_amount::text AS paid,
  l.pending_amount::text AS pending,
  GREATEST(l.gross_amount - l.waived_amount + l.penalty_amount - l.paid_amount - l.pending_amount, 0)::text
    AS remaining,
  CASE
    WHEN l.gross_amount - l.waived_amount + l.penalty_amount <= 0 THEN 'EXEMPT'
    WHEN l.paid_amount >= l.gross_amount - l.waived_amount + l.penalty_amount THEN 'SETTLED'
    WHEN l.paid_amount > 0 THEN 'PARTIAL'
    ELSE 'UNPAID'
  END AS situation`;

const toLine = (row: LineRow): DueLine => ({
  feeTypeId: row.fee_type_id,
  name: row.name,
  category: row.category,
  dueOn: row.due_on,
  grossAmount: row.gross,
  waivedAmount: row.waived,
  penaltyAmount: row.penalty,
  expectedAmount: row.expected,
  paidAmount: row.paid,
  pendingAmount: row.pending,
  remainingAmount: row.remaining,
  situation: row.situation,
});

/** Day of the school, for what the services owe up to it. */
export async function schoolToday(db: Db, timezone: string): Promise<string> {
  const found = await db.query<{ today: string }>(
    `SELECT to_char((now() AT TIME ZONE $1)::date, 'YYYY-MM-DD') AS today`,
    [timezone],
  );
  return found.rows[0]?.today ?? new Date().toISOString().slice(0, 10);
}

const situationOf = (expected: bigint, paid: bigint): LineSituation => {
  if (expected <= 0n) return 'EXEMPT';
  if (paid >= expected) return 'SETTLED';
  return paid > 0n ? 'PARTIAL' : 'UNPAID';
};

/**
 * Lines of the services of an enrollment (Lot 6): one per service, owing what its
 * subscriptions and check-ins give up to today, paid through the fee type of the service. A
 * service never subscribed, or whose first period has not started yet, gives no line.
 */
export async function serviceDueLines(
  db: Db,
  enrollmentId: string,
  schoolYearId: string,
  today: string,
): Promise<DueLine[]> {
  const charges = await serviceCharges(db, enrollmentId, today);
  const feeTypes = await db.query<{
    fee_type_id: string;
    name: string;
    category: ServiceFeeCategory;
    paid: string;
    pending: string;
  }>(
    `SELECT ft.fee_type_id, ft.name, ft.category,
            COALESCE(sum(a.amount) FILTER (WHERE p.status = 'VALIDATED'), 0)::text AS paid,
            COALESCE(sum(a.amount) FILTER (WHERE p.status = 'PENDING_VALIDATION'), 0)::text
              AS pending
       FROM fee_types ft
       LEFT JOIN (payment_allocations a
                  JOIN payments p ON p.payment_id = a.payment_id AND p.enrollment_id = $2)
              ON a.fee_type_id = ft.fee_type_id
      WHERE ft.school_year_id = $1 AND ft.category = ANY($3::varchar[])
      GROUP BY ft.fee_type_id, ft.name, ft.category`,
    [schoolYearId, enrollmentId, [...SERVICE_FEE_CATEGORIES]],
  );
  const lines: DueLine[] = [];
  for (const category of SERVICE_FEE_CATEGORIES) {
    const feeType = feeTypes.rows.find((row) => row.category === category);
    if (!feeType) continue;
    const expected = charges
      .filter((charge) => charge.service === category)
      .reduce((sum, charge) => sum + toCents(charge.amount), 0n);
    const paid = toCents(feeType.paid);
    const pending = toCents(feeType.pending);
    if (expected === 0n && paid === 0n && pending === 0n) continue;
    const remaining = expected - paid - pending;
    lines.push({
      feeTypeId: feeType.fee_type_id,
      name: feeType.name,
      category,
      dueOn: null,
      grossAmount: fromCents(expected),
      waivedAmount: '0.00',
      penaltyAmount: '0.00',
      expectedAmount: fromCents(expected),
      paidAmount: fromCents(paid),
      pendingAmount: fromCents(pending),
      remainingAmount: fromCents(remaining > 0n ? remaining : 0n),
      situation: situationOf(expected, paid),
    });
  }
  return lines;
}

const add = (a: string, b: string): string => fromCents(toCents(a) + toCents(b));

/**
 * Fee lines of an enrollment, in the order of the fee types, then the services (US-20). Read
 * inside a transaction; the services owe up to the day of the school.
 */
export async function selectDues(
  db: Db,
  enrollmentId: string,
  timezone: string,
): Promise<EnrollmentDues | null> {
  const enrollment = await db.query<{
    student_id: string;
    school_year_id: string;
    class_id: string;
  }>('SELECT student_id, school_year_id, class_id FROM enrollments WHERE enrollment_id = $1', [
    enrollmentId,
  ]);
  const found = enrollment.rows[0];
  if (!found) return null;
  const lines = await db.query<LineRow>(
    `SELECT l.fee_type_id, ft.name, l.category, to_char(l.due_on, 'YYYY-MM-DD') AS due_on,
            ${LINE_AMOUNTS}
       FROM enrollment_fee_lines l
       JOIN fee_types ft ON ft.fee_type_id = l.fee_type_id
      WHERE l.enrollment_id = $1
      ORDER BY ft.sort_order, lower(ft.name)`,
    [enrollmentId],
  );
  const totals = await db.query<{
    gross: string;
    waived: string;
    penalty: string;
    expected: string;
    paid: string;
    pending: string;
    remaining: string;
  }>(
    `SELECT COALESCE(sum(l.gross_amount), 0)::numeric(14,2)::text AS gross,
            COALESCE(sum(l.waived_amount), 0)::numeric(14,2)::text AS waived,
            COALESCE(sum(l.penalty_amount), 0)::numeric(14,2)::text AS penalty,
            COALESCE(sum(l.gross_amount - l.waived_amount + l.penalty_amount), 0)::numeric(14,2)::text
              AS expected,
            COALESCE(sum(l.paid_amount), 0)::numeric(14,2)::text AS paid,
            COALESCE(sum(l.pending_amount), 0)::numeric(14,2)::text AS pending,
            COALESCE(sum(GREATEST(l.gross_amount - l.waived_amount + l.penalty_amount
                                  - l.paid_amount - l.pending_amount, 0)), 0)::numeric(14,2)::text
              AS remaining
       FROM enrollment_fee_lines l WHERE l.enrollment_id = $1`,
    [enrollmentId],
  );
  const sum = totals.rows[0];
  const services = await serviceDueLines(
    db,
    enrollmentId,
    found.school_year_id,
    await schoolToday(db, timezone),
  );
  const withServices = (base: string | undefined, pick: (line: DueLine) => string): string =>
    services.reduce((total, line) => add(total, pick(line)), base ?? '0.00');
  return {
    enrollmentId,
    studentId: found.student_id,
    schoolYearId: found.school_year_id,
    classId: found.class_id,
    currencyCode: '',
    lines: [...lines.rows.map(toLine), ...services],
    totals: {
      grossAmount: withServices(sum?.gross, (line) => line.grossAmount),
      waivedAmount: sum?.waived ?? '0.00',
      penaltyAmount: sum?.penalty ?? '0.00',
      expectedAmount: withServices(sum?.expected, (line) => line.expectedAmount),
      paidAmount: withServices(sum?.paid, (line) => line.paidAmount),
      pendingAmount: withServices(sum?.pending, (line) => line.pendingAmount),
      remainingAmount: withServices(sum?.remaining, (line) => line.remainingAmount),
    },
  };
}

/** What an enrollment owes, line by line, with prorata, waivers and penalty included (US-20). */
export async function getEnrollmentDues(
  school: SchoolContext,
  enrollmentId: string,
): Promise<EnrollmentDues> {
  const dues = await withTenant(school, (db) => selectDues(db, enrollmentId, school.timezone));
  if (!dues) throw notFound();
  return { ...dues, currencyCode: school.currencyCode };
}
