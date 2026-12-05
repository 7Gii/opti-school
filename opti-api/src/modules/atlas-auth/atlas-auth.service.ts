import { recordPlatform, SYSTEM_ACTOR_ID } from '../../common/audit/audit.js';
import {
  consumeLinkToken,
  createLinkToken,
  createMfaChallenge,
  INVITATION_TTL_SECONDS,
  verifyMfaChallenge,
} from '../../common/auth/one-time.js';
import { assertPasswordPolicy, hashPassword, verifyPassword } from '../../common/auth/password.js';
import { clearAttempts, consumeAttempt } from '../../common/auth/rate-limiter.js';
import {
  closeAllSessions,
  closeSession,
  openSession,
  rotateSession,
} from '../../common/auth/sessions.js';
import { type AccessClaims, signAccessToken } from '../../common/auth/tokens.js';
import { AppError } from '../../common/errors/app-error.js';
import { renderMail, spacedCode } from '../../common/mail/layout.js';
import { sendMail } from '../../common/mail/mailer.js';
import { emulationFor } from '../../config/emulation.js';
import { env } from '../../config/env.js';
import { withPublic } from '../../db/tenant.js';
import {
  activateWithPassword,
  findPlatformUserByEmail,
  findPlatformUserById,
  insertPlatformUser,
  listTestPlatformUsers,
  type PlatformUser,
  touchLastLogin,
} from './platform-user.repository.js';

const SCOPE = 'atlas-login';
const INVITATION = 'atlas-invitation';
const TEST_DOMAIN = '@opti.test';

export interface RequestContext {
  ip: string;
  correlationId: string;
}

export interface AtlasProfile {
  platformUserId: string;
  email: string;
  firstName: string;
  lastName: string;
  role: 'PLATFORM_OPERATOR';
}

export interface AtlasSession {
  accessToken: string;
  refreshToken: string;
  user: AtlasProfile;
}

export type LoginResult =
  ({ mfaRequired: false } & AtlasSession) | { mfaRequired: true; challengeId: string };

const profile = (user: PlatformUser): AtlasProfile => ({
  platformUserId: user.platformUserId,
  email: user.email,
  firstName: user.firstName,
  lastName: user.lastName,
  role: 'PLATFORM_OPERATOR',
});

const claimsOf = (user: PlatformUser): AccessClaims => ({
  kind: 'PLATFORM_USER',
  userId: user.platformUserId,
  schoolId: null,
});

const canSignIn = (user: PlatformUser | null): user is PlatformUser =>
  user !== null && user.isActive && user.status === 'ACTIVE';

const emulation = () => emulationFor(env().APP_STAGE, env());

async function audit(
  action: 'LOGIN' | 'LOGIN_FAILED' | 'CREATE' | 'ACCOUNT_RECOVERY',
  userId: string | null,
  description: string,
  context: Pick<RequestContext, 'correlationId'>,
): Promise<void> {
  await withPublic((db) =>
    recordPlatform(db, {
      action,
      outcome: action === 'LOGIN_FAILED' ? 'DENIED' : 'SUCCESS',
      entity: 'platform_users',
      entityId: userId,
      actorId: userId ?? SYSTEM_ACTOR_ID,
      actorKind: userId ? 'PLATFORM_USER' : 'SYSTEM',
      dataClass: 'D2_PERSONAL',
      description,
      correlationId: context.correlationId,
    }),
  );
}

async function startSession(
  user: PlatformUser,
  context: RequestContext,
  how: string,
): Promise<AtlasSession> {
  const claims = claimsOf(user);
  const [accessToken, refreshToken] = await Promise.all([
    signAccessToken(claims),
    openSession(claims),
  ]);
  await withPublic((db) => touchLastLogin(db, user.platformUserId));
  await audit('LOGIN', user.platformUserId, `Atlas sign-in (${how})`, context);
  return { accessToken, refreshToken, user: profile(user) };
}

/**
 * First step of the Atlas sign-in. The same INVALID_CREDENTIALS answers an unknown e-mail, a
 * wrong password and an account that may not sign in. A right password then asks for the code
 * sent by e-mail, except for a test account under the mfaOptional emulation.
 */
export async function login(
  input: { email: string; password: string },
  context: RequestContext,
): Promise<LoginResult> {
  const email = input.email.trim().toLowerCase();
  await consumeAttempt(SCOPE, [`ip:${context.ip}`, `account:${email}`]);

  const user = await withPublic((db) => findPlatformUserByEmail(db, email));
  // The hash is always computed, so the answer takes as long for an unknown e-mail.
  const passwordOk = await verifyPassword(input.password, user?.passwordHash ?? DUMMY_HASH);
  if (!canSignIn(user) || !user.passwordHash || !passwordOk) {
    await audit('LOGIN_FAILED', user?.platformUserId ?? null, 'Atlas sign-in refused', context);
    throw new AppError('INVALID_CREDENTIALS', 401);
  }
  await clearAttempts(SCOPE, `account:${email}`);

  if (emulation().mfaOptional && email.endsWith(TEST_DOMAIN)) {
    return { mfaRequired: false, ...(await startSession(user, context, 'password, test account')) };
  }
  const { challengeId, code } = await createMfaChallenge(user.platformUserId);
  await sendMail({
    to: user.email,
    template: 'ATLAS_MFA_CODE',
    subject: 'opti-school Atlas : votre code de connexion',
    ...renderMail({
      preview: `Votre code de connexion : ${spacedCode(code)}`,
      title: 'Votre code de connexion',
      paragraphs: [
        'Pour terminer votre connexion à Atlas, la console de la plateforme, saisissez ce code :',
      ],
      code,
      note: "Il est valable 10 minutes et ne sert qu'une fois.",
      footer:
        "Si vous n'êtes pas à l'origine de cette connexion, changez votre mot de passe : quelqu'un d'autre le connaît.",
    }),
  });
  return { mfaRequired: true, challengeId };
}

// Hash of no password at all, only there to spend the same time when the account is unknown.
const DUMMY_HASH =
  '$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

/** Second step: the 6-digit code received by e-mail opens the session. */
export async function verifyMfa(
  input: { challengeId: string; code: string },
  context: RequestContext,
): Promise<AtlasSession> {
  await consumeAttempt('atlas-mfa', [`ip:${context.ip}`]);
  let userId: string;
  try {
    userId = await verifyMfaChallenge(input.challengeId, input.code);
  } catch (error) {
    await audit('LOGIN_FAILED', null, 'Atlas second factor refused', context);
    throw error;
  }
  const user = await withPublic((db) => findPlatformUserById(db, userId));
  if (!canSignIn(user)) throw new AppError('INVALID_CREDENTIALS', 401);
  return startSession(user, context, 'password and e-mail code');
}

/** New access token from the refresh cookie; the refresh token is replaced at each use. */
export async function refresh(refreshToken: string): Promise<AtlasSession> {
  const rotated = await rotateSession(refreshToken);
  const user =
    rotated.claims.kind === 'PLATFORM_USER'
      ? await withPublic((db) => findPlatformUserById(db, rotated.claims.userId))
      : null;
  if (!canSignIn(user)) {
    await closeSession(rotated.token);
    throw new AppError('UNAUTHENTICATED', 401);
  }
  return {
    accessToken: await signAccessToken(claimsOf(user)),
    refreshToken: rotated.token,
    user: profile(user),
  };
}

export const logout = (refreshToken: string): Promise<void> => closeSession(refreshToken);

export async function getProfile(platformUserId: string): Promise<AtlasProfile> {
  const user = await withPublic((db) => findPlatformUserById(db, platformUserId));
  if (!canSignIn(user)) throw new AppError('UNAUTHENTICATED', 401);
  return profile(user);
}

/**
 * Creates an Atlas operator (admin-cli create-platform-user). Nobody chooses the password of
 * someone else: the account receives a one-time link, valid 3 days, to set its own.
 */
export async function invitePlatformUser(
  input: { email: string; firstName: string; lastName: string },
  context: Pick<RequestContext, 'correlationId'>,
): Promise<AtlasProfile> {
  const email = input.email.trim().toLowerCase();
  const user = await withPublic(async (db) => {
    if (await findPlatformUserByEmail(db, email)) throw new AppError('EMAIL_TAKEN', 409);
    const created = await insertPlatformUser(
      db,
      {
        email,
        firstName: input.firstName.trim(),
        lastName: input.lastName.trim(),
        status: 'INVITED',
      },
      SYSTEM_ACTOR_ID,
    );
    await recordPlatform(db, {
      action: 'CREATE',
      entity: 'platform_users',
      entityId: created.platformUserId,
      actorId: SYSTEM_ACTOR_ID,
      actorKind: 'SYSTEM',
      dataClass: 'D2_PERSONAL',
      description: 'Atlas operator invited (admin-cli)',
      correlationId: context.correlationId,
    });
    return created;
  });
  const token = await createLinkToken(INVITATION, user.platformUserId, INVITATION_TTL_SECONDS);
  await sendMail({
    to: user.email,
    template: 'ATLAS_INVITATION',
    subject: 'opti-school Atlas : créez votre mot de passe',
    ...renderMail({
      preview: 'Un compte Atlas vous attend.',
      title: 'Votre compte Atlas vous attend',
      greeting: `Bonjour ${user.firstName},`,
      paragraphs: [
        "Un compte vous est ouvert sur Atlas, la console de la plateforme opti-school. Choisissez votre mot de passe pour l'activer.",
      ],
      action: {
        label: 'Créer mon mot de passe',
        url: `${env().WEB_APP_URL}/atlas/invitation?token=${token}`,
      },
      note: "Ce lien est valable 3 jours et ne sert qu'une fois.",
      details: [{ label: 'Identifiant', value: user.email }],
      footer: "Si vous n'attendiez pas ce compte, ignorez ce message.",
    }),
  });
  return profile(user);
}

/** The invited operator sets its password; the link works once. */
export async function acceptInvitation(
  input: { token: string; password: string },
  context: RequestContext,
): Promise<void> {
  await consumeAttempt('atlas-invitation', [`ip:${context.ip}`]);
  assertPasswordPolicy(input.password);
  const userId = await consumeLinkToken(INVITATION, input.token);
  const passwordHash = await hashPassword(input.password);
  await withPublic((db) => activateWithPassword(db, userId, passwordHash));
  await closeAllSessions({ kind: 'PLATFORM_USER', userId });
  await audit('ACCOUNT_RECOVERY', userId, 'Atlas password set from the invitation', context);
}

/** Emulation testAccounts only: the accounts of the picker of the sign-in screen. */
export async function listTestAccounts(): Promise<AtlasProfile[]> {
  return (await withPublic((db) => listTestPlatformUsers(db))).map(profile);
}

/** Emulation testAccounts only: opens the session of a test account without a password. */
export async function testLogin(email: string, context: RequestContext): Promise<AtlasSession> {
  if (!emulation().testAccounts || !email.toLowerCase().endsWith(TEST_DOMAIN))
    throw new AppError('NOT_FOUND', 404);
  const user = await withPublic((db) => findPlatformUserByEmail(db, email));
  if (!canSignIn(user)) throw new AppError('NOT_FOUND', 404);
  return startSession(user, context, 'test account picker');
}

/** Seed: the Atlas test account (atlas@opti.test), never created in production. */
export async function ensureTestPlatformUser(): Promise<boolean> {
  if (!emulation().testAccounts) throw new AppError('NOT_FOUND', 404);
  return withPublic(async (db) => {
    if (await findPlatformUserByEmail(db, `atlas${TEST_DOMAIN}`)) return false;
    await insertPlatformUser(
      db,
      { email: `atlas${TEST_DOMAIN}`, firstName: 'Atlas', lastName: 'Test', status: 'ACTIVE' },
      SYSTEM_ACTOR_ID,
    );
    return true;
  });
}
