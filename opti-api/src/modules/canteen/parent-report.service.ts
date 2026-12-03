import { record } from '../../common/audit/audit.js';
import { type Actor } from '../../common/auth/authorize.js';
import { type SchoolContext } from '../../common/auth/school-context.js';
import { AppError, notFound } from '../../common/errors/app-error.js';
import { type Db, withTenant } from '../../db/tenant.js';

export const REPORT_KINDS = ['CANTEEN_ABSENCE', 'ALLERGY', 'OTHER'] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];
export const REPORT_CHANNELS = ['PHONE', 'WHATSAPP', 'IN_PERSON'] as const;
export type ReportChannel = (typeof REPORT_CHANNELS)[number];

// An allergy is health information: neither the kind nor the note ever goes to the audit log.
const reportAudit = (actor: Actor, correlationId: string) => ({
  actorId: actor.userId,
  actorKind: 'SCHOOL_USER' as const,
  dataClass: 'D2_PERSONAL' as const,
  correlationId,
});

export interface ParentReport {
  parentReportId: string;
  studentId: string;
  studentName: string;
  className: string | null;
  kind: ReportKind;
  channel: ReportChannel;
  startsOn: string;
  endsOn: string | null;
  note: string;
  isActive: boolean;
  closeReason: string | null;
  recordedBy: string;
  recordedAt: string;
}

interface ReportRow {
  parent_report_id: string;
  student_id: string;
  first_name: string;
  last_name: string;
  class_name: string | null;
  kind: ReportKind;
  channel: ReportChannel;
  starts_on: string;
  ends_on: string | null;
  note: string;
  is_active: boolean;
  close_reason: string | null;
  recorded_by: string;
  created_at: Date;
}

const SELECT = `SELECT r.parent_report_id, r.student_id, st.first_name, st.last_name,
       c.name AS class_name, r.kind, r.channel, to_char(r.starts_on, 'YYYY-MM-DD') AS starts_on,
       to_char(r.ends_on, 'YYYY-MM-DD') AS ends_on, r.note, r.is_active, r.close_reason,
       concat_ws(' ', u.first_name, u.last_name) AS recorded_by, r.created_at
  FROM parent_reports r
  JOIN students st ON st.student_id = r.student_id
  JOIN enrollments e ON e.student_id = r.student_id AND e.school_year_id = $1
  JOIN classes c ON c.class_id = e.class_id
  LEFT JOIN users u ON u.user_id = r.created_by`;

const toReport = (row: ReportRow): ParentReport => ({
  parentReportId: row.parent_report_id,
  studentId: row.student_id,
  studentName: `${row.first_name} ${row.last_name}`,
  className: row.class_name,
  kind: row.kind,
  channel: row.channel,
  startsOn: row.starts_on,
  endsOn: row.ends_on,
  note: row.note,
  isActive: row.is_active,
  closeReason: row.close_reason,
  recordedBy: row.recorded_by,
  recordedAt: row.created_at.toISOString(),
});

async function selectReport(db: Db, schoolYearId: string, id: string): Promise<ParentReport> {
  const found = await db.query<ReportRow>(`${SELECT} WHERE r.parent_report_id = $2`, [
    schoolYearId,
    id,
  ]);
  const row = found.rows[0];
  if (!row) throw notFound();
  return toReport(row);
}

export interface ReportInput {
  schoolYearId: string;
  studentId: string;
  kind: ReportKind;
  channel: ReportChannel;
  startsOn: string;
  endsOn?: string | null;
  note: string;
}

/**
 * Records what a parent said by phone or WhatsApp (US-40): an absence from the canteen, an
 * allergy. It shows on the check-in of every day it covers; an allergy, on every day.
 */
export function createParentReport(
  school: SchoolContext,
  actor: Actor,
  input: ReportInput,
  correlationId: string,
): Promise<ParentReport> {
  if (input.endsOn && input.endsOn < input.startsOn)
    throw new AppError('VALIDATION_FAILED', 400, 'The report ends before it starts');
  return withTenant(school, async (db) => {
    const enrolled = await db.query(
      'SELECT 1 FROM enrollments WHERE student_id = $1 AND school_year_id = $2',
      [input.studentId, input.schoolYearId],
    );
    if (!enrolled.rowCount) throw new AppError('STUDENT_UNKNOWN', 400, 'Unknown student this year');
    const created = await db.query<{ parent_report_id: string }>(
      `INSERT INTO parent_reports (student_id, kind, channel, starts_on, ends_on, note, created_by,
                                   updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $7) RETURNING parent_report_id`,
      [
        input.studentId,
        input.kind,
        input.channel,
        input.startsOn,
        input.endsOn ?? null,
        input.note.trim(),
        actor.userId,
      ],
    );
    const id = created.rows[0]?.parent_report_id;
    if (!id) throw new Error('Report not created');
    await record(db, {
      ...reportAudit(actor, correlationId),
      action: 'CREATE',
      entity: 'parent_reports',
      entityId: id,
      description: 'Parent report recorded',
      afterState: { studentId: input.studentId, channel: input.channel },
    });
    return selectReport(db, input.schoolYearId, id);
  });
}

/** Closes a report that no longer holds, with its reason; it stays in the history. */
export function closeParentReport(
  school: SchoolContext,
  actor: Actor,
  schoolYearId: string,
  parentReportId: string,
  reason: string,
  correlationId: string,
): Promise<ParentReport> {
  return withTenant(school, async (db) => {
    const updated = await db.query(
      `UPDATE parent_reports SET is_active = FALSE, close_reason = $2, updated_at = now(),
              updated_by = $3
        WHERE parent_report_id = $1 AND is_active`,
      [parentReportId, reason.trim(), actor.userId],
    );
    if (!updated.rowCount) throw notFound();
    await record(db, {
      ...reportAudit(actor, correlationId),
      action: 'STATUS_CHANGE',
      entity: 'parent_reports',
      entityId: parentReportId,
      description: 'Parent report closed',
      beforeState: { isActive: true },
      afterState: { isActive: false },
    });
    return selectReport(db, schoolYearId, parentReportId);
  });
}

/** Reports of the parents of the students of a year, the latest first (US-40). */
export function listParentReports(
  school: SchoolContext,
  query: { schoolYearId: string; isActive?: boolean; page: number; pageSize: number },
): Promise<{ items: ParentReport[]; total: number }> {
  return withTenant(school, async (db) => {
    const where =
      query.isActive === undefined
        ? ''
        : `WHERE r.is_active = ${query.isActive ? 'TRUE' : 'FALSE'}`;
    const counted = await db.query<{ total: number }>(
      `SELECT count(*)::int AS total FROM parent_reports r
         JOIN enrollments e ON e.student_id = r.student_id AND e.school_year_id = $1 ${where}`,
      [query.schoolYearId],
    );
    const rows = await db.query<ReportRow>(
      `${SELECT} ${where} ORDER BY r.created_at DESC
        LIMIT ${query.pageSize} OFFSET ${(query.page - 1) * query.pageSize}`,
      [query.schoolYearId],
    );
    return { items: rows.rows.map(toReport), total: counted.rows[0]?.total ?? 0 };
  });
}
