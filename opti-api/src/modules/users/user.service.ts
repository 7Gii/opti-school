import { record } from '../../common/audit/audit.js';
import { type Actor } from '../../common/auth/authorize.js';
import { identifierHash, normalizeIdentifier } from '../../common/auth/identifier.js';
import { createLinkToken, INVITATION_TTL_SECONDS } from '../../common/auth/one-time.js';
import { type Role } from '../../common/auth/permissions.js';
import { type SchoolContext } from '../../common/auth/school-context.js';
import { AppError, notFound } from '../../common/errors/app-error.js';
import { isUniqueViolation } from '../../common/errors/pg.js';
import { sendMail } from '../../common/mail/mailer.js';
import { canSendSms, sendSms } from '../../common/messaging/sms.js';
import { env } from '../../config/env.js';
import { type Db, withTenant } from '../../db/tenant.js';
import {
  countOtherDirectors,
  findRoles,
  findUserById,
  insertDirectoryEntries,
  insertRoles,
  insertUser,
  listUsers,
  lockUsers,
  replaceRoles,
  type SchoolUser,
  setUserStatus,
  type UserListItem,
} from './user.repository.js';

export const INVITATION = 'school-invitation';
export const PASSWORD_RESET = 'school-password-reset';
/** Subject of a one-time link or of a second-factor code: the account and its school. */
export const subjectOf = (schoolId: string, userId: string): string => `${schoolId}:${userId}`;

export interface NewUser {
  firstName: string;
  lastName: string;
  phone?: string | null;
  email?: string | null;
  roles: Role[];
}

export interface NewUserOptions {
  actorId: string;
  actorKind: 'SCHOOL_USER' | 'SYSTEM';
  status: 'INVITED' | 'ACTIVE';
  correlationId?: string;
}

/**
 * Writes an account with its roles, its directory entries and its audit inside the transaction
 * of the caller: a staff sheet and its account are created together or not at all.
 */
export async function insertAccount(
  db: Db,
  school: SchoolContext,
  input: NewUser,
  options: NewUserOptions,
): Promise<SchoolUser> {
  const phone = input.phone ? normalizeIdentifier(input.phone, school.callingCode) : null;
  const email = input.email ? normalizeIdentifier(input.email, null) : null;
  if ((input.phone && phone?.kind !== 'PHONE') || (input.email && email?.kind !== 'EMAIL'))
    throw new AppError('VALIDATION_FAILED', 400, 'Invalid phone or e-mail');
  if (!phone && !email)
    throw new AppError('VALIDATION_FAILED', 400, 'A phone or an e-mail is required');

  const user = await insertUser(
    db,
    {
      firstName: input.firstName.trim(),
      lastName: input.lastName.trim(),
      phone: phone?.value ?? null,
      email: email?.value ?? null,
      status: options.status,
    },
    options.actorId,
  );
  await insertRoles(db, user.userId, [...new Set(input.roles)], options.actorId);
  await insertDirectoryEntries(
    db,
    {
      schoolId: school.schoolId,
      userId: user.userId,
      hashes: [phone, email].filter((item) => item !== null).map(identifierHash),
    },
    options.actorId,
  );
  await record(db, {
    action: 'CREATE',
    entity: 'users',
    entityId: user.userId,
    actorId: options.actorId,
    actorKind: options.actorKind,
    dataClass: 'D2_PERSONAL',
    description: `Account created (${options.status})`,
    afterState: { roles: input.roles, status: options.status },
    correlationId: options.correlationId,
  });
  return user;
}

/** Creates an account with its roles and its directory entries, in one transaction. */
export async function createUser(
  school: SchoolContext,
  input: NewUser,
  options: NewUserOptions,
): Promise<SchoolUser> {
  try {
    return await withTenant(school, (db) => insertAccount(db, school, input, options));
  } catch (error) {
    if (isUniqueViolation(error))
      throw new AppError('IDENTIFIER_TAKEN', 409, 'Phone or e-mail already used in this school');
    throw error;
  }
}

/** Sends the one-time link with which the account sets its own password (3 days). */
export async function sendInvitation(school: SchoolContext, user: SchoolUser): Promise<void> {
  const token = await createLinkToken(
    INVITATION,
    subjectOf(school.schoolId, user.userId),
    INVITATION_TTL_SECONDS,
  );
  const link = `${env().WEB_APP_URL}/set-password?token=${token}`;
  if (user.email) {
    await sendMail({
      to: user.email,
      template: 'SCHOOL_INVITATION',
      subject: `${school.name} : créez votre mot de passe`,
      text: `Bonjour ${user.firstName}, ${school.name} vous a ouvert un compte opti-school. Créez votre mot de passe avec ce lien, valable 3 jours et utilisable une seule fois : ${link}`,
    });
  } else if (user.phone) {
    await sendSms({
      to: user.phone,
      template: 'SCHOOL_INVITATION',
      text: `${school.name} : créez votre mot de passe opti-school (lien valable 3 jours) ${link}`,
    });
  }
}

export const listSchoolUsers = (school: SchoolContext): Promise<UserListItem[]> =>
  withTenant(school, (db) => listUsers(db));

/**
 * The account a manager is about to change, read under the lock of the accounts. Nobody changes
 * its own roles nor its own status (rules.md section 12), whatever its permissions.
 */
async function lockedTarget(db: Db, actor: Actor, userId: string): Promise<SchoolUser> {
  if (userId === actor.userId)
    throw new AppError('USER_SELF_CHANGE', 403, 'Nobody changes its own account rights');
  await lockUsers(db);
  const user = await findUserById(db, userId);
  if (!user || !user.isActive) throw notFound();
  return user;
}

/** The school must keep someone who can sign in and direct it. */
async function assertDirectorLeft(db: Db, userId: string): Promise<void> {
  if ((await countOtherDirectors(db, userId)) === 0)
    throw new AppError('LAST_DIRECTOR', 409, 'The school would be left without a director');
}

const oneUser = async (db: Db, userId: string): Promise<UserListItem> => {
  const [item] = await listUsers(db, userId);
  if (!item) throw notFound();
  return item;
};

/**
 * Changes the roles of an account. They take effect at its next request: the roles are read
 * again on every call, no session keeps them.
 * Runs inside the transaction of the caller: the staff sheet of the account joins it
 * (staff-account.service).
 */
export async function changeRolesIn(
  db: Db,
  actor: Actor,
  userId: string,
  roles: readonly Role[],
  correlationId: string,
): Promise<UserListItem> {
  const wanted = [...new Set(roles)].sort();
  const user = await lockedTarget(db, actor, userId);
  const before = await findRoles(db, userId);
  if (before.includes('DIRECTOR') && !wanted.includes('DIRECTOR') && user.status === 'ACTIVE')
    await assertDirectorLeft(db, userId);
  await replaceRoles(db, userId, wanted, actor.userId);
  await record(db, {
    action: 'PERMISSION_CHANGE',
    entity: 'users',
    entityId: userId,
    actorId: actor.userId,
    actorKind: 'SCHOOL_USER',
    dataClass: 'D2_PERSONAL',
    description: 'Roles of an account changed',
    beforeState: { roles: before },
    afterState: { roles: wanted },
    correlationId,
  });
  return oneUser(db, userId);
}

/**
 * Disables an account, or gives it back: the single place where the status of an account
 * changes by the hand of a manager. A disabled account is refused at its next request and at
 * sign-in; given back, it is active again, or invited again if it never set a password.
 */
export function changeUserStatus(
  school: SchoolContext,
  actor: Actor,
  userId: string,
  to: 'DISABLED' | 'ENABLED',
  correlationId: string,
): Promise<UserListItem> {
  return withTenant(school, async (db) => {
    const user = await lockedTarget(db, actor, userId);
    const isDisabled = user.status === 'DISABLED';
    if (isDisabled === (to === 'DISABLED'))
      throw new AppError('TRANSITION_NOT_ALLOWED', 409, 'Transition not allowed');
    if (
      to === 'DISABLED' &&
      user.status === 'ACTIVE' &&
      (await findRoles(db, userId)).includes('DIRECTOR')
    )
      await assertDirectorLeft(db, userId);
    const next = to === 'DISABLED' ? 'DISABLED' : user.passwordHash ? 'ACTIVE' : 'INVITED';
    await setUserStatus(db, userId, next, actor.userId);
    await record(db, {
      action: 'STATUS_CHANGE',
      entity: 'users',
      entityId: userId,
      actorId: actor.userId,
      actorKind: 'SCHOOL_USER',
      dataClass: 'D2_PERSONAL',
      description: `Account status changed (${user.status} to ${next})`,
      beforeState: { status: user.status },
      afterState: { status: next },
      correlationId,
    });
    return oneUser(db, userId);
  });
}

/** Sends its link again to an account that has not set its password yet. */
export async function resendInvitation(
  school: SchoolContext,
  actor: Actor,
  userId: string,
  correlationId: string,
): Promise<void> {
  const user = await withTenant(school, async (db) => {
    const found = await findUserById(db, userId);
    if (!found || !found.isActive) throw notFound();
    if (found.status !== 'INVITED')
      throw new AppError('USER_NOT_INVITED', 409, 'The account is not waiting for an invitation');
    if (!found.email && !canSendSms())
      throw new AppError('INVITATION_CHANNEL_REQUIRED', 400, 'An e-mail is required to invite');
    await record(db, {
      action: 'UPDATE',
      entity: 'users',
      entityId: userId,
      actorId: actor.userId,
      actorKind: 'SCHOOL_USER',
      dataClass: 'D2_PERSONAL',
      description: 'Invitation sent again',
      correlationId,
    });
    return found;
  });
  // The message leaves once the transaction is over (no external call inside one).
  await sendInvitation(school, user);
}
