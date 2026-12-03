import { record } from '../../common/audit/audit.js';
import { type Actor, decide } from '../../common/auth/authorize.js';
import { type SchoolContext } from '../../common/auth/school-context.js';
import { AppError, notFound } from '../../common/errors/app-error.js';
import { isUniqueViolation } from '../../common/errors/pg.js';
import { fromCents } from '../../common/money.js';
import { env } from '../../config/env.js';
import { type Db, withTenant } from '../../db/tenant.js';
import { type HrRules, minutesOf } from '../hr/hr-rules.js';
import { rulesInForce } from '../hr/hr-rules.service.js';
import { type ScheduleDay, schedulesOf } from '../hr/schedule.service.js';
import { EXPORT_ROW_LIMIT } from '../structure/class.service.js';
import { assertNotOwnSheet, type PayrollGroup } from '../staff/staff.service.js';
import { assertYearOpen } from '../structure/year.service.js';
import {
  datesBetween,
  type DayOutcome,
  type DaySituation,
  evaluateDay,
  fineCents,
  monthFines,
  weekdayOf,
  workingDaysOfMonth,
} from './clock-day.js';
import { assertClockToken, clockStep, clockToken, QR_STEP_SECONDS } from './clock-token.js';

export type ClockKind = 'ARRIVAL' | 'DEPARTURE';
export type ClockSource = 'QR_SCAN' | 'MANUAL';
export type JustificationKind = 'SICK' | 'OTHER';

// A clocking names a person: identifiers, dates and kinds only in the audit log.
const clockAudit = (actor: Actor, correlationId: string) => ({
  actorId: actor.userId,
  actorKind: 'SCHOOL_USER' as const,
  dataClass: 'D3_HR_PAYROLL' as const,
  correlationId,
});

/** A second scan this close to the previous one is a double scan, not a clock-out. */
const DOUBLE_SCAN_SECONDS = 120;
/** Longest period the history computes at once. */
const MAX_PERIOD_DAYS = 366;

async function todayOf(db: Db, timezone: string): Promise<string> {
  const found = await db.query<{ today: string }>(
    `SELECT to_char((now() AT TIME ZONE $1)::date, 'YYYY-MM-DD') AS today`,
    [timezone],
  );
  return found.rows[0]?.today ?? new Date().toISOString().slice(0, 10);
}

/**
 * QR code of the entrance (US-36): it changes every minute, so the screen asks for it again
 * before the minute ends.
 */
export function clockQr(school: SchoolContext): Promise<{
  validOn: string;
  token: string;
  url: string;
  refreshInSeconds: number;
}> {
  return withTenant(school, async (db) => {
    const today = await todayOf(db, school.timezone);
    const now = Date.now();
    const token = clockToken(school.schoolId, clockStep(now));
    const url = new URL('/clock/scan', env().WEB_APP_URL);
    url.searchParams.set('t', token);
    const elapsed = Math.floor(now / 1000) % QR_STEP_SECONDS;
    return {
      validOn: today,
      token,
      url: url.toString(),
      refreshInSeconds: QR_STEP_SECONDS - elapsed,
    };
  });
}

interface InForce {
  clock_event_id: string;
  kind: ClockKind;
  occurred_at: Date;
  time: string;
}

/** Arrival and departure in force of a person on a day: those no later event supersedes. */
async function eventsInForce(
  db: Db,
  staffMemberId: string,
  workedOn: string,
  timezone: string,
): Promise<{ arrival: InForce | null; departure: InForce | null }> {
  const found = await db.query<InForce>(
    `SELECT e.clock_event_id, e.kind, e.occurred_at,
            to_char(e.occurred_at AT TIME ZONE $3, 'HH24:MI') AS time
       FROM clock_events e
      WHERE e.staff_member_id = $1 AND e.worked_on = $2::date
        AND NOT EXISTS (SELECT 1 FROM clock_events s
                         WHERE s.supersedes_clock_event_id = e.clock_event_id)`,
    [staffMemberId, workedOn, timezone],
  );
  return {
    arrival: found.rows.find((event) => event.kind === 'ARRIVAL') ?? null,
    departure: found.rows.find((event) => event.kind === 'DEPARTURE') ?? null,
  };
}

/**
 * A day of a closed year, or of a month already paid to the person, keeps its clocking: the
 * pay keeps the figures it was made with, and the history must not say otherwise. The pay is
 * read here rather than through its module, which itself reads the clocking.
 */
async function assertDayStillOpen(db: Db, staffMemberId: string, day: string): Promise<void> {
  const found = await db.query<{ is_closed: boolean; is_paid: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM school_years WHERE status = 'CLOSED'
                       AND $2::date BETWEEN starts_on AND ends_on) AS is_closed,
            EXISTS (SELECT 1 FROM payroll_payments WHERE staff_member_id = $1 AND status = 'PAID'
                       AND payroll_month = date_trunc('month', $2::date)::date) AS is_paid`,
    [staffMemberId, day],
  );
  if (found.rows[0]?.is_closed)
    throw new AppError('SCHOOL_YEAR_CLOSED', 409, 'The school year is closed');
  if (found.rows[0]?.is_paid)
    throw new AppError('CLOCK_MONTH_PAID', 409, 'The month of this day is already paid');
}

async function insertEvent(
  db: Db,
  event: {
    staffMemberId: string;
    workedOn: string;
    kind: ClockKind;
    occurredAt: string | null;
    source: ClockSource;
    reason: string | null;
    supersedes: string | null;
    actorId: string;
  },
): Promise<string> {
  const created = await db.query<{ clock_event_id: string }>(
    `INSERT INTO clock_events (staff_member_id, worked_on, kind, occurred_at, source, reason,
                               supersedes_clock_event_id, created_by, updated_by)
     VALUES ($1, $2::date, $3, COALESCE($4::timestamptz, now()), $5, $6, $7, $8, $8)
     RETURNING clock_event_id`,
    [
      event.staffMemberId,
      event.workedOn,
      event.kind,
      event.occurredAt,
      event.source,
      event.reason,
      event.supersedes,
      event.actorId,
    ],
  );
  const id = created.rows[0]?.clock_event_id;
  if (!id) throw new Error('Clock event not created');
  return id;
}

export interface ClockResult {
  clockEventId: string;
  staffMemberId: string;
  workedOn: string;
  kind: ClockKind;
  time: string;
}

async function timeOf(db: Db, clockEventId: string, timezone: string): Promise<string> {
  const found = await db.query<{ time: string }>(
    `SELECT to_char(occurred_at AT TIME ZONE $2, 'HH24:MI') AS time FROM clock_events
      WHERE clock_event_id = $1`,
    [clockEventId, timezone],
  );
  return found.rows[0]?.time ?? '';
}

/**
 * Clocking by the QR code of the day (US-36), with the session of the person: the first scan
 * of the day is the arrival, a later one the departure (the latest departure counts).
 */
export function scanClock(
  school: SchoolContext,
  actor: Actor,
  token: string,
  correlationId: string,
): Promise<ClockResult> {
  return withTenant(school, async (db) => {
    const today = await todayOf(db, school.timezone);
    assertClockToken(school.schoolId, token, Date.now());
    const found = await db.query<{ staff_member_id: string }>(
      `SELECT staff_member_id FROM staff_members WHERE user_id = $1 AND is_active FOR UPDATE`,
      [actor.userId],
    );
    const staffMemberId = found.rows[0]?.staff_member_id;
    if (!staffMemberId)
      throw new AppError('CLOCK_NO_STAFF_SHEET', 409, 'No staff sheet is linked to this account');
    const current = await eventsInForce(db, staffMemberId, today, school.timezone);
    const latest = [current.arrival, current.departure]
      .filter((event): event is InForce => event !== null)
      .map((event) => event.occurred_at.getTime())
      .reduce((max, at) => Math.max(max, at), 0);
    if (latest && Date.now() - latest < DOUBLE_SCAN_SECONDS * 1000)
      throw new AppError('CLOCK_TOO_SOON', 409, 'The previous scan is too recent');
    const kind: ClockKind = current.arrival ? 'DEPARTURE' : 'ARRIVAL';
    const createdId = await insertEvent(db, {
      staffMemberId,
      workedOn: today,
      kind,
      occurredAt: null,
      source: 'QR_SCAN',
      reason: null,
      supersedes: kind === 'DEPARTURE' ? (current.departure?.clock_event_id ?? null) : null,
      actorId: actor.userId,
    });
    await record(db, {
      ...clockAudit(actor, correlationId),
      action: 'CREATE',
      entity: 'clock_events',
      entityId: createdId,
      description: `Clock ${kind.toLowerCase()} scanned`,
      afterState: { staffMemberId, workedOn: today, kind, source: 'QR_SCAN' },
    });
    return {
      clockEventId: createdId,
      staffMemberId,
      workedOn: today,
      kind,
      time: await timeOf(db, createdId, school.timezone),
    };
  });
}

export interface ManualClockInput {
  staffMemberId: string;
  workedOn: string;
  kind: ClockKind;
  time: string;
  reason: string;
}

/**
 * Entry or correction of a clocking by the office (US-36), with its reason: the new event
 * supersedes the one in force, which stays in the history with its own author.
 */
export function enterClock(
  school: SchoolContext,
  actor: Actor,
  input: ManualClockInput,
  correlationId: string,
): Promise<ClockResult> {
  return withTenant(school, async (db) => {
    const locked = await db.query(
      'SELECT 1 FROM staff_members WHERE staff_member_id = $1 FOR UPDATE',
      [input.staffMemberId],
    );
    if (!locked.rowCount) throw notFound();
    await assertNotOwnSheet(db, input.staffMemberId, actor);
    await assertDayStillOpen(db, input.staffMemberId, input.workedOn);
    const moment = await db.query<{ occurred_at: string; is_future: boolean }>(
      `SELECT (($1::date + $2::time) AT TIME ZONE $3)::text AS occurred_at,
              (($1::date + $2::time) AT TIME ZONE $3) > now() AS is_future`,
      [input.workedOn, input.time, school.timezone],
    );
    const at = moment.rows[0];
    if (!at || at.is_future)
      throw new AppError('CLOCK_IN_FUTURE', 400, 'A clocking is never in the future');
    const current = await eventsInForce(db, input.staffMemberId, input.workedOn, school.timezone);
    const minute = minutesOf(input.time);
    if (
      (input.kind === 'DEPARTURE' &&
        current.arrival &&
        minute <= minutesOf(current.arrival.time)) ||
      (input.kind === 'ARRIVAL' && current.departure && minute >= minutesOf(current.departure.time))
    )
      throw new AppError('CLOCK_ORDER_INVALID', 400, 'The departure must follow the arrival');
    const replaced = input.kind === 'ARRIVAL' ? current.arrival : current.departure;
    const createdId = await insertEvent(db, {
      staffMemberId: input.staffMemberId,
      workedOn: input.workedOn,
      kind: input.kind,
      occurredAt: at.occurred_at,
      source: 'MANUAL',
      reason: input.reason.trim(),
      supersedes: replaced?.clock_event_id ?? null,
      actorId: actor.userId,
    });
    await record(db, {
      ...clockAudit(actor, correlationId),
      action: replaced ? 'UPDATE' : 'CREATE',
      entity: 'clock_events',
      entityId: createdId,
      description: replaced
        ? `Clock ${input.kind.toLowerCase()} corrected by the office`
        : `Clock ${input.kind.toLowerCase()} entered by the office`,
      reason: input.reason.trim(),
      beforeState: replaced ? { clockEventId: replaced.clock_event_id } : undefined,
      afterState: {
        staffMemberId: input.staffMemberId,
        workedOn: input.workedOn,
        kind: input.kind,
        source: 'MANUAL',
      },
    });
    return {
      clockEventId: createdId,
      staffMemberId: input.staffMemberId,
      workedOn: input.workedOn,
      kind: input.kind,
      time: await timeOf(db, createdId, school.timezone),
    };
  });
}

export interface JustificationInput {
  schoolYearId: string;
  staffMemberId: string;
  absentOn: string;
  kind: JustificationKind;
  note: string;
}

/**
 * Justifies a day of absence (US-34), within the delay of the rules counted from the end of
 * that day. A justified absence is never fined; a sickness is paid when the rules say so.
 */
export function justifyAbsence(
  school: SchoolContext,
  actor: Actor,
  input: JustificationInput,
  correlationId: string,
): Promise<{ staffAbsenceJustificationId: string; absentOn: string; kind: JustificationKind }> {
  return withTenant(school, async (db) => {
    // The rules of the open year give the delay: the client never picks a laxer year.
    await assertYearOpen(db, input.schoolYearId);
    const { rules } = await rulesInForce(db, input.schoolYearId);
    const locked = await db.query(
      'SELECT 1 FROM staff_members WHERE staff_member_id = $1 FOR UPDATE',
      [input.staffMemberId],
    );
    if (!locked.rowCount) throw notFound();
    await assertNotOwnSheet(db, input.staffMemberId, actor);
    await assertDayStillOpen(db, input.staffMemberId, input.absentOn);
    const timing = await db.query<{ is_future: boolean; is_late: boolean }>(
      `SELECT $1::date > (now() AT TIME ZONE $2)::date AS is_future,
              now() > ((($1::date + 1)::timestamp AT TIME ZONE $2)
                       + make_interval(hours => $3)) AS is_late`,
      [input.absentOn, school.timezone, rules.absenceJustificationHours],
    );
    if (timing.rows[0]?.is_future)
      throw new AppError('CLOCK_IN_FUTURE', 400, 'An absence is never justified in advance');
    if (timing.rows[0]?.is_late)
      throw new AppError('HR_JUSTIFICATION_LATE', 409, 'The delay to justify this absence is over');
    const current = await eventsInForce(db, input.staffMemberId, input.absentOn, school.timezone);
    if (current.arrival)
      throw new AppError('STAFF_WAS_PRESENT', 409, 'The person clocked in that day');
    try {
      const created = await db.query<{ staff_absence_justification_id: string }>(
        `INSERT INTO staff_absence_justifications (staff_member_id, absent_on, kind, note,
                                                   created_by, updated_by)
         VALUES ($1, $2::date, $3, $4, $5, $5) RETURNING staff_absence_justification_id`,
        [input.staffMemberId, input.absentOn, input.kind, input.note.trim(), actor.userId],
      );
      const id = created.rows[0]?.staff_absence_justification_id;
      if (!id) throw new Error('Justification not created');
      // Neither the note nor the kind: a sickness is health information.
      await record(db, {
        ...clockAudit(actor, correlationId),
        action: 'CREATE',
        entity: 'staff_absence_justifications',
        entityId: id,
        description: 'Staff absence justified',
        afterState: { staffMemberId: input.staffMemberId, absentOn: input.absentOn },
      });
      return { staffAbsenceJustificationId: id, absentOn: input.absentOn, kind: input.kind };
    } catch (error) {
      if (isUniqueViolation(error))
        throw new AppError('STAFF_ABSENCE_JUSTIFIED', 409, 'This absence is already justified');
      throw error;
    }
  });
}

interface StaffRow {
  staff_member_id: string;
  staff_number: string;
  first_name: string;
  last_name: string;
  kind: 'EMPLOYEE' | 'TEACHER';
  payroll_group: PayrollGroup;
  hired_on: string | null;
  is_active: boolean;
  base_salary: string | null;
}

export interface ClockMark {
  time: string;
  source: ClockSource;
  /** Who entered it, for an entry or a correction of the office. */
  enteredBy: string | null;
  reason: string | null;
}

export interface PersonDay {
  outcome: DayOutcome;
  expected: { startsAt: string; endsAt: string } | null;
  arrival: ClockMark | null;
  departure: ClockMark | null;
  justification: { kind: JustificationKind; note: string } | null;
  /** Fines of the day in cents; null when they depend on a salary not set. */
  fineCents: bigint | null;
}

interface ComputedPeople {
  today: string;
  staff: StaffRow[];
  days: Map<string, PersonDay[]>;
}

const monthOf = (date: string): string => date.slice(0, 7);

function expectedHours(
  person: StaffRow,
  date: string,
  own: Map<number, ScheduleDay> | undefined,
  rules: HrRules,
): { startsAt: string; endsAt: string } | null {
  // Teachers follow the timetable of their classes, which opti-school does not hold yet.
  if (person.kind === 'TEACHER' || !person.is_active) return null;
  if (person.hired_on && date < person.hired_on) return null;
  const weekday = weekdayOf(date);
  if (own && own.size > 0) {
    const day = own.get(weekday);
    return day ? { startsAt: day.startsAt, endsAt: day.endsAt } : null;
  }
  return rules.workingWeekdays.includes(weekday)
    ? { startsAt: rules.workStartsAt, endsAt: rules.workEndsAt }
    : null;
}

/**
 * Days of the people from one date to another, each evaluated under the rules, with the fines
 * of its month. The days before `from` in the same month are computed too, because the rank of
 * an anomaly counts from the first of the month; only [from, to] is returned.
 */
async function computePeople(
  db: Db,
  school: SchoolContext,
  rules: HrRules,
  period: { from: string; to: string },
  filter: {
    staffMemberId?: string;
    payrollGroup?: PayrollGroup;
    search?: string;
    workingDays?: number;
  },
): Promise<ComputedPeople> {
  const today = await todayOf(db, school.timezone);
  const to = period.to < today ? period.to : today;
  const start = `${monthOf(period.from)}-01`;
  const search = filter.search?.trim()
    ? `%${filter.search.trim().replace(/[\\%_]/g, '\\$&')}%`
    : null;
  const staff = await db.query<StaffRow>(
    `SELECT m.staff_member_id, m.staff_number, m.first_name, m.last_name, m.kind, m.payroll_group,
            to_char(m.hired_on, 'YYYY-MM-DD') AS hired_on, m.is_active, m.base_salary::text
       FROM staff_members m
      WHERE (m.is_active OR EXISTS (SELECT 1 FROM clock_events e
                                     WHERE e.staff_member_id = m.staff_member_id
                                       AND e.worked_on BETWEEN $1::date AND $2::date))
        AND ($3::uuid IS NULL OR m.staff_member_id = $3)
        AND ($4::varchar IS NULL OR m.payroll_group = $4)
        AND ($5::text IS NULL OR m.staff_number ILIKE $5
             OR concat_ws(' ', m.first_name, m.last_name) ILIKE $5
             OR concat_ws(' ', m.last_name, m.first_name) ILIKE $5)
      ORDER BY lower(m.last_name), lower(m.first_name), m.staff_number`,
    [period.from, period.to, filter.staffMemberId ?? null, filter.payrollGroup ?? null, search],
  );
  const days = new Map<string, PersonDay[]>();
  if (start > to || staff.rows.length === 0) return { today, staff: staff.rows, days };
  const ids = staff.rows.map((person) => person.staff_member_id);
  const schedules = await schedulesOf(db, ids);
  const events = await db.query<{
    staff_member_id: string;
    worked_on: string;
    kind: ClockKind;
    time: string;
    source: ClockSource;
    reason: string | null;
    entered_by: string | null;
  }>(
    `SELECT e.staff_member_id, to_char(e.worked_on, 'YYYY-MM-DD') AS worked_on, e.kind,
            to_char(e.occurred_at AT TIME ZONE $3, 'HH24:MI') AS time, e.source, e.reason,
            nullif(concat_ws(' ', u.first_name, u.last_name), '') AS entered_by
       FROM clock_events e LEFT JOIN users u ON u.user_id = e.created_by
      WHERE e.worked_on BETWEEN $1::date AND $2::date AND e.staff_member_id = ANY($4::uuid[])
        AND NOT EXISTS (SELECT 1 FROM clock_events s
                         WHERE s.supersedes_clock_event_id = e.clock_event_id)`,
    [start, to, school.timezone, ids],
  );
  // A day without any arrival in the whole school is a day the school was closed.
  const open = await db.query<{ day: string }>(
    `SELECT DISTINCT to_char(worked_on, 'YYYY-MM-DD') AS day FROM clock_events
      WHERE kind = 'ARRIVAL' AND worked_on BETWEEN $1::date AND $2::date`,
    [start, to],
  );
  const openDays = new Set(open.rows.map((row) => row.day));
  const justifications = await db.query<{
    staff_member_id: string;
    absent_on: string;
    kind: JustificationKind;
    note: string;
  }>(
    `SELECT staff_member_id, to_char(absent_on, 'YYYY-MM-DD') AS absent_on, kind, note
       FROM staff_absence_justifications
      WHERE is_active AND absent_on BETWEEN $1::date AND $2::date
        AND staff_member_id = ANY($3::uuid[])`,
    [start, to, ids],
  );
  const key = (staffMemberId: string, date: string): string => `${staffMemberId}|${date}`;
  const marks = new Map<string, { arrival?: ClockMark; departure?: ClockMark }>();
  for (const event of events.rows) {
    const mark: ClockMark = {
      time: event.time,
      source: event.source,
      enteredBy: event.source === 'MANUAL' ? event.entered_by : null,
      reason: event.reason,
    };
    const slot = marks.get(key(event.staff_member_id, event.worked_on)) ?? {};
    if (event.kind === 'ARRIVAL') slot.arrival = mark;
    else slot.departure = mark;
    marks.set(key(event.staff_member_id, event.worked_on), slot);
  }
  const justified = new Map(
    justifications.rows.map((row) => [
      key(row.staff_member_id, row.absent_on),
      { kind: row.kind, note: row.note },
    ]),
  );
  const dates = datesBetween(start, to);
  for (const person of staff.rows) {
    const own = schedules.get(person.staff_member_id);
    const personDays: PersonDay[] = dates.map((date) => {
      const expected = expectedHours(person, date, own, rules);
      const slot = marks.get(key(person.staff_member_id, date));
      const justification = justified.get(key(person.staff_member_id, date)) ?? null;
      const outcome = evaluateDay(
        {
          date,
          expected: expected
            ? { startMinute: minutesOf(expected.startsAt), endMinute: minutesOf(expected.endsAt) }
            : null,
          arrivalMinute: slot?.arrival ? minutesOf(slot.arrival.time) : null,
          departureMinute: slot?.departure ? minutesOf(slot.departure.time) : null,
          justification: justification?.kind ?? null,
          isClosedDay: !openDays.has(date),
          isOver: date < today,
        },
        rules,
      );
      return {
        outcome,
        expected,
        arrival: slot?.arrival ?? null,
        departure: slot?.departure ?? null,
        justification,
        fineCents: 0n,
      };
    });
    // Fines month by month, the ranks restarting on the first of each month.
    for (const month of new Set(personDays.map((day) => monthOf(day.outcome.date)))) {
      const ofMonth = personDays.filter((day) => monthOf(day.outcome.date) === month);
      const salary = {
        baseSalary: person.base_salary,
        workingDays: filter.workingDays ?? workingDaysOfMonth(month, rules.workingWeekdays),
      };
      for (const charge of monthFines(
        ofMonth.map((day) => day.outcome),
        rules,
      )) {
        const day = ofMonth.find((item) => item.outcome.date === charge.date);
        if (!day) continue;
        const cents = fineCents(charge.value, rules.fineKind, salary);
        day.fineCents = cents === null || day.fineCents === null ? null : day.fineCents + cents;
      }
    }
    days.set(
      person.staff_member_id,
      personDays.filter((day) => day.outcome.date >= period.from),
    );
  }
  return { today, staff: staff.rows, days };
}

export const HISTORY_SITUATIONS = [
  'PRESENT',
  'LATE',
  'ABSENT',
  'EXCUSED',
  'MISSED_EXIT',
  'EARLY_DEPARTURE',
] as const;
export type HistorySituation = (typeof HISTORY_SITUATIONS)[number];

function matches(day: PersonDay, situation: HistorySituation | undefined): boolean {
  const { outcome } = day;
  if (outcome.situation === 'NOT_EXPECTED' || outcome.situation === 'CLOSED') return false;
  if (!situation) return true;
  if (situation === 'LATE') return outcome.isLate;
  if (situation === 'MISSED_EXIT') return outcome.isMissedExit;
  if (situation === 'EARLY_DEPARTURE') return outcome.isEarlyDeparture;
  return outcome.situation === situation;
}

interface Counters {
  expectedDays: number;
  clockedDays: number;
  lateCount: number;
  majorLateCount: number;
  absenceCount: number;
  excusedCount: number;
  missedExitCount: number;
  earlyDepartureCount: number;
  deductibleAbsenceDays: number;
  workedMinutes: number;
  fineCents: bigint | null;
}

function count(days: readonly PersonDay[]): Counters {
  const totals: Counters = {
    expectedDays: 0,
    clockedDays: 0,
    lateCount: 0,
    majorLateCount: 0,
    absenceCount: 0,
    excusedCount: 0,
    missedExitCount: 0,
    earlyDepartureCount: 0,
    deductibleAbsenceDays: 0,
    workedMinutes: 0,
    fineCents: 0n,
  };
  for (const day of days) {
    const { outcome } = day;
    if (day.expected && outcome.situation !== 'CLOSED') totals.expectedDays += 1;
    if (day.arrival) totals.clockedDays += 1;
    if (outcome.isLate) totals.lateCount += 1;
    if (outcome.isMajorLate) totals.majorLateCount += 1;
    if (outcome.situation === 'ABSENT') totals.absenceCount += 1;
    if (outcome.situation === 'EXCUSED') totals.excusedCount += 1;
    if (outcome.isMissedExit) totals.missedExitCount += 1;
    if (outcome.isEarlyDeparture) totals.earlyDepartureCount += 1;
    if (outcome.isDeductibleAbsence) totals.deductibleAbsenceDays += 1;
    totals.workedMinutes += outcome.creditedMinutes;
    totals.fineCents =
      totals.fineCents === null || day.fineCents === null ? null : totals.fineCents + day.fineCents;
  }
  return totals;
}

const money = (cents: bigint | null): string | null => (cents === null ? null : fromCents(cents));

export interface HistoryQuery {
  schoolYearId: string;
  from: string;
  to: string;
  staffMemberId?: string;
  payrollGroup?: PayrollGroup;
  situation?: HistorySituation;
  /** Name or staff number of the people, in the body of the request only. */
  search?: string;
  view: 'SUMMARY' | 'DAILY';
  page: number;
  pageSize: number;
  exportFormat?: 'COPY' | 'CSV' | 'XLSX' | 'PDF' | 'PRINT';
}

interface PersonRef {
  staffMemberId: string;
  staffNumber: string;
  fullName: string;
  kind: 'EMPLOYEE' | 'TEACHER';
  payrollGroup: PayrollGroup;
}

export interface HistorySummaryRow extends PersonRef {
  /** Teachers follow the timetable: their lates and absences are not computed. */
  followsTimetable: boolean;
  expectedDays: number;
  clockedDays: number;
  lateCount: number;
  majorLateCount: number;
  absenceCount: number;
  excusedCount: number;
  missedExitCount: number;
  earlyDepartureCount: number;
  workedMinutes: number;
  /** Only for who reads the payroll. */
  fineAmount?: string | null;
}

export interface HistoryDailyRow extends PersonRef {
  date: string;
  situation: DaySituation;
  expectedStartsAt: string | null;
  expectedEndsAt: string | null;
  arrival: ClockMark | null;
  departure: ClockMark | null;
  lateMinutes: number;
  isLate: boolean;
  isMajorLate: boolean;
  isMissedExit: boolean;
  isEarlyDeparture: boolean;
  workedMinutes: number;
  justification: { kind: JustificationKind; note: string } | null;
  fineAmount?: string | null;
}

export interface ClockHistory {
  mode: HrRules['mode'];
  currencyCode: string;
  kpis: {
    clockedDays: number;
    lateCount: number;
    absenceCount: number;
    missedExitCount: number;
    fineAmount?: string | null;
  };
  items: (HistorySummaryRow | HistoryDailyRow)[];
  total: number;
}

/**
 * History of the clocking (US-36), filtered by period, person, pay group and situation, as a
 * summary per person or day by day. The figures are computed from the events, never stored.
 */
export function clockHistory(
  school: SchoolContext,
  actor: Actor,
  query: HistoryQuery,
  correlationId: string,
): Promise<ClockHistory> {
  if (query.from > query.to)
    throw new AppError('CLOCK_PERIOD_INVALID', 400, 'The period ends before it starts');
  if (datesBetween(query.from, query.to).length > MAX_PERIOD_DAYS)
    throw new AppError('CLOCK_PERIOD_INVALID', 400, 'The period is longer than a year');
  const seesFines = decide(actor, 'PAYROLL_READ').allowed;
  return withTenant(school, async (db) => {
    const { rules } = await rulesInForce(db, query.schoolYearId);
    const computed = await computePeople(db, school, rules, query, query);
    const ref = (person: StaffRow): PersonRef => ({
      staffMemberId: person.staff_member_id,
      staffNumber: person.staff_number,
      fullName: `${person.first_name} ${person.last_name}`,
      kind: person.kind,
      payrollGroup: person.payroll_group,
    });
    const shown: PersonDay[] = [];
    const rows: (HistorySummaryRow | HistoryDailyRow)[] = [];
    if (query.view === 'SUMMARY') {
      for (const person of computed.staff) {
        const personDays = computed.days.get(person.staff_member_id) ?? [];
        const kept = personDays.filter((day) => matches(day, query.situation));
        if (query.situation && kept.length === 0) continue;
        shown.push(...kept);
        const totals = count(personDays);
        rows.push({
          ...ref(person),
          followsTimetable: person.kind === 'TEACHER',
          expectedDays: totals.expectedDays,
          clockedDays: totals.clockedDays,
          lateCount: totals.lateCount,
          majorLateCount: totals.majorLateCount,
          absenceCount: totals.absenceCount,
          excusedCount: totals.excusedCount,
          missedExitCount: totals.missedExitCount,
          earlyDepartureCount: totals.earlyDepartureCount,
          workedMinutes: totals.workedMinutes,
          ...(seesFines ? { fineAmount: money(totals.fineCents) } : {}),
        });
      }
    } else {
      const daily: { person: StaffRow; day: PersonDay }[] = [];
      for (const person of computed.staff)
        for (const day of computed.days.get(person.staff_member_id) ?? [])
          if (matches(day, query.situation)) daily.push({ person, day });
      // The latest day first; the people in the order of their names within a day.
      const ordered = daily.toSorted((a, b) =>
        b.day.outcome.date.localeCompare(a.day.outcome.date),
      );
      for (const { person, day } of ordered) {
        shown.push(day);
        rows.push({
          ...ref(person),
          date: day.outcome.date,
          situation: day.outcome.situation,
          expectedStartsAt: day.expected?.startsAt ?? null,
          expectedEndsAt: day.expected?.endsAt ?? null,
          arrival: day.arrival,
          departure: day.departure,
          lateMinutes: day.outcome.lateMinutes,
          isLate: day.outcome.isLate,
          isMajorLate: day.outcome.isMajorLate,
          isMissedExit: day.outcome.isMissedExit,
          isEarlyDeparture: day.outcome.isEarlyDeparture,
          workedMinutes: day.outcome.creditedMinutes,
          justification: day.justification,
          ...(seesFines ? { fineAmount: money(day.fineCents) } : {}),
        });
      }
    }
    const totals = count(shown);
    const limit = query.exportFormat ? EXPORT_ROW_LIMIT : query.pageSize;
    const offset = query.exportFormat ? 0 : (query.page - 1) * query.pageSize;
    if (query.exportFormat)
      await record(db, {
        ...clockAudit(actor, correlationId),
        action: 'EXPORT',
        entity: 'clock_events',
        description: 'Clocking history exported',
        afterState: {
          format: query.exportFormat,
          view: query.view,
          from: query.from,
          to: query.to,
          situation: query.situation ?? null,
          payrollGroup: query.payrollGroup ?? null,
          hasPerson: Boolean(query.staffMemberId),
          hasSearch: Boolean(query.search?.trim()),
          rowCount: Math.min(rows.length, limit),
        },
      });
    return {
      mode: rules.mode,
      currencyCode: school.currencyCode,
      kpis: {
        clockedDays: totals.clockedDays,
        lateCount: totals.lateCount,
        absenceCount: totals.absenceCount,
        missedExitCount: totals.missedExitCount,
        ...(seesFines ? { fineAmount: money(totals.fineCents) } : {}),
      },
      items: rows.slice(offset, offset + limit),
      total: rows.length,
    };
  });
}

export interface MonthClockFigures {
  deductibleAbsenceDays: number;
  absenceCount: number;
  lateCount: number;
  missedExitCount: number;
  /** Fines of the month in cents; null when they depend on a salary not set. */
  fineCents: bigint | null;
}

/**
 * Clocking figures of a month for the pay (US-32): the days to deduct and the fines, for one
 * person or for all. Computed up to today; a month to come has no figure.
 */
export async function monthClockFigures(
  db: Db,
  school: SchoolContext,
  rules: HrRules,
  month: string,
  filter: { staffMemberId?: string; workingDays?: number } = {},
): Promise<Map<string, MonthClockFigures>> {
  const [year = 0, monthIndex = 1] = month.split('-').map(Number);
  const last = new Date(Date.UTC(year, monthIndex, 0)).getUTCDate();
  const computed = await computePeople(
    db,
    school,
    rules,
    { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` },
    filter,
  );
  const figures = new Map<string, MonthClockFigures>();
  for (const [staffMemberId, personDays] of computed.days) {
    const totals = count(personDays);
    figures.set(staffMemberId, {
      deductibleAbsenceDays: totals.deductibleAbsenceDays,
      absenceCount: totals.absenceCount,
      lateCount: totals.lateCount,
      missedExitCount: totals.missedExitCount,
      fineCents: totals.fineCents,
    });
  }
  return figures;
}

/** Staff the office may clock for, for its lists (US-36). */
export function listClockStaff(school: SchoolContext): Promise<PersonRef[]> {
  return withTenant(school, async (db) => {
    const rows = await db.query<StaffRow>(
      `SELECT staff_member_id, staff_number, first_name, last_name, kind, payroll_group
         FROM staff_members WHERE is_active
        ORDER BY lower(last_name), lower(first_name), staff_number`,
    );
    return rows.rows.map((person) => ({
      staffMemberId: person.staff_member_id,
      staffNumber: person.staff_number,
      fullName: `${person.first_name} ${person.last_name}`,
      kind: person.kind,
      payrollGroup: person.payroll_group,
    }));
  });
}

export interface MyClock {
  hasStaffSheet: boolean;
  today: string;
  arrival: string | null;
  departure: string | null;
  month: {
    clockedDays: number;
    lateCount: number;
    absenceCount: number;
    missedExitCount: number;
  } | null;
}

/** The day and the month of the person signed in (US-36): what its own scans gave. */
export function myClock(
  school: SchoolContext,
  actor: Actor,
  schoolYearId: string,
): Promise<MyClock> {
  return withTenant(school, async (db) => {
    const today = await todayOf(db, school.timezone);
    const found = await db.query<{ staff_member_id: string }>(
      'SELECT staff_member_id FROM staff_members WHERE user_id = $1 AND is_active',
      [actor.userId],
    );
    const staffMemberId = found.rows[0]?.staff_member_id;
    if (!staffMemberId)
      return { hasStaffSheet: false, today, arrival: null, departure: null, month: null };
    const current = await eventsInForce(db, staffMemberId, today, school.timezone);
    const { rules } = await rulesInForce(db, schoolYearId);
    const computed = await computePeople(
      db,
      school,
      rules,
      { from: `${monthOf(today)}-01`, to: today },
      { staffMemberId },
    );
    const totals = count(computed.days.get(staffMemberId) ?? []);
    return {
      hasStaffSheet: true,
      today,
      arrival: current.arrival?.time ?? null,
      departure: current.departure?.time ?? null,
      month: {
        clockedDays: totals.clockedDays,
        lateCount: totals.lateCount,
        absenceCount: totals.absenceCount,
        missedExitCount: totals.missedExitCount,
      },
    };
  });
}
