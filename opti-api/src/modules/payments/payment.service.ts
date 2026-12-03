import { record } from '../../common/audit/audit.js';
import { type Actor, authorize } from '../../common/auth/authorize.js';
import { type SchoolContext } from '../../common/auth/school-context.js';
import { AppError, notFound } from '../../common/errors/app-error.js';
import { fromCents, toCents } from '../../common/money.js';
import { type Db, withTenant } from '../../db/tenant.js';
import { selectDues } from '../fees/dues.service.js';
import { EXPORT_ROW_LIMIT } from '../structure/class.service.js';
import { assertYearWritable } from '../structure/year.service.js';
import { yearCode } from '../students/registration-number.js';

export const PAYMENT_METHODS = ['CASH', 'BANK_TRANSFER', 'MOBILE_MONEY'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const PAYMENT_STATUSES = [
  'PENDING_VALIDATION',
  'VALIDATED',
  'CANCELLED',
  'REVERSED',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

// A payment names a student: identifiers and amounts only in the audit log.
const paymentAudit = (actor: Actor, correlationId: string) => ({
  actorId: actor.userId,
  actorKind: 'SCHOOL_USER' as const,
  dataClass: 'D2_PERSONAL' as const,
  correlationId,
});

/** Receipt number of a school year: R, two-digit year, rank on six digits (R26-000123). */
export const formatReceiptNumber = (code: string, rank: number): string =>
  `R${code}-${String(rank).padStart(6, '0')}`;

export interface PaymentInput {
  enrollmentId: string;
  items: { feeTypeId: string; amount: string }[];
  method?: PaymentMethod | null;
  mobileOperator?: string | null;
  transactionReference?: string | null;
  /** A past date backdates the payment and needs a reason (US-20). */
  paidOn?: string | null;
  backdateReason?: string | null;
}

export interface Receipt {
  paymentId: string;
  receiptNumber: string;
  status: PaymentStatus;
  amount: string;
  currencyCode: string;
  method: PaymentMethod | null;
  mobileOperator: string | null;
  transactionReference: string | null;
  paidOn: string;
  isBackdated: boolean;
  recordedAt: string;
  recordedBy: string;
  validatedBy: string | null;
  closeReason: string | null;
  schoolName: string;
  schoolYearLabel: string;
  enrollmentId: string;
  studentId: string;
  studentName: string;
  registrationNumber: string;
  className: string;
  lines: { feeTypeId: string; name: string; amount: string }[];
  /** What the enrollment still owes once this receipt is counted. */
  remainingAmount: string;
}

interface ReceiptRow {
  payment_id: string;
  receipt_number: string;
  status: PaymentStatus;
  amount: string;
  currency_code: string;
  method: PaymentMethod | null;
  mobile_operator: string | null;
  transaction_reference: string | null;
  paid_on: string;
  is_backdated: boolean;
  created_at: Date;
  recorded_by: string;
  validated_by: string | null;
  close_reason: string | null;
  year_label: string;
  enrollment_id: string;
  student_id: string;
  first_name: string;
  last_name: string;
  registration_number: string;
  class_name: string;
}

async function selectReceipt(db: Db, school: SchoolContext, paymentId: string): Promise<Receipt> {
  const found = await db.query<ReceiptRow>(
    `SELECT p.payment_id, p.receipt_number, p.status, p.amount::text, p.currency_code, p.method,
            p.mobile_operator, p.transaction_reference, to_char(p.paid_on, 'YYYY-MM-DD') AS paid_on,
            p.is_backdated, p.created_at, concat_ws(' ', a.first_name, a.last_name) AS recorded_by,
            concat_ws(' ', v.first_name, v.last_name) AS validated_by, p.close_reason,
            y.label AS year_label, p.enrollment_id, e.student_id, s.first_name, s.last_name,
            s.registration_number, c.name AS class_name
       FROM payments p
       JOIN enrollments e ON e.enrollment_id = p.enrollment_id
       JOIN students s ON s.student_id = e.student_id
       JOIN classes c ON c.class_id = e.class_id
       JOIN school_years y ON y.school_year_id = p.school_year_id
       LEFT JOIN users a ON a.user_id = p.created_by
       LEFT JOIN users v ON v.user_id = p.validated_by
      WHERE p.payment_id = $1`,
    [paymentId],
  );
  const row = found.rows[0];
  if (!row) throw notFound();
  const lines = await db.query<{ fee_type_id: string; name: string; amount: string }>(
    `SELECT a.fee_type_id, ft.name, a.amount::text
       FROM payment_allocations a JOIN fee_types ft ON ft.fee_type_id = a.fee_type_id
      WHERE a.payment_id = $1 ORDER BY ft.sort_order, lower(ft.name)`,
    [paymentId],
  );
  const dues = await selectDues(db, row.enrollment_id, school.timezone);
  return {
    paymentId: row.payment_id,
    receiptNumber: row.receipt_number,
    status: row.status,
    amount: row.amount,
    currencyCode: row.currency_code,
    method: row.method,
    mobileOperator: row.mobile_operator,
    transactionReference: row.transaction_reference,
    paidOn: row.paid_on,
    isBackdated: row.is_backdated,
    recordedAt: row.created_at.toISOString(),
    recordedBy: row.recorded_by,
    validatedBy: row.validated_by || null,
    closeReason: row.close_reason,
    schoolName: school.name,
    schoolYearLabel: row.year_label,
    enrollmentId: row.enrollment_id,
    studentId: row.student_id,
    studentName: `${row.first_name} ${row.last_name}`,
    registrationNumber: row.registration_number,
    className: row.class_name,
    lines: lines.rows.map((line) => ({
      feeTypeId: line.fee_type_id,
      name: line.name,
      amount: line.amount,
    })),
    remainingAmount: dues?.totals.remainingAmount ?? '0.00',
  };
}

/** A receipt with everything its printed form shows (US-20). */
export const getReceipt = (school: SchoolContext, paymentId: string): Promise<Receipt> =>
  withTenant(school, (db) => selectReceipt(db, school, paymentId));

/** Date of the payment and whether it is backdated, by the calendar of the school. */
async function resolvePaidOn(
  db: Db,
  school: SchoolContext,
  actor: Actor,
  input: PaymentInput,
): Promise<{ paidOn: string; isBackdated: boolean }> {
  const dates = await db.query<{ today: string; days_back: number; limit_days: number }>(
    `SELECT to_char(t.today, 'YYYY-MM-DD') AS today,
            (t.today - COALESCE($2::date, t.today))::int AS days_back,
            (SELECT backdate_limit_days FROM school_profile)::int AS limit_days
       FROM (SELECT (now() AT TIME ZONE $1)::date AS today) t`,
    [school.timezone, input.paidOn ?? null],
  );
  const row = dates.rows[0];
  if (!row) throw new Error('Date of the school not read');
  if (row.days_back < 0)
    throw new AppError('PAYMENT_DATE_IN_FUTURE', 400, 'A payment is never dated in the future');
  if (row.days_back === 0) return { paidOn: row.today, isBackdated: false };
  if (!input.backdateReason?.trim())
    throw new AppError('BACKDATE_REASON_REQUIRED', 400, 'A backdated payment needs a reason');
  // Beyond the delay of the school, backdating takes the dedicated permission.
  if (row.days_back > row.limit_days) authorize(actor, 'PAYMENT_BACKDATE');
  return { paidOn: input.paidOn ?? row.today, isBackdated: true };
}

/**
 * Records a payment of one or several fees of an enrollment (US-20): amounts checked against
 * what remains owed, receipt number taken without a gap, allocations and the pending cash
 * movement written, all in one transaction serialized on the enrollment.
 */
export async function recordPayment(
  school: SchoolContext,
  actor: Actor,
  input: PaymentInput,
  correlationId: string,
): Promise<Receipt> {
  return withTenant(school, async (db) => {
    const enrollment = await db.query<{ school_year_id: string; starts_on: string }>(
      `SELECT e.school_year_id, to_char(y.starts_on, 'YYYY-MM-DD') AS starts_on
         FROM enrollments e JOIN school_years y ON y.school_year_id = e.school_year_id
        WHERE e.enrollment_id = $1 FOR UPDATE OF e`,
      [input.enrollmentId],
    );
    const target = enrollment.rows[0];
    if (!target) throw new AppError('ENROLLMENT_UNKNOWN', 400, 'Unknown enrollment');
    await assertYearWritable(db, target.school_year_id);

    const dues = await selectDues(db, input.enrollmentId, school.timezone);
    let total = 0n;
    const seen = new Set<string>();
    for (const item of input.items) {
      const line = dues?.lines.find((candidate) => candidate.feeTypeId === item.feeTypeId);
      if (!line || seen.has(item.feeTypeId))
        throw new AppError('FEE_NOT_OWED', 400, 'The enrollment does not owe this fee type');
      seen.add(item.feeTypeId);
      const cents = toCents(item.amount);
      if (cents <= 0n) throw new AppError('VALIDATION_FAILED', 400, 'Amount not positive');
      if (cents > toCents(line.remainingAmount))
        throw new AppError('PAYMENT_ABOVE_DUE', 409, 'The payment is above what remains owed', {
          feeTypeId: item.feeTypeId,
          remainingAmount: line.remainingAmount,
        });
      total += cents;
    }
    const { paidOn, isBackdated } = await resolvePaidOn(db, school, actor, input);
    const method = input.method ?? null;

    // The counter row is locked until the commit: no gap, and a rollback gives the number back.
    const counter = await db.query<{ last_value: number }>(
      `INSERT INTO receipt_sequences (school_year_id, last_value, created_by, updated_by)
       VALUES ($1, 1, $2, $2)
       ON CONFLICT (school_year_id) DO UPDATE
         SET last_value = receipt_sequences.last_value + 1, updated_at = now(),
             updated_by = EXCLUDED.updated_by
       RETURNING last_value`,
      [target.school_year_id, actor.userId],
    );
    const rank = counter.rows[0]?.last_value ?? 0;
    const receiptNumber = formatReceiptNumber(yearCode(target.starts_on), rank);
    const amount = fromCents(total);

    const created = await db.query<{ payment_id: string }>(
      `INSERT INTO payments (enrollment_id, school_year_id, receipt_number, receipt_rank, amount,
                             currency_code, method, mobile_operator, transaction_reference, paid_on,
                             is_backdated, backdate_reason, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $13)
       RETURNING payment_id`,
      [
        input.enrollmentId,
        target.school_year_id,
        receiptNumber,
        rank,
        amount,
        school.currencyCode,
        method,
        method === 'MOBILE_MONEY' ? input.mobileOperator?.trim() || null : null,
        input.transactionReference?.trim() || null,
        paidOn,
        isBackdated,
        isBackdated ? input.backdateReason?.trim() : null,
        actor.userId,
      ],
    );
    const paymentId = created.rows[0]?.payment_id ?? '';
    for (const item of input.items)
      await db.query(
        `INSERT INTO payment_allocations (payment_id, fee_type_id, amount, currency_code,
                                          created_by, updated_by)
         VALUES ($1, $2, $3, $4, $5, $5)`,
        [paymentId, item.feeTypeId, item.amount, school.currencyCode, actor.userId],
      );
    await db.query(
      `INSERT INTO cash_movements (school_year_id, direction, category, amount, currency_code,
                                   method, occurred_on, is_backdated, source_type, source_id,
                                   description, created_by, updated_by)
       VALUES ($1, 'IN', 'STUDENT_PAYMENT', $2, $3, $4, $5, $6, 'PAYMENT', $7, $8, $9, $9)`,
      [
        target.school_year_id,
        amount,
        school.currencyCode,
        method,
        paidOn,
        isBackdated,
        paymentId,
        `Receipt ${receiptNumber}`,
        actor.userId,
      ],
    );
    const state = {
      enrollmentId: input.enrollmentId,
      receiptNumber,
      amount,
      currencyCode: school.currencyCode,
      method,
      paidOn,
      feeTypeIds: input.items.map((item) => item.feeTypeId),
    };
    await record(db, {
      ...paymentAudit(actor, correlationId),
      action: 'CREATE',
      entity: 'payments',
      entityId: paymentId,
      description: 'Payment recorded',
      afterState: state,
    });
    if (isBackdated)
      await record(db, {
        ...paymentAudit(actor, correlationId),
        action: 'BACKDATE',
        entity: 'payments',
        entityId: paymentId,
        description: 'Payment backdated',
        reason: input.backdateReason?.trim(),
        afterState: { receiptNumber, paidOn },
      });
    return selectReceipt(db, school, paymentId);
  });
}

interface LockedPayment {
  payment_id: string;
  status: PaymentStatus;
  school_year_id: string;
  amount: string;
  currency_code: string;
  method: PaymentMethod | null;
  receipt_number: string;
}

async function lockPayments(db: Db, paymentIds: string[]): Promise<LockedPayment[]> {
  const locked = await db.query<LockedPayment>(
    `SELECT payment_id, status, school_year_id, amount::text, currency_code, method, receipt_number
       FROM payments WHERE payment_id = ANY($1::uuid[]) ORDER BY receipt_rank FOR UPDATE`,
    [paymentIds],
  );
  if (locked.rowCount !== new Set(paymentIds).size) throw notFound();
  return locked.rows;
}

/**
 * Validates a batch of receipts (US-21): all of them, or none when one is no longer pending.
 * Only then do they count in the cash balance and in the recovery.
 */
export async function validatePayments(
  school: SchoolContext,
  actor: Actor,
  paymentIds: string[],
  correlationId: string,
): Promise<{ validated: number }> {
  return withTenant(school, async (db) => {
    const payments = await lockPayments(db, paymentIds);
    for (const yearId of new Set(payments.map((payment) => payment.school_year_id)))
      await assertYearWritable(db, yearId);
    const settled = payments.filter((payment) => payment.status !== 'PENDING_VALIDATION');
    if (settled.length)
      throw new AppError('PAYMENT_NOT_PENDING', 409, 'A receipt is no longer pending', {
        receiptNumbers: settled.map((payment) => payment.receipt_number),
      });
    const ids = payments.map((payment) => payment.payment_id);
    await db.query(
      `UPDATE payments SET status = 'VALIDATED', validated_at = now(), validated_by = $2,
              updated_at = now(), updated_by = $2 WHERE payment_id = ANY($1::uuid[])`,
      [ids, actor.userId],
    );
    await db.query(
      `UPDATE cash_movements SET status = 'VALIDATED', updated_at = now(), updated_by = $2
        WHERE source_type = 'PAYMENT' AND source_id = ANY($1::uuid[])`,
      [ids, actor.userId],
    );
    for (const payment of payments)
      await record(db, {
        ...paymentAudit(actor, correlationId),
        action: 'STATUS_CHANGE',
        entity: 'payments',
        entityId: payment.payment_id,
        description: 'Receipt validated',
        beforeState: { status: 'PENDING_VALIDATION' },
        afterState: { status: 'VALIDATED', receiptNumber: payment.receipt_number },
      });
    return { validated: payments.length };
  });
}

/**
 * Undoes a payment, with its reason (US-21, rules.md section 16). Before validation it is
 * CANCELLED and its pending movement with it. Once validated it is REVERSED: nothing is
 * rewritten, an opposite cash movement is added, and that takes PAYMENT_REVERSE.
 */
export async function cancelPayment(
  school: SchoolContext,
  actor: Actor,
  paymentId: string,
  reason: string,
  correlationId: string,
): Promise<Receipt> {
  return withTenant(school, async (db) => {
    const [payment] = await lockPayments(db, [paymentId]);
    if (!payment) throw notFound();
    const isReversal = payment.status === 'VALIDATED';
    if (!isReversal && payment.status !== 'PENDING_VALIDATION')
      throw new AppError('PAYMENT_CLOSED', 409, 'The payment is already cancelled or reversed');
    authorize(actor, isReversal ? 'PAYMENT_REVERSE' : 'PAYMENT_RECORD');
    await assertYearWritable(db, payment.school_year_id);
    const status: PaymentStatus = isReversal ? 'REVERSED' : 'CANCELLED';
    await db.query(
      `UPDATE payments SET status = $2, closed_at = now(), closed_by = $3, close_reason = $4,
              updated_at = now(), updated_by = $3 WHERE payment_id = $1`,
      [paymentId, status, actor.userId, reason.trim()],
    );
    if (isReversal)
      await db.query(
        `INSERT INTO cash_movements (school_year_id, direction, category, amount, currency_code,
                                     method, occurred_on, source_type, source_id, description,
                                     status, created_by, updated_by)
         VALUES ($1, 'OUT', 'PAYMENT_REVERSAL', $2, $3, $4, (now() AT TIME ZONE $5)::date,
                 'PAYMENT_REVERSAL', $6, $7, 'VALIDATED', $8, $8)`,
        [
          payment.school_year_id,
          payment.amount,
          payment.currency_code,
          payment.method,
          school.timezone,
          paymentId,
          `Reversal of receipt ${payment.receipt_number}`,
          actor.userId,
        ],
      );
    else
      await db.query(
        `UPDATE cash_movements SET status = 'CANCELLED', updated_at = now(), updated_by = $2
          WHERE source_type = 'PAYMENT' AND source_id = $1`,
        [paymentId, actor.userId],
      );
    await record(db, {
      ...paymentAudit(actor, correlationId),
      action: isReversal ? 'REVERSAL' : 'STATUS_CHANGE',
      entity: 'payments',
      entityId: paymentId,
      description: isReversal ? 'Validated payment reversed' : 'Pending payment cancelled',
      reason: reason.trim(),
      beforeState: { status: payment.status },
      afterState: { status, receiptNumber: payment.receipt_number, amount: payment.amount },
    });
    return selectReceipt(db, school, paymentId);
  });
}

export interface PaymentListItem {
  paymentId: string;
  receiptNumber: string;
  status: PaymentStatus;
  amount: string;
  currencyCode: string;
  method: PaymentMethod | null;
  paidOn: string;
  isBackdated: boolean;
  studentId: string;
  studentName: string;
  registrationNumber: string;
  className: string;
  recordedBy: string;
}

const SORTS = {
  receiptNumber: 'p.receipt_rank',
  paidOn: 'p.paid_on',
  amount: 'p.amount',
  student: 'lower(s.last_name), lower(s.first_name)',
  status: 'p.status',
} as const;
export type PaymentSort = keyof typeof SORTS;

export interface PaymentQuery {
  schoolYearId: string;
  status?: PaymentStatus;
  enrollmentId?: string;
  from?: string;
  to?: string;
  search?: string;
  sort?: PaymentSort;
  direction?: 'asc' | 'desc';
  page: number;
  pageSize: number;
  exportFormat?: 'COPY' | 'CSV' | 'XLSX' | 'PDF' | 'PRINT';
}

/** Receipts of a year, the latest first: the list the validation and the journal read (US-21). */
export async function listPayments(
  school: SchoolContext,
  actor: Actor,
  query: PaymentQuery,
  correlationId: string,
): Promise<{
  items: PaymentListItem[];
  total: number;
  totalAmount: string;
  currencyCode: string;
}> {
  return withTenant(school, async (db) => {
    const filters = ['p.school_year_id = $1'];
    const values: unknown[] = [query.schoolYearId];
    const add = (sql: string, value: unknown): void => {
      values.push(value);
      filters.push(sql.replaceAll('?', `$${values.length}`));
    };
    if (query.status) add('p.status = ?', query.status);
    if (query.enrollmentId) add('p.enrollment_id = ?', query.enrollmentId);
    if (query.from) add('p.paid_on >= ?::date', query.from);
    if (query.to) add('p.paid_on <= ?::date', query.to);
    if (query.search?.trim())
      add(
        `(p.receipt_number ILIKE ? OR s.registration_number ILIKE ?
          OR concat_ws(' ', s.first_name, s.last_name) ILIKE ?
          OR concat_ws(' ', s.last_name, s.first_name) ILIKE ?)`,
        `%${query.search.trim().replace(/[\\%_]/g, '\\$&')}%`,
      );
    const from = `FROM payments p
      JOIN enrollments e ON e.enrollment_id = p.enrollment_id
      JOIN students s ON s.student_id = e.student_id
      JOIN classes c ON c.class_id = e.class_id
      LEFT JOIN users a ON a.user_id = p.created_by
      WHERE ${filters.join(' AND ')}`;
    const direction = query.direction === 'asc' ? 'ASC' : 'DESC';
    const order = query.sort
      ? `${SORTS[query.sort]
          .split(', ')
          .map((column) => `${column} ${direction}`)
          .join(', ')}, p.receipt_rank DESC`
      : 'p.receipt_rank DESC';
    const counted = await db.query<{ total: number; total_amount: string }>(
      `SELECT count(*)::int AS total, COALESCE(sum(p.amount), 0)::numeric(14,2)::text AS total_amount
         ${from}`,
      values,
    );
    const limit = query.exportFormat ? EXPORT_ROW_LIMIT : query.pageSize;
    const offset = query.exportFormat ? 0 : (query.page - 1) * query.pageSize;
    const rows = await db.query<{
      payment_id: string;
      receipt_number: string;
      status: PaymentStatus;
      amount: string;
      currency_code: string;
      method: PaymentMethod | null;
      paid_on: string;
      is_backdated: boolean;
      student_id: string;
      first_name: string;
      last_name: string;
      registration_number: string;
      class_name: string;
      recorded_by: string;
    }>(
      `SELECT p.payment_id, p.receipt_number, p.status, p.amount::text, p.currency_code, p.method,
              to_char(p.paid_on, 'YYYY-MM-DD') AS paid_on, p.is_backdated, e.student_id,
              s.first_name, s.last_name, s.registration_number, c.name AS class_name,
              concat_ws(' ', a.first_name, a.last_name) AS recorded_by
         ${from} ORDER BY ${order} LIMIT ${limit} OFFSET ${offset}`,
      values,
    );
    if (query.exportFormat)
      await record(db, {
        ...paymentAudit(actor, correlationId),
        action: 'EXPORT',
        entity: 'payments',
        description: 'List of payments exported',
        afterState: {
          format: query.exportFormat,
          rowCount: rows.rows.length,
          schoolYearId: query.schoolYearId,
          status: query.status ?? null,
          from: query.from ?? null,
          to: query.to ?? null,
          hasSearch: Boolean(query.search?.trim()),
        },
      });
    return {
      items: rows.rows.map((row) => ({
        paymentId: row.payment_id,
        receiptNumber: row.receipt_number,
        status: row.status,
        amount: row.amount,
        currencyCode: row.currency_code,
        method: row.method,
        paidOn: row.paid_on,
        isBackdated: row.is_backdated,
        studentId: row.student_id,
        studentName: `${row.first_name} ${row.last_name}`,
        registrationNumber: row.registration_number,
        className: row.class_name,
        recordedBy: row.recorded_by,
      })),
      total: counted.rows[0]?.total ?? 0,
      totalAmount: counted.rows[0]?.total_amount ?? '0.00',
      currencyCode: school.currencyCode,
    };
  });
}

/** Receipts of a year still waiting for their validation: a year never closes with them. */
export async function countPendingPayments(db: Db, schoolYearId: string): Promise<number> {
  const found = await db.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM payments
      WHERE school_year_id = $1 AND status = 'PENDING_VALIDATION'`,
    [schoolYearId],
  );
  return found.rows[0]?.count ?? 0;
}
