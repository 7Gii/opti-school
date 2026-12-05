import { recordPlatform } from '../../common/audit/audit.js';
import { closeAllSessions } from '../../common/auth/sessions.js';
import { AppError } from '../../common/errors/app-error.js';
import { withPublic } from '../../db/tenant.js';
import {
  type AtlasProfile,
  invitePlatformUser,
  sendOperatorInvitation,
} from './atlas-auth.service.js';
import {
  countOtherActivePlatformUsers,
  findPlatformUserById,
  listPlatformUsers,
  lockPlatformUsers,
  type PlatformUserListItem,
  setPlatformUserStatus,
} from './platform-user.repository.js';

/** The operator who acts from the console, and the request it acts in. */
export interface Operator {
  platformUserId: string;
  correlationId: string;
}

const notFound = (): AppError => new AppError('NOT_FOUND', 404);

export async function listOperators(): Promise<{ items: PlatformUserListItem[] }> {
  return { items: await withPublic((db) => listPlatformUsers(db)) };
}

async function oneOperator(platformUserId: string): Promise<PlatformUserListItem> {
  const item = (await withPublic((db) => listPlatformUsers(db))).find(
    (operator) => operator.platformUserId === platformUserId,
  );
  if (!item) throw notFound();
  return item;
}

/** An operator invites another one from the console; the link of 3 days leaves by e-mail. */
export async function inviteOperator(
  operator: Operator,
  input: { email: string; firstName: string; lastName: string },
): Promise<PlatformUserListItem> {
  const invited: AtlasProfile = await invitePlatformUser(
    input,
    { correlationId: operator.correlationId },
    { origin: 'CONSOLE', actorId: operator.platformUserId },
  );
  return oneOperator(invited.platformUserId);
}

/** Sends a new link to an operator who has not set its password yet (the first one expired). */
export async function resendOperatorInvitation(
  operator: Operator,
  platformUserId: string,
): Promise<void> {
  const user = await withPublic(async (db) => {
    const found = await findPlatformUserById(db, platformUserId);
    if (!found || !found.isActive) throw notFound();
    if (found.status !== 'INVITED')
      throw new AppError('USER_NOT_INVITED', 409, 'The account is not waiting for an invitation');
    await recordPlatform(db, {
      action: 'UPDATE',
      entity: 'platform_users',
      entityId: platformUserId,
      actorId: operator.platformUserId,
      actorKind: 'PLATFORM_USER',
      dataClass: 'D2_PERSONAL',
      description: 'Atlas invitation sent again',
      correlationId: operator.correlationId,
    });
    return found;
  });
  // The message leaves once the transaction is over (no external call inside one).
  await sendOperatorInvitation(user);
}

/**
 * Disables an operator, or gives it back: the single place where the status of an operator
 * changes by the hand of another. Nobody changes its own access, and the platform always keeps
 * one operator who can sign in. A disabled operator loses its sessions at once and is refused
 * at its next request; given back, it is active again, or invited again if it never set a
 * password.
 */
export async function changeOperatorStatus(
  operator: Operator,
  platformUserId: string,
  to: 'DISABLED' | 'ENABLED',
): Promise<PlatformUserListItem> {
  if (platformUserId === operator.platformUserId)
    throw new AppError('OPERATOR_SELF_CHANGE', 403, 'Nobody changes its own Atlas access');
  await withPublic(async (db) => {
    await lockPlatformUsers(db);
    const user = await findPlatformUserById(db, platformUserId);
    if (!user || !user.isActive) throw notFound();
    const isDisabled = user.status === 'DISABLED';
    if (isDisabled === (to === 'DISABLED'))
      throw new AppError('TRANSITION_NOT_ALLOWED', 409, 'Transition not allowed');
    if (
      to === 'DISABLED' &&
      user.status === 'ACTIVE' &&
      (await countOtherActivePlatformUsers(db, platformUserId)) === 0
    )
      throw new AppError('LAST_OPERATOR', 409, 'The platform would be left without an operator');
    const next = to === 'DISABLED' ? 'DISABLED' : user.passwordHash ? 'ACTIVE' : 'INVITED';
    await setPlatformUserStatus(db, platformUserId, next, operator.platformUserId);
    await recordPlatform(db, {
      action: 'STATUS_CHANGE',
      entity: 'platform_users',
      entityId: platformUserId,
      actorId: operator.platformUserId,
      actorKind: 'PLATFORM_USER',
      dataClass: 'D2_PERSONAL',
      description: `Atlas operator status changed (${user.status} to ${next})`,
      beforeState: { status: user.status },
      afterState: { status: next },
      correlationId: operator.correlationId,
    });
  });
  if (to === 'DISABLED') await closeAllSessions({ kind: 'PLATFORM_USER', userId: platformUserId });
  return oneOperator(platformUserId);
}
