import { record } from '../../common/audit/audit.js';
import { type Actor } from '../../common/auth/authorize.js';
import { type SchoolContext } from '../../common/auth/school-context.js';
import { withTenant } from '../../db/tenant.js';
import { EXPORT_ROW_LIMIT } from '../structure/class.service.js';

export const SITUATIONS = ['UNPAID', 'PARTIAL', 'SETTLED', 'NO_FEES'] as const;
export type Situation = (typeof SITUATIONS)[number];

/**
 * Money of each active enrollment of a year ($1), all its fee lines summed, or the lines of one
 * fee type ($2). Paid counts the validated receipts only (US-07, US-21).
 */
export const BALANCES = `balance AS (
  SELECT e.enrollment_id, e.student_id, e.class_id, e.kind,
         COALESCE(sum(l.gross_amount), 0) AS gross,
         COALESCE(sum(l.scholarship_amount), 0) AS scholarship,
         COALESCE(sum(l.discount_amount), 0) AS discount,
         COALESCE(sum(l.protection_amount), 0) AS protection,
         COALESCE(sum(l.prorata_amount), 0) AS prorata,
         COALESCE(sum(l.penalty_amount), 0) AS penalty,
         COALESCE(sum(l.gross_amount - l.waived_amount + l.penalty_amount), 0) AS expected,
         COALESCE(sum(l.paid_amount), 0) AS paid,
         COALESCE(bool_or(l.scholarship_amount > 0), FALSE) AS has_scholarship,
         COALESCE(bool_or(l.protection_amount > 0), FALSE) AS is_protected,
         min(l.due_on) FILTER (
           WHERE l.gross_amount - l.waived_amount + l.penalty_amount > l.paid_amount
         ) AS next_due_on
    FROM enrollments e
    LEFT JOIN enrollment_fee_lines l
      ON l.enrollment_id = e.enrollment_id AND ($2::uuid IS NULL OR l.fee_type_id = $2)
   WHERE e.school_year_id = $1 AND e.status = 'ACTIVE'
   GROUP BY e.enrollment_id
), situated AS (
  SELECT b.*, GREATEST(b.expected - b.paid, 0) AS remaining,
         CASE WHEN b.expected <= 0 THEN 'NO_FEES'
              WHEN b.paid >= b.expected THEN 'SETTLED'
              WHEN b.paid > 0 THEN 'PARTIAL'
              ELSE 'UNPAID' END AS situation
    FROM balance b
)`;

export interface Aggregate {
  studentCount: number;
  newCount: number;
  returningCount: number;
  scholarshipCount: number;
  protectedCount: number;
  settledCount: number;
  partialCount: number;
  unpaidCount: number;
  noFeesCount: number;
  /** The cascade of US-07: gross less each kind of waiver, plus the penalties, is expected. */
  grossAmount: string;
  scholarshipAmount: string;
  discountAmount: string;
  protectionAmount: string;
  prorataAmount: string;
  penaltyAmount: string;
  expectedAmount: string;
  paidAmount: string;
  remainingAmount: string;
  /** Paid over expected, rounded to the whole percent; 0 when nothing is expected. */
  rate: number;
}

interface AggregateRow {
  student_count: number;
  new_count: number;
  returning_count: number;
  scholarship_count: number;
  protected_count: number;
  settled_count: number;
  partial_count: number;
  unpaid_count: number;
  no_fees_count: number;
  gross: string;
  scholarship: string;
  discount: string;
  protection: string;
  prorata: string;
  penalty: string;
  expected: string;
  paid: string;
  remaining: string;
  rate: number;
}

const money = (column: string): string =>
  `COALESCE(sum(s.${column}), 0)::numeric(14,2)::text AS ${column}`;
const AGGREGATES = `
  count(s.enrollment_id)::int AS student_count,
  count(*) FILTER (WHERE s.kind = 'NEW')::int AS new_count,
  count(*) FILTER (WHERE s.kind = 'RETURNING')::int AS returning_count,
  count(*) FILTER (WHERE s.has_scholarship)::int AS scholarship_count,
  count(*) FILTER (WHERE s.is_protected)::int AS protected_count,
  count(*) FILTER (WHERE s.situation = 'SETTLED')::int AS settled_count,
  count(*) FILTER (WHERE s.situation = 'PARTIAL')::int AS partial_count,
  count(*) FILTER (WHERE s.situation = 'UNPAID')::int AS unpaid_count,
  count(*) FILTER (WHERE s.situation = 'NO_FEES')::int AS no_fees_count,
  ${['gross', 'scholarship', 'discount', 'protection', 'prorata', 'penalty', 'expected', 'paid', 'remaining'].map(money).join(',\n  ')},
  CASE WHEN COALESCE(sum(s.expected), 0) > 0
       THEN round(COALESCE(sum(s.paid), 0) * 100 / sum(s.expected))::int ELSE 0 END AS rate`;

const toAggregate = (row: AggregateRow): Aggregate => ({
  studentCount: row.student_count,
  newCount: row.new_count,
  returningCount: row.returning_count,
  scholarshipCount: row.scholarship_count,
  protectedCount: row.protected_count,
  settledCount: row.settled_count,
  partialCount: row.partial_count,
  unpaidCount: row.unpaid_count,
  noFeesCount: row.no_fees_count,
  grossAmount: row.gross,
  scholarshipAmount: row.scholarship,
  discountAmount: row.discount,
  protectionAmount: row.protection,
  prorataAmount: row.prorata,
  penaltyAmount: row.penalty,
  expectedAmount: row.expected,
  paidAmount: row.paid,
  remainingAmount: row.remaining,
  rate: row.rate,
});

export interface FinanceOverview {
  currencyCode: string;
  total: Aggregate;
  sections: ({ sectionId: string; sectionCode: string } & Aggregate)[];
  classes: ({
    classId: string;
    className: string;
    sectionId: string;
    sectionCode: string;
  } & Aggregate)[];
  feeTypes: {
    feeTypeId: string;
    name: string;
    expectedAmount: string;
    paidAmount: string;
    remainingAmount: string;
    rate: number;
  }[];
}

/**
 * Headcount and money of a year, in total, by section and by class (US-07, US-24), and by fee
 * type (US-25). Aggregates only: no student is named.
 */
export function getFinanceOverview(
  school: SchoolContext,
  schoolYearId: string,
  sectionId?: string,
): Promise<FinanceOverview> {
  return withTenant(school, async (db) => {
    const grouped = await db.query<
      AggregateRow & {
        section_id: string | null;
        section_code: string | null;
        class_id: string | null;
        class_name: string | null;
      }
    >(
      `WITH ${BALANCES}
       SELECT sec.section_id, sec.section_code, c.class_id, c.name AS class_name, ${AGGREGATES}
         FROM classes c
         JOIN levels lv ON lv.level_id = c.level_id
         JOIN sections sec ON sec.section_id = lv.section_id
         LEFT JOIN situated s ON s.class_id = c.class_id
        WHERE c.school_year_id = $1 AND c.is_active AND ($3::uuid IS NULL OR sec.section_id = $3)
        GROUP BY GROUPING SETS (
          (sec.section_id, sec.section_code, sec.sort_order, lv.sort_order, c.class_id, c.name),
          (sec.section_id, sec.section_code, sec.sort_order),
          ()
        )
        ORDER BY sec.sort_order NULLS FIRST, lv.sort_order NULLS FIRST, lower(c.name)`,
      [schoolYearId, null, sectionId ?? null],
    );
    const feeTypes = await db.query<{
      fee_type_id: string;
      name: string;
      expected: string;
      paid: string;
      remaining: string;
      rate: number;
    }>(
      `SELECT ft.fee_type_id, ft.name,
              COALESCE(sum(l.gross_amount - l.waived_amount + l.penalty_amount), 0)
                ::numeric(14,2)::text AS expected,
              COALESCE(sum(l.paid_amount), 0)::numeric(14,2)::text AS paid,
              COALESCE(sum(GREATEST(l.gross_amount - l.waived_amount + l.penalty_amount
                                    - l.paid_amount, 0)), 0)::numeric(14,2)::text AS remaining,
              CASE WHEN COALESCE(sum(l.gross_amount - l.waived_amount + l.penalty_amount), 0) > 0
                   THEN round(COALESCE(sum(l.paid_amount), 0) * 100
                              / sum(l.gross_amount - l.waived_amount + l.penalty_amount))::int
                   ELSE 0 END AS rate
         FROM fee_types ft
         LEFT JOIN (
           SELECT l.* FROM enrollment_fee_lines l
             JOIN enrollments e ON e.enrollment_id = l.enrollment_id AND e.status = 'ACTIVE'
             JOIN classes c ON c.class_id = l.class_id
             JOIN levels lv ON lv.level_id = c.level_id
            WHERE l.school_year_id = $1 AND ($2::uuid IS NULL OR lv.section_id = $2)
         ) l ON l.fee_type_id = ft.fee_type_id
        WHERE ft.school_year_id = $1 AND ft.is_active
        GROUP BY ft.fee_type_id, ft.name, ft.sort_order ORDER BY ft.sort_order, lower(ft.name)`,
      [schoolYearId, sectionId ?? null],
    );
    const total = grouped.rows.find((row) => row.section_id === null);
    return {
      currencyCode: school.currencyCode,
      total: toAggregate(
        total ?? {
          student_count: 0,
          new_count: 0,
          returning_count: 0,
          scholarship_count: 0,
          protected_count: 0,
          settled_count: 0,
          partial_count: 0,
          unpaid_count: 0,
          no_fees_count: 0,
          gross: '0.00',
          scholarship: '0.00',
          discount: '0.00',
          protection: '0.00',
          prorata: '0.00',
          penalty: '0.00',
          expected: '0.00',
          paid: '0.00',
          remaining: '0.00',
          rate: 0,
        },
      ),
      sections: grouped.rows
        .filter((row) => row.section_id !== null && row.class_id === null)
        .map((row) => ({
          sectionId: row.section_id ?? '',
          sectionCode: row.section_code ?? '',
          ...toAggregate(row),
        })),
      classes: grouped.rows
        .filter((row) => row.class_id !== null)
        .map((row) => ({
          classId: row.class_id ?? '',
          className: row.class_name ?? '',
          sectionId: row.section_id ?? '',
          sectionCode: row.section_code ?? '',
          ...toAggregate(row),
        })),
      feeTypes: feeTypes.rows.map((row) => ({
        feeTypeId: row.fee_type_id,
        name: row.name,
        expectedAmount: row.expected,
        paidAmount: row.paid,
        remainingAmount: row.remaining,
        rate: row.rate,
      })),
    };
  });
}

export interface RecoveryStudent {
  enrollmentId: string;
  studentId: string;
  studentName: string;
  registrationNumber: string;
  classId: string;
  className: string;
  guardianPhone: string | null;
  expectedAmount: string;
  paidAmount: string;
  remainingAmount: string;
  nextDueOn: string | null;
  situation: Situation;
}

const SORTS = {
  student: 'lower(st.last_name), lower(st.first_name)',
  class: 'lower(c.name)',
  expected: 's.expected',
  paid: 's.paid',
  remaining: 's.remaining',
} as const;
export type RecoverySort = keyof typeof SORTS;

export interface RecoveryQuery {
  schoolYearId: string;
  classId?: string;
  sectionId?: string;
  feeTypeId?: string;
  situation?: Situation;
  search?: string;
  sort?: RecoverySort;
  direction?: 'asc' | 'desc';
  page: number;
  pageSize: number;
  exportFormat?: 'COPY' | 'CSV' | 'XLSX' | 'PDF' | 'PRINT';
}

/** Students of a year by situation: unpaid, partial, settled, without fees owed (US-25). */
export async function listRecoveryStudents(
  school: SchoolContext,
  actor: Actor,
  query: RecoveryQuery,
  correlationId: string,
): Promise<{ items: RecoveryStudent[]; total: number; currencyCode: string }> {
  return withTenant(school, async (db) => {
    const filters = ['TRUE'];
    const values: unknown[] = [query.schoolYearId, query.feeTypeId ?? null];
    const add = (sql: string, value: unknown): void => {
      values.push(value);
      filters.push(sql.replaceAll('?', `$${values.length}`));
    };
    if (query.classId) add('s.class_id = ?', query.classId);
    if (query.sectionId) add('lv.section_id = ?', query.sectionId);
    if (query.situation) add('s.situation = ?', query.situation);
    if (query.search?.trim())
      add(
        `(st.registration_number ILIKE ? OR concat_ws(' ', st.first_name, st.last_name) ILIKE ?
          OR concat_ws(' ', st.last_name, st.first_name) ILIKE ?)`,
        `%${query.search.trim().replace(/[\\%_]/g, '\\$&')}%`,
      );
    const from = `FROM situated s
      JOIN students st ON st.student_id = s.student_id
      JOIN classes c ON c.class_id = s.class_id
      JOIN levels lv ON lv.level_id = c.level_id
      LEFT JOIN student_guardians sg
        ON sg.student_id = st.student_id AND sg.is_primary AND sg.is_active
      LEFT JOIN guardians g ON g.guardian_id = sg.guardian_id
      WHERE ${filters.join(' AND ')}`;
    const direction = query.direction === 'desc' ? 'DESC' : 'ASC';
    const natural = 'lower(st.last_name), lower(st.first_name), st.student_id';
    const order = query.sort
      ? `${SORTS[query.sort]
          .split(', ')
          .map((column) => `${column} ${direction}`)
          .join(', ')}, ${natural}`
      : natural;
    const counted = await db.query<{ total: number }>(
      `WITH ${BALANCES} SELECT count(*)::int AS total ${from}`,
      values,
    );
    const limit = query.exportFormat ? EXPORT_ROW_LIMIT : query.pageSize;
    const offset = query.exportFormat ? 0 : (query.page - 1) * query.pageSize;
    const rows = await db.query<{
      enrollment_id: string;
      student_id: string;
      first_name: string;
      last_name: string;
      registration_number: string;
      class_id: string;
      class_name: string;
      guardian_phone: string | null;
      expected: string;
      paid: string;
      remaining: string;
      next_due_on: string | null;
      situation: Situation;
    }>(
      `WITH ${BALANCES}
       SELECT s.enrollment_id, s.student_id, st.first_name, st.last_name, st.registration_number,
              s.class_id, c.name AS class_name, g.phone_e164 AS guardian_phone,
              s.expected::numeric(14,2)::text AS expected, s.paid::numeric(14,2)::text AS paid,
              s.remaining::numeric(14,2)::text AS remaining,
              to_char(s.next_due_on, 'YYYY-MM-DD') AS next_due_on, s.situation
         ${from} ORDER BY ${order} LIMIT ${limit} OFFSET ${offset}`,
      values,
    );
    if (query.exportFormat)
      await record(db, {
        action: 'EXPORT',
        entity: 'recovery',
        actorId: actor.userId,
        actorKind: 'SCHOOL_USER',
        dataClass: 'D2_PERSONAL',
        description: 'List of students by payment situation exported',
        afterState: {
          format: query.exportFormat,
          rowCount: rows.rows.length,
          schoolYearId: query.schoolYearId,
          classId: query.classId ?? null,
          sectionId: query.sectionId ?? null,
          feeTypeId: query.feeTypeId ?? null,
          situation: query.situation ?? null,
          hasSearch: Boolean(query.search?.trim()),
        },
        correlationId,
      });
    return {
      items: rows.rows.map((row) => ({
        enrollmentId: row.enrollment_id,
        studentId: row.student_id,
        studentName: `${row.first_name} ${row.last_name}`,
        registrationNumber: row.registration_number,
        classId: row.class_id,
        className: row.class_name,
        guardianPhone: row.guardian_phone,
        expectedAmount: row.expected,
        paidAmount: row.paid,
        remainingAmount: row.remaining,
        nextDueOn: row.next_due_on,
        situation: row.situation,
      })),
      total: counted.rows[0]?.total ?? 0,
      currencyCode: school.currencyCode,
    };
  });
}
