import { type Actor } from '../../common/auth/authorize.js';
import { normalizePhone } from '../../common/auth/identifier.js';
import { type Role } from '../../common/auth/permissions.js';
import { type SchoolContext } from '../../common/auth/school-context.js';
import { AppError } from '../../common/errors/app-error.js';
import { isUniqueViolation } from '../../common/errors/pg.js';
import { record } from '../../common/audit/audit.js';
import { canSendSms } from '../../common/messaging/sms.js';
import { type Db, withTenant } from '../../db/tenant.js';
import { listUsers, type SchoolUser, type UserListItem } from '../users/user.repository.js';
import {
  changeRolesIn,
  insertAccount,
  type NewUser,
  sendInvitation,
} from '../users/user.service.js';
import { insertStaffSheet } from './staff.service.js';

/** What a staff sheet needs that an account does not hold. */
export interface SheetDetails {
  gender: 'FEMALE' | 'MALE';
  jobTitle: string;
  /** Phone of the sheet; the phone of the account when it has one. */
  phone?: string | null;
  /** Section of a teacher. */
  sectionId?: string | null;
}

interface AccountIdentity {
  userId: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  email: string | null;
  roles: readonly Role[];
}

function conflict(error: unknown): never {
  if (isUniqueViolation(error)) {
    const constraint = (error as { constraint?: string }).constraint;
    if (constraint?.startsWith('uq_staff_members'))
      throw new AppError('STAFF_PHONE_TAKEN', 409, 'This phone number is already on a sheet');
    throw new AppError('IDENTIFIER_TAKEN', 409, 'Phone or e-mail already used in this school');
  }
  throw error;
}

/**
 * Gives its staff sheet to an account that has none (decision of 30/11/2026: no account of the
 * school without a sheet, as no sheet without an account). A sheet already open under the phone
 * of the person and without an account is linked; otherwise the sheet is created from the
 * account and from the details the screen asked for, and refused while they are missing.
 */
async function ensureSheet(
  db: Db,
  actor: Actor,
  account: AccountIdentity,
  details: SheetDetails | undefined,
  correlationId: string,
  callingCode: string | null,
): Promise<void> {
  const own = await db.query('SELECT 1 FROM staff_members WHERE user_id = $1', [account.userId]);
  if (own.rowCount) return;
  const rawPhone = account.phone ?? details?.phone ?? null;
  const phone = rawPhone ? normalizePhone(rawPhone, callingCode) : null;
  if (rawPhone && !phone) throw new AppError('VALIDATION_FAILED', 400, 'Invalid phone number');
  if (phone) {
    const open = await db.query<{ staff_member_id: string; user_id: string | null }>(
      'SELECT staff_member_id, user_id FROM staff_members WHERE phone_e164 = $1 FOR UPDATE',
      [phone],
    );
    const sheet = open.rows[0];
    if (sheet?.user_id)
      throw new AppError('STAFF_PHONE_TAKEN', 409, 'This phone number is already on a sheet');
    if (sheet) {
      await db.query(
        `UPDATE staff_members SET user_id = $2, updated_at = now(), updated_by = $3
          WHERE staff_member_id = $1`,
        [sheet.staff_member_id, account.userId, actor.userId],
      );
      await record(db, {
        action: 'UPDATE',
        entity: 'staff_members',
        entityId: sheet.staff_member_id,
        actorId: actor.userId,
        actorKind: 'SCHOOL_USER',
        dataClass: 'D3_HR_PAYROLL',
        description: 'Staff sheet linked to its account',
        afterState: { userId: account.userId, accountCreated: false },
        correlationId,
      });
      return;
    }
  }
  const isTeacher = account.roles.includes('TEACHER');
  const missing = [
    ...(phone ? [] : ['phone']),
    ...(details ? [] : ['gender', 'jobTitle']),
    ...(isTeacher && !details?.sectionId ? ['sectionId'] : []),
  ];
  if (!details || !phone || missing.length > 0)
    throw new AppError('STAFF_SHEET_REQUIRED', 400, 'The staff sheet of the account is missing', {
      missing,
    });
  await insertStaffSheet(
    db,
    actor,
    {
      kind: isTeacher ? 'TEACHER' : 'EMPLOYEE',
      firstName: account.firstName,
      lastName: account.lastName,
      jobTitle: details.jobTitle,
      gender: details.gender,
      phone,
      email: account.email,
      sectionId: isTeacher ? details.sectionId : null,
    },
    account.userId,
    correlationId,
    callingCode,
  );
}

/**
 * Invites a member of the school (US-01) and opens or links its staff sheet in the same
 * transaction. Nobody chooses the password of someone else: the account receives a link by
 * e-mail, or by SMS when it has a phone only.
 */
export async function inviteUserWithSheet(
  school: SchoolContext,
  actor: Actor,
  input: NewUser & { sheet?: SheetDetails },
  correlationId: string,
): Promise<SchoolUser> {
  if (!input.email && !canSendSms())
    throw new AppError('INVITATION_CHANNEL_REQUIRED', 400, 'An e-mail is required to invite');
  let user: SchoolUser;
  try {
    user = await withTenant(school, async (db) => {
      const created = await insertAccount(db, school, input, {
        actorId: actor.userId,
        actorKind: 'SCHOOL_USER',
        status: 'INVITED',
        correlationId,
      });
      await ensureSheet(
        db,
        actor,
        { ...created, roles: input.roles },
        input.sheet,
        correlationId,
        school.callingCode,
      );
      return created;
    });
  } catch (error) {
    return conflict(error);
  }
  // The message leaves once the transaction is over (no external call inside one).
  await sendInvitation(school, user);
  return user;
}

/** Changes the roles of an account and, if it has none yet, opens or links its staff sheet. */
export async function changeRolesWithSheet(
  school: SchoolContext,
  actor: Actor,
  userId: string,
  roles: readonly Role[],
  sheet: SheetDetails | undefined,
  correlationId: string,
): Promise<UserListItem> {
  try {
    return await withTenant(school, async (db) => {
      const account = await changeRolesIn(db, actor, userId, roles, correlationId);
      await ensureSheet(db, actor, account, sheet, correlationId, school.callingCode);
      const [item] = await listUsers(db, userId);
      return item ?? account;
    });
  } catch (error) {
    return conflict(error);
  }
}
