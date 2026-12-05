import { randomUUID } from 'node:crypto';
import { recordPlatform, SYSTEM_ACTOR_ID } from '../../common/audit/audit.js';
import { type Env, env } from '../../config/env.js';
import { withPublic } from '../../db/tenant.js';
import { createInvitedOperator, sendOperatorInvitation } from './atlas-auth.service.js';
import {
  countRealPlatformUsers,
  findPlatformUserByEmail,
  lockBootstrap,
  type PlatformUser,
} from './platform-user.repository.js';

/** What the start-up does with the first operator of the environment variables. */
export type BootstrapPlan = 'CREATE' | 'RESEND' | 'SKIP';

export interface BootstrapState {
  /** Real operators (the test accounts `@opti.test` aside), and those who can sign in. */
  realOperators: { total: number; active: number };
  /** The account of ATLAS_BOOTSTRAP_EMAIL, when it already exists. */
  bootstrapAccount: Pick<PlatformUser, 'status' | 'isActive'> | null;
}

/**
 * Pure decision. The variables only open an installation: once an operator can sign in they are
 * ignored, and the others come from the console. While the first operator has not set its
 * password, each start-up sends a fresh link (the previous one may have expired).
 */
export function planBootstrap(state: BootstrapState): BootstrapPlan {
  if (state.realOperators.active > 0) return 'SKIP';
  const account = state.bootstrapAccount;
  if (account) return account.isActive && account.status === 'INVITED' ? 'RESEND' : 'SKIP';
  return state.realOperators.total === 0 ? 'CREATE' : 'SKIP';
}

type BootstrapConfig = Pick<
  Env,
  'ATLAS_BOOTSTRAP_EMAIL' | 'ATLAS_BOOTSTRAP_FIRST_NAME' | 'ATLAS_BOOTSTRAP_LAST_NAME'
>;

/**
 * First Atlas operator of a new installation, from ATLAS_BOOTSTRAP_* (decision of 05/12/2026).
 * One start-up at a time decides, under an advisory lock; the e-mail leaves after the commit.
 * Returns OFF when the variables are not set.
 */
export async function ensureBootstrapOperator(
  config: BootstrapConfig = env(),
): Promise<BootstrapPlan | 'OFF'> {
  const email = config.ATLAS_BOOTSTRAP_EMAIL?.trim().toLowerCase();
  const firstName = config.ATLAS_BOOTSTRAP_FIRST_NAME;
  const lastName = config.ATLAS_BOOTSTRAP_LAST_NAME;
  if (!email || !firstName || !lastName) return 'OFF';
  const correlationId = `bootstrap-${randomUUID()}`;

  const { plan, invited } = await withPublic(async (db) => {
    await lockBootstrap(db);
    const realOperators = await countRealPlatformUsers(db);
    const account = await findPlatformUserByEmail(db, email);
    const decided = planBootstrap({ realOperators, bootstrapAccount: account });
    if (decided === 'CREATE') {
      const created = await createInvitedOperator(
        db,
        { email, firstName, lastName },
        { origin: 'BOOTSTRAP', actorId: null },
        correlationId,
      );
      return { plan: decided, invited: created };
    }
    if (decided === 'RESEND' && account) {
      await recordPlatform(db, {
        action: 'UPDATE',
        entity: 'platform_users',
        entityId: account.platformUserId,
        actorId: SYSTEM_ACTOR_ID,
        actorKind: 'SYSTEM',
        dataClass: 'D2_PERSONAL',
        description: 'Atlas invitation sent again (start-up variables)',
        correlationId,
      });
      return { plan: decided, invited: account };
    }
    return { plan: 'SKIP' as const, invited: null };
  });
  // The message leaves once the transaction is over (no external call inside one).
  if (invited) await sendOperatorInvitation(invited);
  return plan;
}
