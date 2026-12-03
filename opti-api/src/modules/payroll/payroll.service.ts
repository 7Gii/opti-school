import { record } from '../../common/audit/audit.js';
import { type Actor } from '../../common/auth/authorize.js';
import { type SchoolContext } from '../../common/auth/school-context.js';
import { AppError, notFound } from '../../common/errors/app-error.js';
import { isUniqueViolation } from '../../common/errors/pg.js';
import { fromCents } from '../../common/money.js';
import { type Db, withTenant } from '../../db/tenant.js';
import { workingDaysOfMonth } from '../clock/clock-day.js';
import { type MonthClockFigures, monthClockFigures } from '../clock/clock.service.js';
import { type HrMode, type HrRules, RECOMMENDED_RULES } from '../hr/hr-rules.js';
import { type RulesInForce, rulesInForce } from '../hr/hr-rules.service.js';
import { type PaymentMethod } from '../payments/payment.service.js';
import { assertNotOwnSheet, type PayrollGroup } from '../staff/staff.service.js';
import { assertYearOpen, assertYearWritable } from '../structure/year.service.js';

// Pay and advances name a person and a salary: the audit log keeps identifiers, the month and
// the days, never an amount (rules.md section 14).
const payrollAudit = (actor: Actor, correlationId: string) => ({
  actorId: actor.userId,
  actorKind: 'SCHOOL_USER' as const,
  dataClass: 'D3_HR_PAYROLL' as const,
  correlationId,
});

/** First day of a month typed YYYY-MM. */
export const monthStart = (month: string): string => `${month}-01`;

/**
 * HR rules a pay follows (US-34): those of the year given, else of the open year, else the
 * recommended values. They give the working days of the month and the fines.
 */
async function payRules(db: Db, schoolYearId: string | undefined): Promise<RulesInForce> {
  let yearId = schoolYearId;
  if (!yearId) {
    const open = await db.query<{ school_year_id: string }>(
      `SELECT school_year_id FROM school_years WHERE status = 'OPEN' LIMIT 1`,
    );
    yearId = open.rows[0]?.school_year_id;
  }
  if (!yearId)
    return { rules: RECOMMENDED_RULES, source: 'RECOMMENDED', version: 0, hrRuleVersionId: null };
  return rulesInForce(db, yearId);
}

/**
 * Working days of a month: the weekdays the HR rules of the year say are worked. The person
 * who pays may type another figure.
 */
const defaultWorkingDays = (rules: HrRules, month: string): number =>
  workingDaysOfMonth(month, rules.workingWeekdays);

export interface PayrollLine {
  staffMemberId: string;
  staffNumber: string;
  fullName: string;
  jobTitle: string;
  payrollGroup: PayrollGroup;
  baseSalary: string | null;
  /** Advances of the month not yet taken back. */
  advanceAmount: string;
  /**
   * What the clocking of the month gives (US-34, US-36): the days the pay should deduct and
   * the fines, retained only in the enforcement mode. Null for a teacher or a person whose
   * month gives nothing.
   */
  clock: {
    absenceDays: number;
    absenceCount: number;
    lateCount: number;
    missedExitCount: number;
    fineAmount: string | null;
  } | null;
  payment: {
    payrollPaymentId: string;
    workingDays: number;
    absenceDays: string;
    absenceDeduction: string;
    advanceDeduction: string;
    fineDeduction: string;
    netAmount: string;
    method: PaymentMethod | null;
    paidOn: string;
  } | null;
}

export interface Payroll {
  month: string;
  currencyCode: string;
  workingDays: number;
  /** Mode of the HR rules: fines are retained by the pay in ENFORCEMENT only. */
  hrMode: HrMode;
  lines: PayrollLine[];
  totals: { staffCount: number; paidCount: number; salaryAmount: string; paidAmount: string };
}

const clockLine = (figures: MonthClockFigures | undefined): PayrollLine['clock'] =>
  figures
    ? {
        absenceDays: figures.deductibleAbsenceDays,
        absenceCount: figures.absenceCount,
        lateCount: figures.lateCount,
        missedExitCount: figures.missedExitCount,
        fineAmount: figures.fineCents === null ? null : fromCents(figures.fineCents),
      }
    : null;

/**
 * Pay sheet of a month (US-32): every active staff member of the group, the advances waiting,
 * what the clocking of the month gives and the pay already made. A person switched off still
 * shows when it was paid that month.
 */
export async function getPayroll(
  school: SchoolContext,
  month: string,
  group?: PayrollGroup,
  schoolYearId?: string,
): Promise<Payroll> {
  return withTenant(school, async (db) => {
    const { rules } = await payRules(db, schoolYearId);
    const clock = await monthClockFigures(db, school, rules, month);
    const rows = await db.query<{
      staff_member_id: string;
      staff_number: string;
      first_name: string;
      last_name: string;
      job_title: string;
      payroll_group: PayrollGroup;
      base_salary: string | null;
      advance_amount: string;
      payroll_payment_id: string | null;
      working_days: number | null;
      absence_days: string | null;
      absence_deduction: string | null;
      advance_deduction: string | null;
      fine_deduction: string | null;
      net_amount: string | null;
      paid_salary: string | null;
      method: PaymentMethod | null;
      paid_on: string | null;
    }>(
      `SELECT m.staff_member_id, m.staff_number, m.first_name, m.last_name, m.job_title,
              m.payroll_group, m.base_salary::text,
              COALESCE((SELECT sum(a.amount) FROM salary_advances a
                         WHERE a.staff_member_id = m.staff_member_id AND a.payroll_month = $1::date
                           AND a.status = 'GRANTED'), 0)::numeric(14,2)::text AS advance_amount,
              p.payroll_payment_id, p.working_days, p.absence_days::text,
              p.absence_deduction::text, p.advance_deduction::text, p.fine_deduction::text,
              p.net_amount::text, p.base_salary::text AS paid_salary, p.method,
              to_char(p.paid_on, 'YYYY-MM-DD') AS paid_on
         FROM staff_members m
         LEFT JOIN payroll_payments p ON p.staff_member_id = m.staff_member_id
              AND p.payroll_month = $1::date AND p.status = 'PAID'
        WHERE (m.is_active OR p.payroll_payment_id IS NOT NULL)
          AND ($2::varchar IS NULL OR m.payroll_group = $2)
        ORDER BY lower(m.last_name), lower(m.first_name), m.staff_number`,
      [monthStart(month), group ?? null],
    );
    const totals = await db.query<{ salary: string; paid: string }>(
      `SELECT COALESCE(sum(COALESCE(p.base_salary, m.base_salary)), 0)::numeric(14,2)::text AS salary,
              COALESCE(sum(p.net_amount), 0)::numeric(14,2)::text AS paid
         FROM staff_members m
         LEFT JOIN payroll_payments p ON p.staff_member_id = m.staff_member_id
              AND p.payroll_month = $1::date AND p.status = 'PAID'
        WHERE (m.is_active OR p.payroll_payment_id IS NOT NULL)
          AND ($2::varchar IS NULL OR m.payroll_group = $2)`,
      [monthStart(month), group ?? null],
    );
    const lines = rows.rows.map((row): PayrollLine => ({
      staffMemberId: row.staff_member_id,
      staffNumber: row.staff_number,
      fullName: `${row.first_name} ${row.last_name}`,
      jobTitle: row.job_title,
      payrollGroup: row.payroll_group,
      baseSalary: row.paid_salary ?? row.base_salary,
      advanceAmount: row.advance_amount,
      clock: clockLine(clock.get(row.staff_member_id)),
      payment: row.payroll_payment_id
        ? {
            payrollPaymentId: row.payroll_payment_id,
            workingDays: row.working_days ?? 0,
            absenceDays: row.absence_days ?? '0',
            absenceDeduction: row.absence_deduction ?? '0.00',
            advanceDeduction: row.advance_deduction ?? '0.00',
            fineDeduction: row.fine_deduction ?? '0.00',
            netAmount: row.net_amount ?? '0.00',
            method: row.method,
            paidOn: row.paid_on ?? '',
          }
        : null,
    }));
    return {
      month,
      currencyCode: school.currencyCode,
      workingDays: defaultWorkingDays(rules, month),
      hrMode: rules.mode,
      lines,
      totals: {
        staffCount: lines.length,
        paidCount: lines.filter((line) => line.payment).length,
        salaryAmount: totals.rows[0]?.salary ?? '0.00',
        paidAmount: totals.rows[0]?.paid ?? '0.00',
      },
    };
  });
}

interface LockedStaff {
  staff_member_id: string;
  staff_number: string;
  base_salary: string | null;
  is_active: boolean;
}

/** Row lock on the sheet: pays and advances of one person never run side by side. */
async function lockStaff(db: Db, staffMemberId: string): Promise<LockedStaff> {
  const found = await db.query<LockedStaff>(
    `SELECT staff_member_id, staff_number, base_salary::text, is_active
       FROM staff_members WHERE staff_member_id = $1 FOR UPDATE`,
    [staffMemberId],
  );
  const staff = found.rows[0];
  if (!staff) throw notFound();
  return staff;
}

const salaryMissing = (): AppError =>
  new AppError('PAYROLL_SALARY_MISSING', 409, 'The monthly salary of this person is not set');

export interface PayInput {
  schoolYearId: string;
  staffMemberId: string;
  absenceDays: number;
  workingDays?: number;
  method?: PaymentMethod | null;
}

/**
 * Pays a staff member for a month (US-32): salary, minus salary / working days x absence days,
 * minus the advances of that month. The net leaves the cash at once and the advances are
 * marked as taken back, all in one transaction.
 */
export async function payStaffMember(
  school: SchoolContext,
  actor: Actor,
  month: string,
  input: PayInput,
  correlationId: string,
): Promise<Payroll> {
  try {
    await withTenant(school, async (db) => {
      await assertYearOpen(db, input.schoolYearId);
      const staff = await lockStaff(db, input.staffMemberId);
      if (!staff.is_active)
        throw new AppError('STAFF_INACTIVE', 409, 'This person is no longer on the staff');
      if (!staff.base_salary || Number(staff.base_salary) <= 0) throw salaryMissing();
      const { rules, hrRuleVersionId } = await payRules(db, input.schoolYearId);
      const workingDays = input.workingDays ?? defaultWorkingDays(rules, month);
      if (input.absenceDays > workingDays)
        throw new AppError('PAYROLL_ABSENCE_TOO_LONG', 400, 'More absence days than working days');
      // US-32: the fines come off the pay only when the school enforces its HR rules.
      const fines =
        rules.mode === 'ENFORCEMENT'
          ? ((
              await monthClockFigures(db, school, rules, month, {
                staffMemberId: staff.staff_member_id,
                workingDays,
              })
            ).get(staff.staff_member_id)?.fineCents ?? 0n)
          : 0n;
      const figures = await db.query<{
        absence: string;
        advances: string;
        fine: string;
        net: string;
      }>(
        `WITH f AS (
           SELECT round($1::numeric * $2::numeric / $3::numeric, 2) AS absence,
                  COALESCE((SELECT sum(amount) FROM salary_advances
                             WHERE staff_member_id = $4 AND payroll_month = $5::date
                               AND status = 'GRANTED'), 0) AS advances,
                  $6::numeric AS fine
         )
         SELECT absence::numeric(14,2)::text, advances::numeric(14,2)::text,
                fine::numeric(14,2)::text,
                ($1::numeric - absence - advances - fine)::numeric(14,2)::text AS net FROM f`,
        [
          staff.base_salary,
          input.absenceDays,
          workingDays,
          staff.staff_member_id,
          monthStart(month),
          fromCents(fines),
        ],
      );
      const computed = figures.rows[0];
      if (!computed) throw new Error('Pay not computed');
      if (Number(computed.net) <= 0)
        throw new AppError(
          'PAYROLL_NOTHING_TO_PAY',
          409,
          'Absences, advances and fines leave nothing to pay for this month',
        );
      const created = await db.query<{ payroll_payment_id: string }>(
        `INSERT INTO payroll_payments (school_year_id, staff_member_id, payroll_month, base_salary,
                                       currency_code, working_days, absence_days,
                                       absence_deduction, advance_deduction, net_amount, method,
                                       paid_on, created_by, updated_by, fine_deduction,
                                       hr_rule_version_id)
         VALUES ($1, $2, $3::date, $4, $5, $6, $7, $8, $9, $10, $11,
                 (now() AT TIME ZONE $12)::date, $13, $13, $14, $15)
         RETURNING payroll_payment_id`,
        [
          input.schoolYearId,
          staff.staff_member_id,
          monthStart(month),
          staff.base_salary,
          school.currencyCode,
          workingDays,
          input.absenceDays,
          computed.absence,
          computed.advances,
          computed.net,
          input.method ?? null,
          school.timezone,
          actor.userId,
          computed.fine,
          hrRuleVersionId,
        ],
      );
      const paymentId = created.rows[0]?.payroll_payment_id;
      if (!paymentId) throw new Error('Pay not created');
      await db.query(
        `UPDATE salary_advances SET status = 'DEDUCTED', payroll_payment_id = $3,
                updated_at = now(), updated_by = $4
          WHERE staff_member_id = $1 AND payroll_month = $2::date AND status = 'GRANTED'`,
        [staff.staff_member_id, monthStart(month), paymentId, actor.userId],
      );
      await db.query(
        `INSERT INTO cash_movements (school_year_id, direction, category, amount, currency_code,
                                     method, occurred_on, source_type, source_id, description,
                                     status, created_by, updated_by)
         VALUES ($1, 'OUT', 'PAYROLL', $2, $3, $4, (now() AT TIME ZONE $5)::date, 'PAYROLL', $6,
                 $7, 'VALIDATED', $8, $8)`,
        [
          input.schoolYearId,
          computed.net,
          school.currencyCode,
          input.method ?? null,
          school.timezone,
          paymentId,
          `Pay of ${month} for ${staff.staff_number}`,
          actor.userId,
        ],
      );
      await record(db, {
        ...payrollAudit(actor, correlationId),
        action: 'CREATE',
        entity: 'payroll_payments',
        entityId: paymentId,
        description: 'Monthly pay made',
        afterState: {
          staffMemberId: staff.staff_member_id,
          month,
          workingDays,
          absenceDays: input.absenceDays,
          hrMode: rules.mode,
          hrRuleVersionId,
        },
      });
    });
  } catch (error) {
    if (isUniqueViolation(error))
      throw new AppError('PAYROLL_ALREADY_PAID', 409, 'This person is already paid for the month');
    throw error;
  }
  return getPayroll(school, month, undefined, input.schoolYearId);
}

/**
 * Cancels a pay, with its reason: the net comes back to the cash through an opposite movement
 * and the advances it had taken back wait again for the next pay of that month.
 */
export async function cancelPayrollPayment(
  school: SchoolContext,
  actor: Actor,
  payrollPaymentId: string,
  reason: string,
  correlationId: string,
): Promise<{ payrollPaymentId: string; status: 'CANCELLED' }> {
  return withTenant(school, async (db) => {
    const found = await db.query<{
      status: string;
      school_year_id: string;
      net_amount: string;
      currency_code: string;
      method: PaymentMethod | null;
      month: string;
      staff_number: string;
    }>(
      `SELECT p.status, p.school_year_id, p.net_amount::text, p.currency_code, p.method,
              to_char(p.payroll_month, 'YYYY-MM') AS month, m.staff_number
         FROM payroll_payments p JOIN staff_members m ON m.staff_member_id = p.staff_member_id
        WHERE p.payroll_payment_id = $1 FOR UPDATE OF p`,
      [payrollPaymentId],
    );
    const payment = found.rows[0];
    if (!payment) throw notFound();
    if (payment.status !== 'PAID')
      throw new AppError('PAYROLL_CLOSED', 409, 'This pay is already cancelled');
    await assertYearWritable(db, payment.school_year_id);
    await db.query(
      `UPDATE payroll_payments SET status = 'CANCELLED', closed_at = now(), closed_by = $2,
              close_reason = $3, updated_at = now(), updated_by = $2
        WHERE payroll_payment_id = $1`,
      [payrollPaymentId, actor.userId, reason.trim()],
    );
    await db.query(
      `UPDATE salary_advances SET status = 'GRANTED', payroll_payment_id = NULL,
              updated_at = now(), updated_by = $2 WHERE payroll_payment_id = $1`,
      [payrollPaymentId, actor.userId],
    );
    await db.query(
      `INSERT INTO cash_movements (school_year_id, direction, category, amount, currency_code,
                                   method, occurred_on, source_type, source_id, description,
                                   status, created_by, updated_by)
       VALUES ($1, 'IN', 'PAYROLL_REVERSAL', $2, $3, $4, (now() AT TIME ZONE $5)::date,
               'PAYROLL_REVERSAL', $6, $7, 'VALIDATED', $8, $8)`,
      [
        payment.school_year_id,
        payment.net_amount,
        payment.currency_code,
        payment.method,
        school.timezone,
        payrollPaymentId,
        `Cancelled pay of ${payment.month} for ${payment.staff_number}`,
        actor.userId,
      ],
    );
    await record(db, {
      ...payrollAudit(actor, correlationId),
      action: 'REVERSAL',
      entity: 'payroll_payments',
      entityId: payrollPaymentId,
      description: 'Monthly pay cancelled',
      reason: reason.trim(),
      beforeState: { status: 'PAID' },
      afterState: { status: 'CANCELLED', month: payment.month },
    });
    return { payrollPaymentId, status: 'CANCELLED' as const };
  });
}

export type AdvanceStatus = 'GRANTED' | 'DEDUCTED' | 'CANCELLED';

export interface SalaryAdvance {
  salaryAdvanceId: string;
  staffMemberId: string;
  staffNumber: string;
  fullName: string;
  amount: string;
  currencyCode: string;
  grantedOn: string;
  payrollMonth: string;
  reason: string | null;
  method: PaymentMethod | null;
  status: AdvanceStatus;
  closeReason: string | null;
}

interface AdvanceRow {
  salary_advance_id: string;
  staff_member_id: string;
  staff_number: string;
  first_name: string;
  last_name: string;
  amount: string;
  currency_code: string;
  granted_on: string;
  payroll_month: string;
  reason: string | null;
  method: PaymentMethod | null;
  status: AdvanceStatus;
  close_reason: string | null;
}

const ADVANCE_SELECT = `SELECT a.salary_advance_id, a.staff_member_id, m.staff_number, m.first_name,
       m.last_name, a.amount::text, a.currency_code, to_char(a.granted_on, 'YYYY-MM-DD') AS granted_on,
       to_char(a.payroll_month, 'YYYY-MM') AS payroll_month, a.reason, a.method, a.status,
       a.close_reason
  FROM salary_advances a JOIN staff_members m ON m.staff_member_id = a.staff_member_id`;

const toAdvance = (row: AdvanceRow): SalaryAdvance => ({
  salaryAdvanceId: row.salary_advance_id,
  staffMemberId: row.staff_member_id,
  staffNumber: row.staff_number,
  fullName: `${row.first_name} ${row.last_name}`,
  amount: row.amount,
  currencyCode: row.currency_code,
  grantedOn: row.granted_on,
  payrollMonth: row.payroll_month,
  reason: row.reason,
  method: row.method,
  status: row.status,
  closeReason: row.close_reason,
});

async function selectAdvance(db: Db, salaryAdvanceId: string): Promise<SalaryAdvance> {
  const found = await db.query<AdvanceRow>(`${ADVANCE_SELECT} WHERE a.salary_advance_id = $1`, [
    salaryAdvanceId,
  ]);
  const row = found.rows[0];
  if (!row) throw notFound();
  return toAdvance(row);
}

export interface AdvanceInput {
  schoolYearId: string;
  staffMemberId: string;
  amount: string;
  payrollMonth: string;
  reason?: string | null;
  method?: PaymentMethod | null;
}

/**
 * Hands a salary advance to a staff member (US-33). The money leaves the cash at once; the pay
 * of the chosen month takes it back. The advances of a month never exceed the salary.
 */
export async function grantAdvance(
  school: SchoolContext,
  actor: Actor,
  input: AdvanceInput,
  correlationId: string,
): Promise<SalaryAdvance> {
  return withTenant(school, async (db) => {
    await assertYearOpen(db, input.schoolYearId);
    const staff = await lockStaff(db, input.staffMemberId);
    await assertNotOwnSheet(db, staff.staff_member_id, actor);
    if (!staff.is_active)
      throw new AppError('STAFF_INACTIVE', 409, 'This person is no longer on the staff');
    if (!staff.base_salary || Number(staff.base_salary) <= 0) throw salaryMissing();
    const month = monthStart(input.payrollMonth);
    const state = await db.query<{ is_paid: boolean; fits: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM payroll_payments WHERE staff_member_id = $1
                         AND payroll_month = $2::date AND status = 'PAID') AS is_paid,
              COALESCE((SELECT sum(amount) FROM salary_advances WHERE staff_member_id = $1
                           AND payroll_month = $2::date AND status = 'GRANTED'), 0)
                + $3::numeric < $4::numeric AS fits`,
      [staff.staff_member_id, month, input.amount, staff.base_salary],
    );
    if (Number(input.amount) <= 0)
      throw new AppError('VALIDATION_FAILED', 400, 'The amount must be positive');
    if (state.rows[0]?.is_paid)
      throw new AppError('PAYROLL_ALREADY_PAID', 409, 'This person is already paid for the month');
    if (!state.rows[0]?.fits)
      throw new AppError(
        'ADVANCE_EXCEEDS_SALARY',
        409,
        'The advances of the month reach the salary',
      );
    const created = await db.query<{ salary_advance_id: string }>(
      `INSERT INTO salary_advances (school_year_id, staff_member_id, amount, currency_code,
                                    granted_on, payroll_month, reason, method, created_by,
                                    updated_by)
       VALUES ($1, $2, $3, $4, (now() AT TIME ZONE $5)::date, $6::date, $7, $8, $9, $9)
       RETURNING salary_advance_id`,
      [
        input.schoolYearId,
        staff.staff_member_id,
        input.amount,
        school.currencyCode,
        school.timezone,
        month,
        input.reason?.trim() || null,
        input.method ?? null,
        actor.userId,
      ],
    );
    const advanceId = created.rows[0]?.salary_advance_id;
    if (!advanceId) throw new Error('Advance not created');
    await db.query(
      `INSERT INTO cash_movements (school_year_id, direction, category, amount, currency_code,
                                   method, occurred_on, source_type, source_id, description,
                                   status, created_by, updated_by)
       VALUES ($1, 'OUT', 'SALARY_ADVANCE', $2, $3, $4, (now() AT TIME ZONE $5)::date, 'ADVANCE',
               $6, $7, 'VALIDATED', $8, $8)`,
      [
        input.schoolYearId,
        input.amount,
        school.currencyCode,
        input.method ?? null,
        school.timezone,
        advanceId,
        `Salary advance on ${input.payrollMonth} for ${staff.staff_number}`,
        actor.userId,
      ],
    );
    await record(db, {
      ...payrollAudit(actor, correlationId),
      action: 'CREATE',
      entity: 'salary_advances',
      entityId: advanceId,
      description: 'Salary advance granted',
      afterState: { staffMemberId: staff.staff_member_id, month: input.payrollMonth },
    });
    return selectAdvance(db, advanceId);
  });
}

/** Cancels an advance not yet taken back, with its reason: the money returns to the cash. */
export async function cancelAdvance(
  school: SchoolContext,
  actor: Actor,
  salaryAdvanceId: string,
  reason: string,
  correlationId: string,
): Promise<SalaryAdvance> {
  return withTenant(school, async (db) => {
    const found = await db.query<{
      status: AdvanceStatus;
      school_year_id: string;
      amount: string;
      currency_code: string;
      method: PaymentMethod | null;
      staff_number: string;
    }>(
      `SELECT a.status, a.school_year_id, a.amount::text, a.currency_code, a.method, m.staff_number
         FROM salary_advances a JOIN staff_members m ON m.staff_member_id = a.staff_member_id
        WHERE a.salary_advance_id = $1 FOR UPDATE OF a`,
      [salaryAdvanceId],
    );
    const advance = found.rows[0];
    if (!advance) throw notFound();
    if (advance.status !== 'GRANTED')
      throw new AppError(
        'ADVANCE_CLOSED',
        409,
        'The advance is already taken back by a pay, or cancelled',
      );
    await assertYearWritable(db, advance.school_year_id);
    await db.query(
      `UPDATE salary_advances SET status = 'CANCELLED', closed_at = now(), closed_by = $2,
              close_reason = $3, updated_at = now(), updated_by = $2
        WHERE salary_advance_id = $1`,
      [salaryAdvanceId, actor.userId, reason.trim()],
    );
    await db.query(
      `INSERT INTO cash_movements (school_year_id, direction, category, amount, currency_code,
                                   method, occurred_on, source_type, source_id, description,
                                   status, created_by, updated_by)
       VALUES ($1, 'IN', 'SALARY_ADVANCE_REVERSAL', $2, $3, $4, (now() AT TIME ZONE $5)::date,
               'ADVANCE_REVERSAL', $6, $7, 'VALIDATED', $8, $8)`,
      [
        advance.school_year_id,
        advance.amount,
        advance.currency_code,
        advance.method,
        school.timezone,
        salaryAdvanceId,
        `Cancelled salary advance for ${advance.staff_number}`,
        actor.userId,
      ],
    );
    await record(db, {
      ...payrollAudit(actor, correlationId),
      action: 'REVERSAL',
      entity: 'salary_advances',
      entityId: salaryAdvanceId,
      description: 'Salary advance cancelled',
      reason: reason.trim(),
      beforeState: { status: 'GRANTED' },
      afterState: { status: 'CANCELLED' },
    });
    return selectAdvance(db, salaryAdvanceId);
  });
}

export interface AdvanceQuery {
  month?: string;
  staffMemberId?: string;
  status?: AdvanceStatus;
  page: number;
  pageSize: number;
}

/** Salary advances, the latest first (US-33). */
export async function listAdvances(
  school: SchoolContext,
  query: AdvanceQuery,
): Promise<{ items: SalaryAdvance[]; total: number; currencyCode: string }> {
  return withTenant(school, async (db) => {
    const filters: string[] = [];
    const values: unknown[] = [];
    const add = (sql: string, value: unknown): void => {
      values.push(value);
      filters.push(sql.replace('?', `$${values.length}`));
    };
    if (query.month) add('a.payroll_month = ?::date', monthStart(query.month));
    if (query.staffMemberId) add('a.staff_member_id = ?', query.staffMemberId);
    if (query.status) add('a.status = ?', query.status);
    const scope = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const counted = await db.query<{ total: number }>(
      `SELECT count(*)::int AS total FROM salary_advances a ${scope}`,
      values,
    );
    const rows = await db.query<AdvanceRow>(
      `${ADVANCE_SELECT} ${scope} ORDER BY a.created_at DESC
        LIMIT ${query.pageSize} OFFSET ${(query.page - 1) * query.pageSize}`,
      values,
    );
    return {
      items: rows.rows.map(toAdvance),
      total: counted.rows[0]?.total ?? 0,
      currencyCode: school.currencyCode,
    };
  });
}

/**
 * What the payroll leaves open at the end of a year: people in service with a salary and no pay
 * for the last month, and advances of the year not taken back by a pay.
 */
export async function payrollClosingFigures(
  db: Db,
  schoolYearId: string,
  lastMonth: string,
): Promise<{ unpaidStaff: number; pendingAdvances: number }> {
  const found = await db.query<{ unpaid: number; advances: number }>(
    `SELECT (SELECT count(*)::int FROM staff_members m
              WHERE m.is_active AND m.base_salary IS NOT NULL
                AND NOT EXISTS (SELECT 1 FROM payroll_payments p
                                 WHERE p.staff_member_id = m.staff_member_id
                                   AND p.payroll_month = $2::date AND p.status = 'PAID')) AS unpaid,
            (SELECT count(*)::int FROM salary_advances
              WHERE school_year_id = $1 AND status = 'GRANTED') AS advances`,
    [schoolYearId, monthStart(lastMonth)],
  );
  return {
    unpaidStaff: found.rows[0]?.unpaid ?? 0,
    pendingAdvances: found.rows[0]?.advances ?? 0,
  };
}
