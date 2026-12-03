import { record, SYSTEM_ACTOR_ID } from '../../common/audit/audit.js';
import { type Actor } from '../../common/auth/authorize.js';
import { loadSchool, type SchoolContext } from '../../common/auth/school-context.js';
import { AppError } from '../../common/errors/app-error.js';
import { logger } from '../../common/logger.js';
import { withPublic, withTenant } from '../../db/tenant.js';
import { MAX_RECIPIENTS, queueMessages } from '../messaging/message.service.js';
import { type TemplateCode } from '../messaging/template-kinds.js';
import { type Channel } from '../messaging/units.js';
import { listSchools } from '../schools/school.repository.js';
import { BALANCES } from './recovery.service.js';

/** "1500000.00" and "GNF" give "1 500 000 GNF": what a guardian reads in a message. */
export function messageAmount(amount: string, currencyCode: string): string {
  const [units = '0', decimals = '00'] = amount.split('.');
  const grouped = units.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${grouped}${/^0*$/.test(decimals) ? '' : `,${decimals}`} ${currencyCode}`;
}

/** ISO date as a guardian reads it: 15/11/2026. */
export const messageDate = (iso: string): string => iso.split('-').reverse().join('/');

export interface ReminderRequest {
  schoolYearId: string;
  channel: Channel;
  /** One class, or the students named; without either, every student who still owes. */
  classId?: string;
  enrollmentIds?: string[];
  feeTypeId?: string;
  /** Counts the recipients and the cost without sending anything (US-26). */
  dryRun: boolean;
}

export interface ReminderResult {
  dryRun: boolean;
  /** Students who still owe something in the selection. */
  studentCount: number;
  queued: number;
  /** Guardians left out: no number, or a number that cannot receive a message. */
  excludedCount: number;
  cost: number;
  balance: number;
  currencyCode: string;
}

interface Debtor {
  first_name: string;
  phone: string | null;
  remaining: string;
  next_due_on: string | null;
  is_overdue: boolean;
}

/**
 * Reminds the guardians of the students who still owe (US-26). The message says the first name
 * of the student, the amount left and the due date, nothing else; its template follows the due
 * date (to come, passed, or none). The whole send is refused when the credit does not cover it.
 */
export async function sendFeeReminders(
  school: SchoolContext,
  actor: Actor,
  request: ReminderRequest,
  correlationId: string,
): Promise<ReminderResult> {
  const debtors = await withTenant(school, async (db) => {
    const rows = await db.query<Debtor>(
      `WITH ${BALANCES}
       SELECT st.first_name, g.phone_e164 AS phone, s.remaining::numeric(14,2)::text AS remaining,
              to_char(s.next_due_on, 'YYYY-MM-DD') AS next_due_on,
              COALESCE(s.next_due_on < (now() AT TIME ZONE $3)::date, FALSE) AS is_overdue
         FROM situated s
         JOIN students st ON st.student_id = s.student_id
         LEFT JOIN student_guardians sg
           ON sg.student_id = st.student_id AND sg.is_primary AND sg.is_active
         LEFT JOIN guardians g ON g.guardian_id = sg.guardian_id AND g.is_active
        WHERE s.remaining > 0
          AND ($4::uuid IS NULL OR s.class_id = $4)
          AND ($5::uuid[] IS NULL OR s.enrollment_id = ANY($5))
        ORDER BY s.enrollment_id LIMIT ${MAX_RECIPIENTS + 1}`,
      [
        request.schoolYearId,
        request.feeTypeId ?? null,
        school.timezone,
        request.classId ?? null,
        request.enrollmentIds?.length ? request.enrollmentIds : null,
      ],
    );
    return rows.rows;
  });
  if (debtors.length > MAX_RECIPIENTS)
    throw new AppError('TOO_MANY_RECIPIENTS', 400, 'Too many recipients: remind class by class');

  const groups = new Map<TemplateCode, { phone: string; variables: Record<string, string> }[]>();
  let withoutPhone = 0;
  for (const debtor of debtors) {
    if (!debtor.phone) {
      withoutPhone += 1;
      continue;
    }
    const code: TemplateCode = !debtor.next_due_on
      ? 'PAYMENT_BALANCE'
      : debtor.is_overdue
        ? 'PAYMENT_OVERDUE'
        : 'PAYMENT_REMINDER';
    const group = groups.get(code) ?? [];
    group.push({
      phone: debtor.phone,
      variables: {
        student_first_name: debtor.first_name,
        amount_due: messageAmount(debtor.remaining, school.currencyCode),
        ...(debtor.next_due_on ? { due_date: messageDate(debtor.next_due_on) } : {}),
      },
    });
    groups.set(code, group);
  }

  const result: ReminderResult = {
    dryRun: request.dryRun,
    studentCount: debtors.length,
    queued: 0,
    excludedCount: withoutPhone,
    cost: 0,
    balance: 0,
    currencyCode: school.currencyCode,
  };
  const run = async (dryRun: boolean): Promise<void> => {
    result.queued = 0;
    result.cost = 0;
    result.excludedCount = withoutPhone;
    let first = true;
    for (const [templateCode, recipients] of groups) {
      const sent = await queueMessages(
        school,
        actor,
        { channel: request.channel, templateCode, recipients, dryRun },
        correlationId,
      );
      result.queued += dryRun ? recipients.length - sent.excluded.length : sent.queued;
      result.excludedCount += sent.excluded.length;
      result.cost += sent.cost;
      result.currencyCode = sent.currencyCode;
      // A dry run reads the same balance each time; a send lowers it group after group.
      if (first || !dryRun) result.balance = sent.balance;
      first = false;
    }
  };
  // The estimate comes first even for a real send: nothing leaves unless the credit covers all.
  await run(true);
  if (request.dryRun || groups.size === 0) return result;
  if (result.cost > result.balance)
    throw new AppError('CREDIT_INSUFFICIENT', 409, 'Message credit insufficient', {
      cost: result.cost,
      balance: result.balance,
      currencyCode: result.currencyCode,
    });
  await run(false);
  return result;
}

const systemActor = (school: SchoolContext): Actor => ({
  userId: SYSTEM_ACTOR_ID,
  schoolId: school.schoolId,
  roles: [],
  permissions: new Set(),
  enabledModules: new Set(school.enabledModules),
});

/**
 * Adds the late penalty of every fee line still owed the day after its due date (US-16): once
 * per line, on what remained, kept by the unique key of late_penalties. Returns their number.
 */
export async function applyLatePenalties(school: SchoolContext, today?: string): Promise<number> {
  return withTenant(school, async (db) => {
    const applied = await db.query<{
      late_penalty_id: string;
      enrollment_id: string;
      fee_type_id: string;
      rate: string;
      base_amount: string;
      amount: string;
    }>(
      `INSERT INTO late_penalties (enrollment_id, fee_type_id, rate, base_amount, amount,
                                   currency_code, applied_on, created_by, updated_by)
       SELECT l.enrollment_id, l.fee_type_id, ft.penalty_rate, b.base,
              round(b.base * ft.penalty_rate / 100, 2), l.currency_code, d.today, $1, $1
         FROM (SELECT COALESCE($3::date, (now() AT TIME ZONE $2)::date) AS today) d
         JOIN fee_types ft ON ft.penalty_rate IS NOT NULL AND ft.is_active AND ft.due_on < d.today
         JOIN school_years y ON y.school_year_id = ft.school_year_id AND y.status = 'OPEN'
         JOIN enrollment_fee_lines l ON l.fee_type_id = ft.fee_type_id
         JOIN enrollments e ON e.enrollment_id = l.enrollment_id AND e.status = 'ACTIVE'
         CROSS JOIN LATERAL (
           SELECT l.gross_amount - l.waived_amount - l.paid_amount - l.pending_amount AS base
         ) b
        WHERE b.base > 0 AND round(b.base * ft.penalty_rate / 100, 2) > 0
       ON CONFLICT (enrollment_id, fee_type_id) DO NOTHING
       RETURNING late_penalty_id, enrollment_id, fee_type_id, rate::text, base_amount::text,
                 amount::text`,
      [SYSTEM_ACTOR_ID, school.timezone, today ?? null],
    );
    for (const penalty of applied.rows)
      await record(db, {
        action: 'CREATE',
        entity: 'late_penalties',
        entityId: penalty.late_penalty_id,
        actorId: SYSTEM_ACTOR_ID,
        actorKind: 'SYSTEM',
        dataClass: 'D2_PERSONAL',
        description: 'Late penalty applied',
        afterState: {
          enrollmentId: penalty.enrollment_id,
          feeTypeId: penalty.fee_type_id,
          rate: penalty.rate,
          baseAmount: penalty.base_amount,
          amount: penalty.amount,
        },
      });
    return applied.rows.length;
  });
}

interface DueLine {
  enrollment_id: string;
  fee_type_id: string;
  first_name: string;
  phone: string | null;
  remaining: string;
  due_on: string;
  today: string;
  channel: Channel;
}

/**
 * Reminds the guardians of the fee lines whose due date comes within the delay of their fee
 * type (US-16): every day from D-X to the due date while the line is owed, once per day.
 * Without credit, rate or channel nothing is sent and the run says why.
 */
export async function sendScheduledReminders(
  school: SchoolContext,
  today?: string,
): Promise<{ queued: number; blockedBy: string | null }> {
  const lines = await withTenant(school, async (db) => {
    const rows = await db.query<DueLine>(
      `SELECT l.enrollment_id, l.fee_type_id, st.first_name, g.phone_e164 AS phone,
              (l.gross_amount - l.waived_amount + l.penalty_amount - l.paid_amount
               - l.pending_amount)::numeric(14,2)::text AS remaining,
              to_char(ft.due_on, 'YYYY-MM-DD') AS due_on, to_char(d.today, 'YYYY-MM-DD') AS today,
              (SELECT reminder_channel FROM school_profile) AS channel
         FROM (SELECT COALESCE($2::date, (now() AT TIME ZONE $1)::date) AS today) d
         JOIN fee_types ft ON ft.reminder_days IS NOT NULL AND ft.is_active
                          AND d.today BETWEEN ft.due_on - ft.reminder_days AND ft.due_on
         JOIN school_years y ON y.school_year_id = ft.school_year_id AND y.status = 'OPEN'
         JOIN enrollment_fee_lines l ON l.fee_type_id = ft.fee_type_id
         JOIN enrollments e ON e.enrollment_id = l.enrollment_id AND e.status = 'ACTIVE'
         JOIN students st ON st.student_id = e.student_id
         LEFT JOIN student_guardians sg
           ON sg.student_id = st.student_id AND sg.is_primary AND sg.is_active
         LEFT JOIN guardians g ON g.guardian_id = sg.guardian_id AND g.is_active
        WHERE l.gross_amount - l.waived_amount + l.penalty_amount - l.paid_amount
              - l.pending_amount > 0
          AND NOT EXISTS (
            SELECT 1 FROM fee_reminders r
             WHERE r.enrollment_id = l.enrollment_id AND r.fee_type_id = l.fee_type_id
               AND r.reminded_on = d.today AND r.origin = 'SCHEDULED')
        ORDER BY l.fee_type_id, l.enrollment_id LIMIT ${MAX_RECIPIENTS}`,
      [school.timezone, today ?? null],
    );
    return rows.rows.filter((row) => row.phone);
  });
  const first = lines[0];
  if (!first) return { queued: 0, blockedBy: null };
  const actor = systemActor(school);
  try {
    const sent = await queueMessages(
      school,
      actor,
      {
        channel: first.channel,
        templateCode: 'PAYMENT_REMINDER',
        recipients: lines.map((line) => ({
          phone: line.phone ?? '',
          variables: {
            student_first_name: line.first_name,
            amount_due: messageAmount(line.remaining, school.currencyCode),
            due_date: messageDate(line.due_on),
          },
        })),
      },
      'fee-scheduler',
    );
    // Every line handled today is logged, sent or left out, so that the day asks once.
    await withTenant(school, (db) =>
      db.query(
        `INSERT INTO fee_reminders (enrollment_id, fee_type_id, reminded_on, channel, origin,
                                    created_by, updated_by)
         SELECT m.enrollment_id, m.fee_type_id, $1::date, $2, 'SCHEDULED', $3, $3
           FROM unnest($4::uuid[], $5::uuid[]) AS m(enrollment_id, fee_type_id)
         ON CONFLICT DO NOTHING`,
        [
          first.today,
          first.channel,
          SYSTEM_ACTOR_ID,
          lines.map((line) => line.enrollment_id),
          lines.map((line) => line.fee_type_id),
        ],
      ),
    );
    return { queued: sent.queued, blockedBy: null };
  } catch (error) {
    if (error instanceof AppError) return { queued: 0, blockedBy: error.code };
    throw error;
  }
}

/** Penalties then reminders, for every active school. A school that fails does not stop the others. */
export async function runDailyFeeTasks(): Promise<void> {
  const schools = await withPublic((db) => listSchools(db));
  for (const row of schools.filter((item) => item.status === 'ACTIVE')) {
    try {
      const school = await loadSchool(row.school_id);
      if (!school) continue;
      const penalties = await applyLatePenalties(school);
      const reminders = await sendScheduledReminders(school);
      if (penalties || reminders.queued || reminders.blockedBy)
        logger.info(
          { schoolCode: school.code, penalties, ...reminders },
          'Daily fee tasks of the school done',
        );
    } catch (error) {
      logger.error({ err: error, schoolCode: row.code }, 'Daily fee tasks of the school failed');
    }
  }
}

let timer: NodeJS.Timeout | undefined;
let running = false;

/**
 * Runs the daily fee tasks every hour. Both tasks are idempotent for the day (unique keys), so
 * a restart or a late start neither repeats a penalty nor a reminder.
 */
export function startFeeScheduler(intervalMs = 3_600_000): void {
  timer ??= setInterval(() => {
    if (running) return;
    running = true;
    runDailyFeeTasks()
      .catch((error: unknown) => logger.error({ err: error }, 'Daily fee tasks failed'))
      .finally(() => {
        running = false;
      });
  }, intervalMs);
  timer.unref();
}

export function stopFeeScheduler(): void {
  clearInterval(timer);
  timer = undefined;
}
