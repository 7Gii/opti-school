import { record } from '../../common/audit/audit.js';
import { type Actor, decide } from '../../common/auth/authorize.js';
import { normalizePhone } from '../../common/auth/identifier.js';
import { type SchoolContext } from '../../common/auth/school-context.js';
import { AppError, notFound } from '../../common/errors/app-error.js';
import { isUniqueViolation } from '../../common/errors/pg.js';
import { logger } from '../../common/logger.js';
import { type Role } from '../../common/auth/permissions.js';
import { type Db, withTenant } from '../../db/tenant.js';
import { EXPORT_ROW_LIMIT } from '../structure/class.service.js';
import { type SchoolUser } from '../users/user.repository.js';
import { insertAccount, sendInvitation } from '../users/user.service.js';

export const STAFF_KINDS = ['EMPLOYEE', 'TEACHER'] as const;
export type StaffKind = (typeof STAFF_KINDS)[number];
export const PAYROLL_GROUPS = ['PRIMARY', 'SECONDARY', 'MANAGEMENT'] as const;
export type PayrollGroup = (typeof PAYROLL_GROUPS)[number];

// A staff sheet names a person: identifiers and codes only in the audit log, never a salary.
const staffAudit = (actor: Actor, correlationId: string) => ({
  actorId: actor.userId,
  actorKind: 'SCHOOL_USER' as const,
  dataClass: 'D3_HR_PAYROLL' as const,
  correlationId,
});

/** Staff number shown on the sheet: PRS- and the rank on at least four digits. */
export const formatStaffNumber = (rank: number): string => `PRS-${String(rank).padStart(4, '0')}`;

export interface StaffMember {
  staffMemberId: string;
  staffNumber: string;
  kind: StaffKind;
  firstName: string;
  lastName: string;
  jobTitle: string;
  gender: 'FEMALE' | 'MALE';
  phone: string;
  email: string | null;
  neighborhood: string | null;
  sectionId: string | null;
  sectionCode: string | null;
  payrollGroup: PayrollGroup;
  hiredOn: string | null;
  userId: string | null;
  isActive: boolean;
  /** Present only for who may read the payroll. */
  baseSalary?: string | null;
  currencyCode?: string | null;
}

export interface StaffDocument {
  attachmentId: string;
  originalName: string;
  sizeBytes: number;
  createdAt: string;
}

interface StaffRow {
  staff_member_id: string;
  staff_number: string;
  kind: StaffKind;
  first_name: string;
  last_name: string;
  job_title: string;
  gender: 'FEMALE' | 'MALE';
  phone_e164: string;
  email: string | null;
  neighborhood: string | null;
  section_id: string | null;
  section_code: string | null;
  payroll_group: PayrollGroup;
  hired_on: string | null;
  user_id: string | null;
  is_active: boolean;
  base_salary: string | null;
  currency_code: string | null;
}

const SELECT = `SELECT m.staff_member_id, m.staff_number, m.kind, m.first_name, m.last_name,
       m.job_title, m.gender, m.phone_e164, m.email, m.neighborhood, m.section_id,
       s.section_code, m.payroll_group, to_char(m.hired_on, 'YYYY-MM-DD') AS hired_on, m.user_id,
       m.is_active, m.base_salary::text, m.currency_code
  FROM staff_members m LEFT JOIN sections s ON s.section_id = m.section_id`;

const seesSalary = (actor: Actor): boolean => decide(actor, 'PAYROLL_READ').allowed;

const toMember = (row: StaffRow, withSalary: boolean): StaffMember => ({
  staffMemberId: row.staff_member_id,
  staffNumber: row.staff_number,
  kind: row.kind,
  firstName: row.first_name,
  lastName: row.last_name,
  jobTitle: row.job_title,
  gender: row.gender,
  phone: row.phone_e164,
  email: row.email,
  neighborhood: row.neighborhood,
  sectionId: row.section_id,
  sectionCode: row.section_code,
  payrollGroup: row.payroll_group,
  hiredOn: row.hired_on,
  userId: row.user_id,
  isActive: row.is_active,
  ...(withSalary ? { baseSalary: row.base_salary, currencyCode: row.currency_code } : {}),
});

export interface StaffInput {
  kind: StaffKind;
  firstName: string;
  lastName: string;
  jobTitle: string;
  gender: 'FEMALE' | 'MALE';
  phone: string;
  email?: string | null;
  neighborhood?: string | null;
  sectionId?: string | null;
  payrollGroup?: PayrollGroup;
  hiredOn?: string | null;
  userId?: string | null;
}

function conflict(error: unknown): never {
  if (isUniqueViolation(error)) {
    const constraint = (error as { constraint?: string }).constraint;
    if (constraint === 'uq_staff_members_user_id')
      throw new AppError('STAFF_ACCOUNT_TAKEN', 409, 'This account is linked to another sheet');
    // The account of the sheet is written in the same transaction as the sheet.
    if (constraint?.startsWith('uq_users'))
      throw new AppError('IDENTIFIER_TAKEN', 409, 'Phone or e-mail already used in this school');
    throw new AppError('STAFF_PHONE_TAKEN', 409, 'This phone number is already on a sheet');
  }
  throw error;
}

const phoneOf = (raw: string, callingCode: string | null): string => {
  const phone = normalizePhone(raw, callingCode);
  if (!phone) throw new AppError('VALIDATION_FAILED', 400, 'Invalid phone number');
  return phone;
};

/** Section of a teacher and the pay group that follows from it when none is given. */
async function placement(
  db: Db,
  kind: StaffKind,
  sectionId: string | null,
  group: PayrollGroup | undefined,
): Promise<{ sectionId: string | null; payrollGroup: PayrollGroup }> {
  if (kind === 'EMPLOYEE') return { sectionId: null, payrollGroup: group ?? 'MANAGEMENT' };
  if (!sectionId) throw new AppError('STAFF_SECTION_REQUIRED', 400, 'A teacher needs a section');
  const found = await db.query<{ section_code: string }>(
    'SELECT section_code FROM sections WHERE section_id = $1 AND is_active',
    [sectionId],
  );
  const code = found.rows[0]?.section_code;
  if (!code) throw new AppError('SECTION_UNKNOWN', 400, 'Unknown or inactive section');
  const derived: PayrollGroup =
    code === 'KINDERGARTEN' || code === 'PRIMARY' ? 'PRIMARY' : 'SECONDARY';
  return { sectionId, payrollGroup: group ?? derived };
}

async function assertAccount(db: Db, userId: string | null | undefined): Promise<void> {
  if (!userId) return;
  const found = await db.query('SELECT 1 FROM users WHERE user_id = $1 AND is_active', [userId]);
  if (!found.rowCount) throw new AppError('USER_UNKNOWN', 400, 'Unknown account');
}

async function selectMember(db: Db, staffMemberId: string): Promise<StaffRow> {
  const found = await db.query<StaffRow>(`${SELECT} WHERE m.staff_member_id = $1`, [staffMemberId]);
  const row = found.rows[0];
  if (!row) throw notFound();
  return row;
}

/** The role an account receives with its sheet; the direction gives the others from Accounts. */
const BASE_ROLE: Record<StaffKind, Role> = { TEACHER: 'TEACHER', EMPLOYEE: 'NON_TEACHING_STAFF' };

/**
 * Writes a staff sheet and its audit inside the transaction of the caller, linked to `userId`
 * when the account is already known.
 */
export async function insertStaffSheet(
  db: Db,
  actor: Actor,
  input: StaffInput,
  userId: string | null,
  correlationId: string,
  callingCode: string | null,
): Promise<{ staffMemberId: string; staffNumber: string }> {
  const place = await placement(db, input.kind, input.sectionId ?? null, input.payrollGroup);
  const created = await db.query<{ staff_member_id: string; staff_number: string }>(
    `INSERT INTO staff_members (staff_number, kind, first_name, last_name, job_title, gender,
                                phone_e164, email, neighborhood, section_id, payroll_group,
                                hired_on, user_id, created_by, updated_by)
     VALUES ('PRS-' || lpad(nextval('staff_number_seq')::text, 4, '0'), $1, $2, $3, $4, $5,
             $6, $7, $8, $9, $10, $11, $12, $13, $13)
     RETURNING staff_member_id, staff_number`,
    [
      input.kind,
      input.firstName.trim(),
      input.lastName.trim(),
      input.jobTitle.trim(),
      input.gender,
      phoneOf(input.phone, callingCode),
      input.email?.trim().toLowerCase() || null,
      input.neighborhood?.trim() || null,
      place.sectionId,
      place.payrollGroup,
      input.hiredOn ?? null,
      userId,
      actor.userId,
    ],
  );
  const row = created.rows[0];
  if (!row) throw new Error('Staff member not created');
  await record(db, {
    ...staffAudit(actor, correlationId),
    action: 'CREATE',
    entity: 'staff_members',
    entityId: row.staff_member_id,
    description: 'Staff sheet created',
    afterState: {
      staffNumber: row.staff_number,
      kind: input.kind,
      payrollGroup: place.payrollGroup,
      hasAccount: Boolean(userId),
    },
  });
  return { staffMemberId: row.staff_member_id, staffNumber: row.staff_number };
}

/**
 * Gives its account to a sheet that has none (decision of 30/11/2026: no staff member without
 * an account). An account already known under the phone or the e-mail of the sheet is linked;
 * otherwise an invited account is created with the base role of the kind of the sheet. Returns
 * the account to invite, when one was created.
 */
async function ensureAccount(
  db: Db,
  school: SchoolContext,
  actor: Actor,
  staffMemberId: string,
  correlationId: string,
): Promise<SchoolUser | null> {
  const sheet = await selectMember(db, staffMemberId);
  if (sheet.user_id) return null;
  const known = await db.query<{ user_id: string; is_linked: boolean }>(
    `SELECT u.user_id,
            EXISTS (SELECT 1 FROM staff_members m WHERE m.user_id = u.user_id) AS is_linked
       FROM users u
      WHERE u.is_active
        AND (u.phone_e164 = $1 OR ($2::varchar IS NOT NULL AND lower(u.email) = lower($2)))
      FOR UPDATE OF u`,
    [sheet.phone_e164, sheet.email],
  );
  // Two accounts, or one that already has its sheet: the direction must sort it out first.
  if (known.rows.length > 1 || known.rows[0]?.is_linked)
    throw new AppError('IDENTIFIER_TAKEN', 409, 'Phone or e-mail already used by another account');
  const linked = known.rows[0];
  let created: SchoolUser | null = null;
  if (!linked) {
    // The account of a sheet signs in with its e-mail (decision of 04/12/2026).
    if (!sheet.email) throw new AppError('EMAIL_REQUIRED', 400, 'An e-mail is required to sign in');
    created = await insertAccount(
      db,
      school,
      {
        firstName: sheet.first_name,
        lastName: sheet.last_name,
        phone: sheet.phone_e164,
        email: sheet.email,
        roles: [BASE_ROLE[sheet.kind]],
      },
      { actorId: actor.userId, actorKind: 'SCHOOL_USER', status: 'INVITED', correlationId },
    );
  }
  const userId = linked?.user_id ?? created?.userId ?? null;
  await db.query(
    `UPDATE staff_members SET user_id = $2, updated_at = now(), updated_by = $3
      WHERE staff_member_id = $1`,
    [staffMemberId, userId, actor.userId],
  );
  await record(db, {
    ...staffAudit(actor, correlationId),
    action: 'UPDATE',
    entity: 'staff_members',
    entityId: staffMemberId,
    description: created
      ? 'Account created for the staff sheet'
      : 'Staff sheet linked to its account',
    afterState: { userId, accountCreated: Boolean(created) },
  });
  return created;
}

/**
 * Sends its link, by e-mail, to the account just created with a sheet. Out of the transaction,
 * and never a reason to undo the sheet: when the message fails, the direction sends the
 * invitation again from the accounts.
 */
async function inviteNewAccount(school: SchoolContext, account: SchoolUser | null): Promise<void> {
  if (!account) return;
  try {
    await sendInvitation(school, account);
  } catch (error) {
    logger.warn({ err: error, userId: account.userId }, 'Invitation of a staff account not sent');
  }
}

/** Opens the sheet of a staff member under the next PRS number (US-30). */
export async function createStaffMember(
  school: SchoolContext,
  actor: Actor,
  input: StaffInput,
  correlationId: string,
): Promise<StaffMember> {
  // A phone that is not one is refused before anything is written.
  phoneOf(input.phone, school.callingCode);
  let invited: SchoolUser | null = null;
  try {
    const member = await withTenant(school, async (db) => {
      await assertAccount(db, input.userId);
      const sheet = await insertStaffSheet(
        db,
        actor,
        input,
        input.userId ?? null,
        correlationId,
        school.callingCode,
      );
      invited = await ensureAccount(db, school, actor, sheet.staffMemberId, correlationId);
      return toMember(await selectMember(db, sheet.staffMemberId), seesSalary(actor));
    });
    await inviteNewAccount(school, invited);
    return member;
  } catch (error) {
    return conflict(error);
  }
}

export type StaffChange = Partial<StaffInput> & { isActive?: boolean };

/**
 * Changes a sheet or switches the person off (US-30). A sheet in service never stays without an
 * account: one is linked or created when it has none.
 */
export async function updateStaffMember(
  school: SchoolContext,
  actor: Actor,
  staffMemberId: string,
  change: StaffChange,
  correlationId: string,
): Promise<StaffMember> {
  let invited: SchoolUser | null = null;
  try {
    const member = await withTenant(school, async (db) => {
      const locked = await db.query(
        'SELECT 1 FROM staff_members WHERE staff_member_id = $1 FOR UPDATE',
        [staffMemberId],
      );
      if (!locked.rowCount) throw notFound();
      const before = await selectMember(db, staffMemberId);
      const kind = change.kind ?? before.kind;
      const place = await placement(
        db,
        kind,
        change.sectionId === undefined ? before.section_id : change.sectionId,
        change.payrollGroup ?? (change.kind || change.sectionId ? undefined : before.payroll_group),
      );
      const userId = change.userId === undefined ? before.user_id : change.userId;
      if (userId !== before.user_id) await assertAccount(db, userId);
      const text = (next: string | null | undefined, current: string | null): string | null =>
        next === undefined ? current : next?.trim() || null;
      await db.query(
        `UPDATE staff_members SET kind = $2, first_name = $3, last_name = $4, job_title = $5,
                gender = $6, phone_e164 = $7, email = $8, neighborhood = $9, section_id = $10,
                payroll_group = $11, hired_on = $12, user_id = $13, is_active = $14,
                updated_at = now(), updated_by = $15
          WHERE staff_member_id = $1`,
        [
          staffMemberId,
          kind,
          change.firstName?.trim() ?? before.first_name,
          change.lastName?.trim() ?? before.last_name,
          change.jobTitle?.trim() ?? before.job_title,
          change.gender ?? before.gender,
          change.phone ? phoneOf(change.phone, school.callingCode) : before.phone_e164,
          text(change.email?.toLowerCase(), before.email),
          text(change.neighborhood, before.neighborhood),
          place.sectionId,
          place.payrollGroup,
          change.hiredOn === undefined ? before.hired_on : change.hiredOn,
          userId,
          change.isActive ?? before.is_active,
          actor.userId,
        ],
      );
      await record(db, {
        ...staffAudit(actor, correlationId),
        action:
          change.isActive !== undefined && change.isActive !== before.is_active
            ? 'STATUS_CHANGE'
            : 'UPDATE',
        entity: 'staff_members',
        entityId: staffMemberId,
        description: 'Staff sheet changed',
        beforeState: {
          kind: before.kind,
          payrollGroup: before.payroll_group,
          isActive: before.is_active,
          hasAccount: Boolean(before.user_id),
        },
        afterState: {
          kind,
          payrollGroup: place.payrollGroup,
          isActive: change.isActive ?? before.is_active,
          hasAccount: Boolean(userId),
          changedFields: Object.keys(change),
        },
      });
      // A person who leaves the school is not given an account on the way out.
      if (change.isActive ?? before.is_active)
        invited = await ensureAccount(db, school, actor, staffMemberId, correlationId);
      return toMember(await selectMember(db, staffMemberId), seesSalary(actor));
    });
    await inviteNewAccount(school, invited);
    return member;
  } catch (error) {
    return conflict(error);
  }
}

/**
 * Nobody changes what is counted for or paid to oneself (separation of duties, rules.md
 * section 12): one's own clocking, justifications, schedule, salary or advances.
 */
export async function assertNotOwnSheet(
  db: Db,
  staffMemberId: string,
  actor: Actor,
): Promise<void> {
  const found = await db.query<{ user_id: string | null }>(
    'SELECT user_id FROM staff_members WHERE staff_member_id = $1',
    [staffMemberId],
  );
  if (found.rows[0]?.user_id === actor.userId)
    throw new AppError('STAFF_SELF_CHANGE', 403, 'Nobody changes this for oneself');
}

/** Sets the monthly salary the payroll starts from (US-32). The audit keeps no amount. */
export async function setSalary(
  school: SchoolContext,
  actor: Actor,
  staffMemberId: string,
  baseSalary: string,
  correlationId: string,
): Promise<StaffMember> {
  return withTenant(school, async (db) => {
    await assertNotOwnSheet(db, staffMemberId, actor);
    const updated = await db.query(
      `UPDATE staff_members SET base_salary = $2, currency_code = $3, updated_at = now(),
              updated_by = $4 WHERE staff_member_id = $1`,
      [staffMemberId, baseSalary, school.currencyCode, actor.userId],
    );
    if (!updated.rowCount) throw notFound();
    await record(db, {
      ...staffAudit(actor, correlationId),
      action: 'UPDATE',
      entity: 'staff_members',
      entityId: staffMemberId,
      description: 'Monthly salary set',
    });
    return toMember(await selectMember(db, staffMemberId), true);
  });
}

/** Sheet of a staff member with its documents (US-30). */
export async function getStaffMember(
  school: SchoolContext,
  actor: Actor,
  staffMemberId: string,
): Promise<StaffMember & { documents: StaffDocument[] }> {
  return withTenant(school, async (db) => {
    const row = await selectMember(db, staffMemberId);
    const documents = await db.query<{
      attachment_id: string;
      original_name: string;
      size_bytes: string;
      created_at: Date;
    }>(
      `SELECT attachment_id, original_name, size_bytes, created_at FROM attachments
        WHERE entity = 'staff_member' AND entity_id = $1 AND is_active
          AND scan_status IN ('CLEAN', 'SKIPPED')
        ORDER BY created_at DESC`,
      [staffMemberId],
    );
    return {
      ...toMember(row, seesSalary(actor)),
      documents: documents.rows.map((file) => ({
        attachmentId: file.attachment_id,
        originalName: file.original_name,
        sizeBytes: Number(file.size_bytes),
        createdAt: file.created_at.toISOString(),
      })),
    };
  });
}

const SORTS = {
  name: 'lower(m.last_name), lower(m.first_name)',
  staffNumber: 'm.staff_number',
  jobTitle: 'lower(m.job_title)',
  kind: 'm.kind',
} as const;
export type StaffSort = keyof typeof SORTS;

export interface StaffQuery {
  kind?: StaffKind;
  payrollGroup?: PayrollGroup;
  isActive?: boolean;
  search?: string;
  sort?: StaffSort;
  direction?: 'asc' | 'desc';
  page: number;
  pageSize: number;
  exportFormat?: 'COPY' | 'CSV' | 'XLSX' | 'PDF' | 'PRINT';
}

/** Staff of the school (US-30). The name searched travels in the body, never in a URL. */
export async function listStaff(
  school: SchoolContext,
  actor: Actor,
  query: StaffQuery,
  correlationId: string,
): Promise<{ items: StaffMember[]; total: number }> {
  return withTenant(school, async (db) => {
    const filters: string[] = [];
    const values: unknown[] = [];
    const add = (sql: string, value: unknown): void => {
      values.push(value);
      filters.push(sql.replaceAll('?', `$${values.length}`));
    };
    if (query.kind) add('m.kind = ?', query.kind);
    if (query.payrollGroup) add('m.payroll_group = ?', query.payrollGroup);
    if (query.isActive !== undefined) add('m.is_active = ?', query.isActive);
    if (query.search?.trim())
      add(
        `(m.staff_number ILIKE ? OR m.job_title ILIKE ? OR m.phone_e164 ILIKE ?
          OR concat_ws(' ', m.first_name, m.last_name) ILIKE ?
          OR concat_ws(' ', m.last_name, m.first_name) ILIKE ?)`,
        `%${query.search.trim().replace(/[\\%_]/g, '\\$&')}%`,
      );
    const scope = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const direction = query.direction === 'desc' ? 'DESC' : 'ASC';
    const order = SORTS[query.sort ?? 'name']
      .split(', ')
      .map((column) => `${column} ${direction}`)
      .join(', ');
    const counted = await db.query<{ total: number }>(
      `SELECT count(*)::int AS total FROM staff_members m ${scope}`,
      values,
    );
    const limit = query.exportFormat ? EXPORT_ROW_LIMIT : query.pageSize;
    const offset = query.exportFormat ? 0 : (query.page - 1) * query.pageSize;
    const rows = await db.query<StaffRow>(
      `${SELECT} ${scope} ORDER BY ${order}, m.staff_number LIMIT ${limit} OFFSET ${offset}`,
      values,
    );
    if (query.exportFormat)
      await record(db, {
        ...staffAudit(actor, correlationId),
        action: 'EXPORT',
        entity: 'staff_members',
        description: 'List of staff exported',
        afterState: {
          format: query.exportFormat,
          rowCount: rows.rows.length,
          kind: query.kind ?? null,
          hasSearch: Boolean(query.search?.trim()),
        },
      });
    const withSalary = seesSalary(actor);
    return {
      items: rows.rows.map((row) => toMember(row, withSalary)),
      total: counted.rows[0]?.total ?? 0,
    };
  });
}
