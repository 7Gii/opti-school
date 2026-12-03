import { record } from '../../common/audit/audit.js';
import { type Actor, authorize } from '../../common/auth/authorize.js';
import { type SchoolContext } from '../../common/auth/school-context.js';
import { AppError, notFound } from '../../common/errors/app-error.js';
import { isUniqueViolation } from '../../common/errors/pg.js';
import { type Db, withTenant } from '../../db/tenant.js';
import { assertYearWritable } from '../structure/year.service.js';

export const WAIVER_KINDS = [
  'SCHOLARSHIP',
  'DISCOUNT',
  'PROTECTED_REGISTRATION',
  'PRORATA',
] as const;
export type WaiverKind = (typeof WAIVER_KINDS)[number];

// A waiver names a student: identifiers only in the audit log (rules.md section 14).
const waiverAudit = (actor: Actor, correlationId: string) => ({
  actorId: actor.userId,
  actorKind: 'SCHOOL_USER' as const,
  dataClass: 'D2_PERSONAL' as const,
  correlationId,
});

export interface ProrataType {
  prorataTypeId: string;
  name: string;
  /** Percentage of each tuition installment the student owes, as a decimal string. */
  rate: string;
  isActive: boolean;
}

interface ProrataRow {
  prorata_type_id: string;
  name: string;
  rate: string;
  is_active: boolean;
}

const toProrataType = (row: ProrataRow): ProrataType => ({
  prorataTypeId: row.prorata_type_id,
  name: row.name,
  rate: row.rate,
  isActive: row.is_active,
});

const PRORATA_SELECT = 'SELECT prorata_type_id, name, rate::text, is_active FROM prorata_types';
const prorataExists = (): AppError =>
  new AppError('PRORATA_TYPE_EXISTS', 409, 'A prorata type has this name');

export const listProrataTypes = (school: SchoolContext): Promise<ProrataType[]> =>
  withTenant(school, async (db) =>
    (await db.query<ProrataRow>(`${PRORATA_SELECT} ORDER BY lower(name)`)).rows.map(toProrataType),
  );

export async function createProrataType(
  school: SchoolContext,
  actor: Actor,
  input: { name: string; rate: string },
  correlationId: string,
): Promise<ProrataType> {
  try {
    return await withTenant(school, async (db) => {
      const created = await db.query<ProrataRow>(
        `INSERT INTO prorata_types (name, rate, created_by, updated_by) VALUES ($1, $2, $3, $3)
         RETURNING prorata_type_id, name, rate::text, is_active`,
        [input.name.trim(), input.rate, actor.userId],
      );
      const row = created.rows[0];
      if (!row) throw new Error('Prorata type not written');
      const saved = toProrataType(row);
      await record(db, {
        ...waiverAudit(actor, correlationId),
        dataClass: 'D1_OPERATIONAL',
        action: 'CREATE',
        entity: 'prorata_types',
        entityId: saved.prorataTypeId,
        description: 'Prorata type created',
        afterState: saved,
      });
      return saved;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw prorataExists();
    throw error;
  }
}

/**
 * Renames or switches off a prorata type. Its rate never changes: the prorata already granted
 * keep the rate they were granted at, and another rate is another type.
 */
export async function updateProrataType(
  school: SchoolContext,
  actor: Actor,
  prorataTypeId: string,
  change: { name?: string; isActive?: boolean },
  correlationId: string,
): Promise<ProrataType> {
  try {
    return await withTenant(school, async (db) => {
      const changed = await db.query<ProrataRow>(
        `UPDATE prorata_types
            SET name = COALESCE($2, name), is_active = COALESCE($3, is_active),
                updated_at = now(), updated_by = $4
          WHERE prorata_type_id = $1
        RETURNING prorata_type_id, name, rate::text, is_active`,
        [prorataTypeId, change.name?.trim() ?? null, change.isActive ?? null, actor.userId],
      );
      const row = changed.rows[0];
      if (!row) throw notFound();
      await record(db, {
        ...waiverAudit(actor, correlationId),
        dataClass: 'D1_OPERATIONAL',
        action: 'UPDATE',
        entity: 'prorata_types',
        entityId: prorataTypeId,
        description: 'Prorata type changed',
        afterState: change,
      });
      return toProrataType(row);
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw prorataExists();
    throw error;
  }
}

export interface Waiver {
  waiverId: string;
  enrollmentId: string;
  studentId: string;
  studentName: string;
  registrationNumber: string;
  classId: string;
  className: string;
  kind: WaiverKind;
  feeTypeId: string | null;
  feeTypeName: string | null;
  amount: string | null;
  prorataTypeId: string | null;
  prorataTypeName: string | null;
  rate: string | null;
  reason: string | null;
  isActive: boolean;
  grantedAt: string;
  revokedAt: string | null;
  revokeReason: string | null;
}

interface WaiverRow {
  waiver_id: string;
  enrollment_id: string;
  student_id: string;
  first_name: string;
  last_name: string;
  registration_number: string;
  class_id: string;
  class_name: string;
  kind: WaiverKind;
  fee_type_id: string | null;
  fee_type_name: string | null;
  amount: string | null;
  prorata_type_id: string | null;
  prorata_type_name: string | null;
  rate: string | null;
  reason: string | null;
  is_active: boolean;
  created_at: Date;
  revoked_at: Date | null;
  revoke_reason: string | null;
}

const WAIVER_SELECT = `SELECT w.waiver_id, w.enrollment_id, e.student_id, s.first_name, s.last_name,
    s.registration_number, e.class_id, c.name AS class_name, w.kind, w.fee_type_id,
    ft.name AS fee_type_name, w.amount::text, w.prorata_type_id, pt.name AS prorata_type_name,
    w.rate::text, w.reason, w.is_active, w.created_at, w.revoked_at, w.revoke_reason
  FROM waivers w
  JOIN enrollments e ON e.enrollment_id = w.enrollment_id
  JOIN students s ON s.student_id = e.student_id
  JOIN classes c ON c.class_id = e.class_id
  LEFT JOIN fee_types ft ON ft.fee_type_id = w.fee_type_id
  LEFT JOIN prorata_types pt ON pt.prorata_type_id = w.prorata_type_id`;

const toWaiver = (row: WaiverRow): Waiver => ({
  waiverId: row.waiver_id,
  enrollmentId: row.enrollment_id,
  studentId: row.student_id,
  studentName: `${row.first_name} ${row.last_name}`,
  registrationNumber: row.registration_number,
  classId: row.class_id,
  className: row.class_name,
  kind: row.kind,
  feeTypeId: row.fee_type_id,
  feeTypeName: row.fee_type_name,
  amount: row.amount,
  prorataTypeId: row.prorata_type_id,
  prorataTypeName: row.prorata_type_name,
  rate: row.rate,
  reason: row.reason,
  isActive: row.is_active,
  grantedAt: row.created_at.toISOString(),
  revokedAt: row.revoked_at?.toISOString() ?? null,
  revokeReason: row.revoke_reason,
});

export interface WaiverQuery {
  schoolYearId: string;
  classId?: string;
  enrollmentId?: string;
  kind?: WaiverKind;
  /** Without it the revoked waivers are listed too: the history of US-18. */
  activeOnly?: boolean;
}

export const WAIVER_LIST_LIMIT = 2000;

/** Waivers of a year, the most recent first; revoked ones stay as the history. */
export function listWaivers(school: SchoolContext, query: WaiverQuery): Promise<Waiver[]> {
  return withTenant(school, async (db) => {
    const filters = ['e.school_year_id = $1'];
    const values: unknown[] = [query.schoolYearId];
    const add = (sql: string, value: unknown): void => {
      values.push(value);
      filters.push(sql.replace('?', `$${values.length}`));
    };
    if (query.classId) add('e.class_id = ?', query.classId);
    if (query.enrollmentId) add('w.enrollment_id = ?', query.enrollmentId);
    if (query.kind) add('w.kind = ?', query.kind);
    if (query.activeOnly) filters.push('w.is_active');
    const rows = await db.query<WaiverRow>(
      `${WAIVER_SELECT} WHERE ${filters.join(' AND ')}
        ORDER BY w.created_at DESC, w.waiver_id LIMIT ${WAIVER_LIST_LIMIT}`,
      values,
    );
    return rows.rows.map(toWaiver);
  });
}

interface EnrollmentOfYear {
  enrollmentId: string;
  schoolYearId: string;
  classId: string;
}

async function findEnrollments(db: Db, enrollmentIds: string[]): Promise<EnrollmentOfYear[]> {
  const rows = await db.query<{ enrollment_id: string; school_year_id: string; class_id: string }>(
    `SELECT enrollment_id, school_year_id, class_id FROM enrollments
      WHERE enrollment_id = ANY($1::uuid[]) FOR SHARE`,
    [enrollmentIds],
  );
  if (rows.rowCount !== new Set(enrollmentIds).size)
    throw new AppError('ENROLLMENT_UNKNOWN', 400, 'Unknown enrollment');
  return rows.rows.map((row) => ({
    enrollmentId: row.enrollment_id,
    schoolYearId: row.school_year_id,
    classId: row.class_id,
  }));
}

export type WaiverGrant =
  | { kind: 'SCHOLARSHIP'; enrollmentId: string; feeTypeIds?: string[]; reason?: string | null }
  | {
      kind: 'DISCOUNT';
      enrollmentId: string;
      feeTypeId: string;
      amount: string;
      reason?: string | null;
    }
  | { kind: 'PROTECTED_REGISTRATION'; enrollmentId: string; reason?: string | null };

const waiverExists = (): AppError =>
  new AppError('WAIVER_EXISTS', 409, 'The enrollment already has this waiver');

/**
 * Grants a scholarship (every tuition installment, or those named), a discount on one fee type
 * or a protected registration (US-17). The expected amounts follow at once: they are computed.
 */
export async function grantWaiver(
  school: SchoolContext,
  actor: Actor,
  grant: WaiverGrant,
  correlationId: string,
): Promise<{ waiverIds: string[] }> {
  try {
    return await withTenant(school, async (db) => {
      const [enrollment] = await findEnrollments(db, [grant.enrollmentId]);
      if (!enrollment) throw new AppError('ENROLLMENT_UNKNOWN', 400, 'Unknown enrollment');
      await assertYearWritable(db, enrollment.schoolYearId);
      const feeTypeIds: (string | null)[] =
        grant.kind === 'DISCOUNT'
          ? [grant.feeTypeId]
          : grant.kind === 'SCHOLARSHIP' && grant.feeTypeIds?.length
            ? [...new Set(grant.feeTypeIds)]
            : [null];
      const named = feeTypeIds.filter((id): id is string => id !== null);
      if (named.length) {
        // A scholarship offers tuition installments; a discount goes on any fee of the class.
        const known = await db.query<{ fee_type_id: string; amount: string | null }>(
          `SELECT ft.fee_type_id, cf.amount::text
             FROM fee_types ft
             LEFT JOIN class_fees cf
               ON cf.fee_type_id = ft.fee_type_id AND cf.class_id = $3 AND cf.is_active
            WHERE ft.school_year_id = $1 AND ft.is_active AND ft.fee_type_id = ANY($2::uuid[])
              AND ($4::boolean OR ft.category = 'TUITION')`,
          [enrollment.schoolYearId, named, enrollment.classId, grant.kind === 'DISCOUNT'],
        );
        if (known.rowCount !== named.length)
          throw new AppError('FEE_TYPE_UNKNOWN', 400, 'Unknown fee type for this waiver');
        if (grant.kind === 'DISCOUNT') {
          const above = await db.query<{ above: boolean }>(
            'SELECT $1::numeric > COALESCE($2::numeric, 0) AS above',
            [grant.amount, known.rows[0]?.amount ?? null],
          );
          if (above.rows[0]?.above)
            throw new AppError('DISCOUNT_TOO_HIGH', 400, 'The discount is above the fee');
        }
      }
      const waiverIds: string[] = [];
      for (const feeTypeId of feeTypeIds) {
        const created = await db.query<{ waiver_id: string }>(
          `INSERT INTO waivers (enrollment_id, kind, fee_type_id, amount, currency_code, reason,
                                created_by, updated_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $7) RETURNING waiver_id`,
          [
            grant.enrollmentId,
            grant.kind,
            feeTypeId,
            grant.kind === 'DISCOUNT' ? grant.amount : null,
            grant.kind === 'DISCOUNT' ? school.currencyCode : null,
            grant.reason?.trim() || null,
            actor.userId,
          ],
        );
        const waiverId = created.rows[0]?.waiver_id ?? '';
        waiverIds.push(waiverId);
        await record(db, {
          ...waiverAudit(actor, correlationId),
          action: 'CREATE',
          entity: 'waivers',
          entityId: waiverId,
          description: 'Waiver granted',
          afterState: {
            enrollmentId: grant.enrollmentId,
            kind: grant.kind,
            feeTypeId,
            amount: grant.kind === 'DISCOUNT' ? grant.amount : null,
            hasReason: Boolean(grant.reason?.trim()),
          },
        });
      }
      return { waiverIds };
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw waiverExists();
    throw error;
  }
}

/**
 * Gives a prorata type to one or several enrollments (US-18). An enrollment that already had a
 * prorata gets the new one: the former is revoked and stays in the history.
 */
export async function assignProrata(
  school: SchoolContext,
  actor: Actor,
  input: { prorataTypeId: string; enrollmentIds: string[] },
  correlationId: string,
): Promise<{ assigned: number }> {
  return withTenant(school, async (db) => {
    const type = await db.query<{ rate: string; is_active: boolean }>(
      'SELECT rate::text, is_active FROM prorata_types WHERE prorata_type_id = $1',
      [input.prorataTypeId],
    );
    const prorata = type.rows[0];
    if (!prorata?.is_active)
      throw new AppError('PRORATA_TYPE_UNKNOWN', 400, 'Unknown prorata type');
    const enrollments = await findEnrollments(db, input.enrollmentIds);
    for (const yearId of new Set(enrollments.map((enrollment) => enrollment.schoolYearId)))
      await assertYearWritable(db, yearId);
    for (const enrollment of enrollments) {
      const former = await db.query<{ waiver_id: string }>(
        `UPDATE waivers
            SET is_active = FALSE, revoked_at = now(), revoked_by = $2,
                revoke_reason = 'Replaced by another prorata', updated_at = now(), updated_by = $2
          WHERE enrollment_id = $1 AND kind = 'PRORATA' AND is_active
        RETURNING waiver_id`,
        [enrollment.enrollmentId, actor.userId],
      );
      const created = await db.query<{ waiver_id: string }>(
        `INSERT INTO waivers (enrollment_id, kind, prorata_type_id, rate, created_by, updated_by)
         VALUES ($1, 'PRORATA', $2, $3, $4, $4) RETURNING waiver_id`,
        [enrollment.enrollmentId, input.prorataTypeId, prorata.rate, actor.userId],
      );
      await record(db, {
        ...waiverAudit(actor, correlationId),
        action: 'CREATE',
        entity: 'waivers',
        entityId: created.rows[0]?.waiver_id ?? '',
        description: 'Prorata assigned',
        afterState: {
          enrollmentId: enrollment.enrollmentId,
          prorataTypeId: input.prorataTypeId,
          rate: prorata.rate,
          replacedWaiverId: former.rows[0]?.waiver_id ?? null,
        },
      });
    }
    return { assigned: enrollments.length };
  });
}

/**
 * Revokes a waiver with its reason; the row stays. A prorata is revoked by whoever manages the
 * fees, the other waivers by whoever grants them (US-17, US-18).
 */
export async function revokeWaiver(
  school: SchoolContext,
  actor: Actor,
  waiverId: string,
  reason: string,
  correlationId: string,
): Promise<void> {
  await withTenant(school, async (db) => {
    const found = await db.query<{
      kind: WaiverKind;
      is_active: boolean;
      school_year_id: string;
      enrollment_id: string;
    }>(
      `SELECT w.kind, w.is_active, e.school_year_id, w.enrollment_id FROM waivers w
         JOIN enrollments e ON e.enrollment_id = w.enrollment_id
        WHERE w.waiver_id = $1 FOR UPDATE OF w`,
      [waiverId],
    );
    const waiver = found.rows[0];
    if (!waiver) throw notFound();
    authorize(actor, waiver.kind === 'PRORATA' ? 'FEE_MANAGE' : 'WAIVER_GRANT');
    if (!waiver.is_active)
      throw new AppError('WAIVER_REVOKED', 409, 'The waiver is already revoked');
    await assertYearWritable(db, waiver.school_year_id);
    await db.query(
      `UPDATE waivers
          SET is_active = FALSE, revoked_at = now(), revoked_by = $2, revoke_reason = $3,
              updated_at = now(), updated_by = $2
        WHERE waiver_id = $1`,
      [waiverId, actor.userId, reason.trim()],
    );
    await record(db, {
      ...waiverAudit(actor, correlationId),
      action: 'STATUS_CHANGE',
      entity: 'waivers',
      entityId: waiverId,
      description: 'Waiver revoked',
      reason: reason.trim(),
      beforeState: { isActive: true },
      afterState: { isActive: false, enrollmentId: waiver.enrollment_id, kind: waiver.kind },
    });
  });
}
