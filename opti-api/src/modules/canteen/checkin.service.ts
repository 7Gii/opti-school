import { record } from '../../common/audit/audit.js';
import { type Actor } from '../../common/auth/authorize.js';
import { type SchoolContext } from '../../common/auth/school-context.js';
import { AppError } from '../../common/errors/app-error.js';
import { type Db, withTenant } from '../../db/tenant.js';
import { schoolToday } from '../fees/dues.service.js';
import { daycareAmount, type Formula } from '../services/service-periods.js';
import { assertServiceNotOverpaid } from '../services/subscription.service.js';
import { assertYearWritable } from '../structure/year.service.js';
import { bracketsOf } from './canteen.service.js';

export type DayService = 'CANTEEN' | 'DAYCARE';

export interface ReportShown {
  parentReportId: string;
  kind: 'CANTEEN_ABSENCE' | 'ALLERGY' | 'OTHER';
  channel: 'PHONE' | 'WHATSAPP' | 'IN_PERSON';
  note: string;
}

export interface DayRow {
  enrollmentId: string;
  studentName: string;
  registrationNumber: string;
  className: string;
  formula: Formula;
  /** Canteen: present, absent, or not pointed yet. */
  isPresent: boolean | null;
  /** Daycare: the time the child was picked up and the amount of its bracket. */
  pickedUpAt: string | null;
  amount: string | null;
  /** Reports of the parents that cover the day (US-40). */
  reports: ReportShown[];
}

/**
 * The students to point on a day (US-39): those whose subscription to the service covers it,
 * with what was pointed and the reports of their parents for that day.
 */
export function serviceDay(
  school: SchoolContext,
  query: { schoolYearId: string; service: DayService; date: string; classId?: string },
): Promise<{ date: string; service: DayService; currencyCode: string; rows: DayRow[] }> {
  return withTenant(school, async (db) => {
    const rows = await db.query<{
      enrollment_id: string;
      student_id: string;
      first_name: string;
      last_name: string;
      registration_number: string;
      class_name: string;
      formula: Formula;
      is_present: boolean | null;
      picked_up_at: string | null;
      amount: string | null;
    }>(
      `SELECT e.enrollment_id, st.student_id, st.first_name, st.last_name, st.registration_number,
              c.name AS class_name, s.formula, cc.is_present,
              to_char(dc.picked_up_at, 'HH24:MI') AS picked_up_at, dc.amount::text
         FROM service_subscriptions s
         JOIN enrollments e ON e.enrollment_id = s.enrollment_id AND e.status = 'ACTIVE'
         JOIN students st ON st.student_id = e.student_id
         JOIN classes c ON c.class_id = e.class_id
         LEFT JOIN canteen_checkins cc ON cc.enrollment_id = e.enrollment_id
              AND cc.served_on = $3::date AND $2 = 'CANTEEN'
         LEFT JOIN daycare_checkins dc ON dc.enrollment_id = e.enrollment_id
              AND dc.attended_on = $3::date AND dc.is_active AND $2 = 'DAYCARE'
        WHERE s.school_year_id = $1 AND s.service = $2 AND s.starts_on <= $3::date
          AND (s.ends_on IS NULL OR s.ends_on >= $3::date)
          AND ($4::uuid IS NULL OR e.class_id = $4)
        ORDER BY lower(c.name), lower(st.last_name), lower(st.first_name)`,
      [query.schoolYearId, query.service, query.date, query.classId ?? null],
    );
    const reports = await db.query<{
      parent_report_id: string;
      student_id: string;
      kind: ReportShown['kind'];
      channel: ReportShown['channel'];
      note: string;
    }>(
      `SELECT parent_report_id, student_id, kind, channel, note FROM parent_reports
        WHERE is_active AND student_id = ANY($1::uuid[])
          -- An allergy holds until closed; another report without end covers its day only.
          AND (kind = 'ALLERGY'
               OR (starts_on <= $2::date AND COALESCE(ends_on, starts_on) >= $2::date))
        ORDER BY created_at`,
      [rows.rows.map((row) => row.student_id), query.date],
    );
    return {
      date: query.date,
      service: query.service,
      currencyCode: school.currencyCode,
      rows: rows.rows.map((row) => ({
        enrollmentId: row.enrollment_id,
        studentName: `${row.first_name} ${row.last_name}`,
        registrationNumber: row.registration_number,
        className: row.class_name,
        formula: row.formula,
        isPresent: row.is_present,
        pickedUpAt: row.picked_up_at,
        amount: row.amount,
        reports: reports.rows
          .filter((report) => report.student_id === row.student_id)
          .map((report) => ({
            parentReportId: report.parent_report_id,
            kind: report.kind,
            channel: report.channel,
            note: report.note,
          })),
      })),
    };
  });
}

/** Year of the enrollments pointed, checked writable, and the day never in the future. */
async function assertPointable(
  db: Db,
  school: SchoolContext,
  service: DayService,
  date: string,
  enrollmentIds: readonly string[],
): Promise<string> {
  if (date > (await schoolToday(db, school.timezone)))
    throw new AppError('CHECKIN_IN_FUTURE', 400, 'A day is never pointed in advance');
  const covered = await db.query<{ enrollment_id: string; school_year_id: string }>(
    // Subscriptions to a service never overlap: one row per enrollment covered.
    `SELECT s.enrollment_id, s.school_year_id FROM service_subscriptions s
       JOIN enrollments e ON e.enrollment_id = s.enrollment_id
      WHERE s.enrollment_id = ANY($1::uuid[]) AND s.service = $2 AND s.starts_on <= $3::date
        AND (s.ends_on IS NULL OR s.ends_on >= $3::date)
      FOR UPDATE OF e`,
    [enrollmentIds, service, date],
  );
  if (covered.rowCount !== new Set(enrollmentIds).size)
    throw new AppError('SERVICE_NOT_SUBSCRIBED', 409, 'A student is not subscribed that day');
  const years = new Set(covered.rows.map((row) => row.school_year_id));
  for (const year of years) await assertYearWritable(db, year);
  return [...years][0] ?? '';
}

/**
 * Canteen attendance of a day (US-39). A present day is owed by a subscription by the day; a
 * day already paid is never turned absent (SERVICE_ALREADY_PAID).
 */
export function pointCanteen(
  school: SchoolContext,
  actor: Actor,
  input: { date: string; marks: readonly { enrollmentId: string; isPresent: boolean }[] },
  correlationId: string,
): Promise<{ date: string; pointed: number }> {
  return withTenant(school, async (db) => {
    const ids = input.marks.map((mark) => mark.enrollmentId);
    await assertPointable(db, school, 'CANTEEN', input.date, ids);
    for (const mark of input.marks)
      await db.query(
        `INSERT INTO canteen_checkins (enrollment_id, served_on, is_present, created_by, updated_by)
         VALUES ($1, $2::date, $3, $4, $4)
         ON CONFLICT (enrollment_id, served_on) DO UPDATE
           SET is_present = EXCLUDED.is_present, updated_at = now(),
               updated_by = EXCLUDED.updated_by`,
        [mark.enrollmentId, input.date, mark.isPresent, actor.userId],
      );
    for (const mark of input.marks.filter((item) => !item.isPresent))
      await assertServiceNotOverpaid(db, school, mark.enrollmentId, 'CANTEEN');
    await record(db, {
      actorId: actor.userId,
      actorKind: 'SCHOOL_USER',
      dataClass: 'D2_PERSONAL',
      action: 'UPDATE',
      entity: 'canteen_checkins',
      description: 'Canteen attendance pointed',
      afterState: {
        date: input.date,
        pointed: input.marks.length,
        present: input.marks.filter((mark) => mark.isPresent).length,
      },
      correlationId,
    });
    return { date: input.date, pointed: input.marks.length };
  });
}

/**
 * Daycare of a day (US-39): the time each child was picked up gives the amount of its bracket,
 * kept as charged. No time takes the day off, unless it was already paid.
 */
export function pointDaycare(
  school: SchoolContext,
  actor: Actor,
  input: { date: string; marks: readonly { enrollmentId: string; pickedUpAt: string | null }[] },
  correlationId: string,
): Promise<{ date: string; pointed: number }> {
  return withTenant(school, async (db) => {
    const ids = input.marks.map((mark) => mark.enrollmentId);
    const yearId = await assertPointable(db, school, 'DAYCARE', input.date, ids);
    const brackets = await bracketsOf(db, yearId);
    for (const mark of input.marks) {
      if (mark.pickedUpAt === null) {
        await db.query(
          `UPDATE daycare_checkins SET is_active = FALSE, updated_at = now(), updated_by = $3
            WHERE enrollment_id = $1 AND attended_on = $2::date AND is_active`,
          [mark.enrollmentId, input.date, actor.userId],
        );
        continue;
      }
      const amount = daycareAmount(brackets, mark.pickedUpAt);
      if (amount === null)
        throw new AppError('DAYCARE_TARIFF_MISSING', 409, 'The daycare has no bracket this year');
      await db.query(
        `INSERT INTO daycare_checkins (enrollment_id, attended_on, picked_up_at, amount,
                                       currency_code, created_by, updated_by)
         VALUES ($1, $2::date, $3, $4, $5, $6, $6)
         ON CONFLICT (enrollment_id, attended_on) DO UPDATE
           SET picked_up_at = EXCLUDED.picked_up_at, amount = EXCLUDED.amount, is_active = TRUE,
               updated_at = now(), updated_by = EXCLUDED.updated_by`,
        [mark.enrollmentId, input.date, mark.pickedUpAt, amount, school.currencyCode, actor.userId],
      );
    }
    for (const id of ids) await assertServiceNotOverpaid(db, school, id, 'DAYCARE');
    await record(db, {
      actorId: actor.userId,
      actorKind: 'SCHOOL_USER',
      dataClass: 'D2_PERSONAL',
      action: 'UPDATE',
      entity: 'daycare_checkins',
      description: 'Daycare pointed',
      afterState: {
        date: input.date,
        pointed: input.marks.filter((mark) => mark.pickedUpAt).length,
        removed: input.marks.filter((mark) => !mark.pickedUpAt).length,
      },
      correlationId,
    });
    return { date: input.date, pointed: input.marks.length };
  });
}
