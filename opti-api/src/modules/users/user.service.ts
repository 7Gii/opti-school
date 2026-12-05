import { record } from '../../common/audit/audit.js';
import { type Actor } from '../../common/auth/authorize.js';
import {
  identifierHash,
  normalizeIdentifier,
  normalizePhone,
} from '../../common/auth/identifier.js';
import { createLinkToken, INVITATION_TTL_SECONDS } from '../../common/auth/one-time.js';
import { effectivePermissions, type Role } from '../../common/auth/permissions.js';
import { type SchoolContext } from '../../common/auth/school-context.js';
import { AppError, notFound } from '../../common/errors/app-error.js';
import { isUniqueViolation } from '../../common/errors/pg.js';
import { renderMail } from '../../common/mail/layout.js';
import { sendMail } from '../../common/mail/mailer.js';
import { schoolSignInUrl } from '../../common/links.js';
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
  /** Contact detail only, never an identifier at sign-in. */
  phone?: string | null;
  /** The identifier of the account at sign-in, required (decision of 04/12/2026). */
  email: string;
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
  const email = normalizeIdentifier(input.email, null);
  if (email?.kind !== 'EMAIL')
    throw new AppError('EMAIL_REQUIRED', 400, 'An e-mail is required to sign in');
  const phone = input.phone ? normalizePhone(input.phone, school.callingCode) : null;
  if (input.phone && !phone) throw new AppError('VALIDATION_FAILED', 400, 'Invalid phone number');

  const user = await insertUser(
    db,
    {
      firstName: input.firstName.trim(),
      lastName: input.lastName.trim(),
      phone,
      email: email.value,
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
      // The e-mail only: a phone number opens nothing (decision of 04/12/2026).
      hashes: [identifierHash(email)],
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
  // Every account has an e-mail (decision of 04/12/2026): the invitation never goes by SMS.
  if (!user.email) return;
  const signIn = schoolSignInUrl(school.code);
  await sendMail({
    to: user.email,
    template: 'SCHOOL_INVITATION',
    subject: `${school.name} : créez votre mot de passe`,
    ...renderMail({
      preview: `${school.name} vous a ouvert un compte.`,
      schoolName: school.name,
      title: 'Votre compte vous attend',
      greeting: `Bonjour ${user.firstName},`,
      paragraphs: [
        `${school.name} vous a ouvert un compte sur opti-school. Choisissez votre mot de passe pour l'activer.`,
      ],
      action: { label: 'Créer mon mot de passe', url: link },
      note: "Ce lien est valable 3 jours et ne sert qu'une fois.",
      details: [
        { label: 'Identifiant', value: user.email },
        { label: 'Adresse de connexion, ensuite', value: signIn, url: signIn },
      ],
      footer:
        "Si vous ne connaissez pas cette école, ignorez ce message : aucun compte ne s'ouvre sans mot de passe.",
    }),
  });
}

export const listSchoolUsers = (school: SchoolContext): Promise<UserListItem[]> =>
  withTenant(school, (db) => listUsers(db));

/**
 * The account a manager is about to change, read under the lock of the accounts. Nobody changes
 * its own status, and only a director its own roles (rules.md section 12), whatever its
 * permissions: `isSelfAllowed` is given by changeRolesIn alone, which checks the director.
 */
async function lockedTarget(
  db: Db,
  actor: Actor,
  userId: string,
  isSelfAllowed = false,
): Promise<SchoolUser> {
  if (userId === actor.userId && !isSelfAllowed)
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

/** Whether two sets of roles give the same permissions, mandates aside. */
function sameRights(before: readonly Role[], after: readonly Role[]): boolean {
  const kept = effectivePermissions(before, []);
  const next = effectivePermissions(after, []);
  return kept.size === next.size && [...kept].every((permission) => next.has(permission));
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
  const isSelf = userId === actor.userId;
  const user = await lockedTarget(db, actor, userId, isSelf);
  const before = await findRoles(db, userId);
  // Its own roles change with USER_SELF_ROLES only (decision of 05/12/2026), and never its
  // rights: the permissions of the roles stay the same, so nothing is gained nor lost. For a
  // director, whose role holds every permission, it adds or removes other roles and keeps its
  // own. The roles are read under the lock.
  if (isSelf && !actor.permissions.has('USER_SELF_ROLES'))
    throw new AppError('USER_SELF_CHANGE', 403, 'Nobody changes its own account rights');
  if (isSelf && !sameRights(before, wanted))
    throw new AppError('OWN_RIGHTS_KEPT', 409, 'A change of its own roles keeps its rights');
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
    description: isSelf ? 'Own roles changed by a director' : 'Roles of an account changed',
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
