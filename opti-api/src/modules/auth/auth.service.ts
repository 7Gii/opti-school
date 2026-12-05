import { randomBytes } from 'node:crypto';

import { record, recordPlatform, SYSTEM_ACTOR_ID } from '../../common/audit/audit.js';
import { loadActor } from '../../common/auth/authenticate.js';
import {
  type Identifier,
  identifierHash,
  normalizeIdentifier,
} from '../../common/auth/identifier.js';
import {
  createLinkToken,
  createMfaChallenge,
  verifyMfaChallenge,
} from '../../common/auth/one-time.js';
import { assertPasswordPolicy, hashPassword, verifyPassword } from '../../common/auth/password.js';
import { type Permission, PERMISSIONS, type Role } from '../../common/auth/permissions.js';
import { clearAttempts, consumeAttempt } from '../../common/auth/rate-limiter.js';
import { loadSchool, type SchoolContext } from '../../common/auth/school-context.js';
import {
  closeAllSessions,
  closeSession,
  openSession,
  rotateSession,
  sha256,
} from '../../common/auth/sessions.js';
import { type AccessClaims, signAccessToken } from '../../common/auth/tokens.js';
import { AppError } from '../../common/errors/app-error.js';
import { renderMail, spacedCode } from '../../common/mail/layout.js';
import { sendMail } from '../../common/mail/mailer.js';
import { schoolSignInUrl } from '../../common/links.js';
import { redis } from '../../common/redis.js';
import { emulationFor } from '../../config/emulation.js';
import { env } from '../../config/env.js';
import { isValidSchoolCode, normalizeSchoolCode } from '../../db/schema-names.js';
import { withPublic, withTenant } from '../../db/tenant.js';
import { findSchoolByCode } from '../schools/school.repository.js';
import {
  type DisplayMode,
  findActiveMandates,
  findRoles,
  findUserByEmail,
  findUserById,
  type SchoolUser,
  setPassword,
  touchLastLogin,
  updateAppearance,
  updateMenu,
} from '../users/user.repository.js';
import { createUser, INVITATION, PASSWORD_RESET, subjectOf } from '../users/user.service.js';
import { type DirectoryEntry, findDirectoryEntries } from './directory.repository.js';

const SCOPE = 'school-login';
const TEST_DOMAIN = '@opti.test';
const DEMO_CODE = 'demo';
const SELECTION_TTL_SECONDS = 5 * 60;
const RESET_TTL_SECONDS = 60 * 60;
/** Roles asked for the e-mail code (assumption of rules.md section 6, to be confirmed). */
const MFA_ROLES: readonly Role[] = ['DIRECTOR', 'ACCOUNTANT'];
// Hash of no password at all, only there to spend the same time when the account is unknown.
const DUMMY_HASH =
  '$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

export interface RequestContext {
  ip: string;
  correlationId: string;
}

export interface SchoolSession {
  next: 'SESSION';
  accessToken: string;
  refreshToken: string;
}

export type LoginStep =
  | SchoolSession
  | { next: 'MFA'; challengeId: string }
  | {
      next: 'CHOOSE_SCHOOL';
      selectionToken: string;
      schools: { schoolId: string; code: string; name: string }[];
    };

interface Account {
  school: SchoolContext;
  user: SchoolUser;
}

const emulation = () => emulationFor(env().APP_STAGE, env());
const canSignIn = (user: SchoolUser | null): user is SchoolUser =>
  user !== null && user.isActive && user.status === 'ACTIVE';
const selectionKey = (token: string): string => `opti:login-choice:${sha256(token)}`;

async function loadAccount(entry: DirectoryEntry): Promise<Account | null> {
  const school = await loadSchool(entry.schoolId);
  if (!school || school.status !== 'ACTIVE') return null;
  const user = await withTenant(school, (db) => findUserById(db, entry.userId));
  return user ? { school, user } : null;
}

async function auditLogin(
  account: Account,
  action: 'LOGIN' | 'LOGIN_FAILED' | 'ACCOUNT_RECOVERY',
  description: string,
  context: Pick<RequestContext, 'correlationId'>,
): Promise<void> {
  await withTenant(account.school, (db) =>
    record(db, {
      action,
      outcome: action === 'LOGIN_FAILED' ? 'DENIED' : 'SUCCESS',
      entity: 'users',
      entityId: account.user.userId,
      actorId: account.user.userId,
      actorKind: 'SCHOOL_USER',
      dataClass: 'D2_PERSONAL',
      description,
      correlationId: context.correlationId,
    }),
  );
}

async function startSession(
  account: Account,
  context: RequestContext,
  how: string,
): Promise<SchoolSession> {
  const claims: AccessClaims = {
    kind: 'SCHOOL_USER',
    userId: account.user.userId,
    schoolId: account.school.schoolId,
  };
  const [accessToken, refreshToken] = await Promise.all([
    signAccessToken(claims),
    openSession(claims),
  ]);
  await withTenant(account.school, (db) => touchLastLogin(db, account.user.userId));
  await auditLogin(account, 'LOGIN', `Sign-in (${how})`, context);
  return { next: 'SESSION', accessToken, refreshToken };
}

/** After the password and the school are known: the e-mail code if the role asks for it. */
async function proceed(account: Account, context: RequestContext): Promise<LoginStep> {
  const { school, user } = account;
  const roles = await withTenant(school, (db) => findRoles(db, user.userId));
  const exempt = emulation().mfaOptional && (user.email ?? '').endsWith(TEST_DOMAIN);
  if (!user.email || exempt || !roles.some((role) => MFA_ROLES.includes(role)))
    return startSession(account, context, 'password');
  const { challengeId, code } = await createMfaChallenge(subjectOf(school.schoolId, user.userId));
  await sendMail({
    to: user.email,
    template: 'SCHOOL_MFA_CODE',
    subject: `${school.name} : votre code de connexion`,
    ...renderMail({
      preview: `Votre code de connexion : ${spacedCode(code)}`,
      schoolName: school.name,
      title: 'Votre code de connexion',
      paragraphs: [`Pour terminer votre connexion à ${school.name}, saisissez ce code :`],
      code,
      note: "Il est valable 10 minutes et ne sert qu'une fois.",
      footer:
        "Si vous n'êtes pas à l'origine de cette connexion, changez votre mot de passe : quelqu'un d'autre le connaît.",
    }),
  });
  return { next: 'MFA', challengeId };
}

/**
 * The identifier of a sign-in: an e-mail only, a phone number being a contact detail (decision
 * of 04/12/2026). Anything else is answered as an unknown identifier.
 */
function signInEmail(raw: string): Identifier | null {
  const identifier = normalizeIdentifier(raw, null);
  return identifier?.kind === 'EMAIL' ? identifier : null;
}

/**
 * Sign-in by e-mail (US-01). The directory gives the schools where the e-mail has
 * an account; the password is checked in each. One account opens the session (or asks for the
 * code), several ask which school. Unknown identifier and wrong password answer the same.
 */
export async function login(
  input: { email: string; password: string; schoolCode?: string | undefined },
  context: RequestContext,
): Promise<LoginStep> {
  const identifier = signInEmail(input.email);
  const subject = identifier ? identifierHash(identifier) : sha256(input.email.trim());
  await consumeAttempt(SCOPE, [`ip:${context.ip}`, `account:${subject}`]);

  const entries = identifier
    ? await withPublic((db) => findDirectoryEntries(db, identifierHash(identifier)))
    : [];
  // From the link of a school (/ecole/<code>), only the account of that school is tried: no
  // choice of school, and an account of another school is never told apart from a wrong one.
  const schoolCode = input.schoolCode ? normalizeSchoolCode(input.schoolCode) : null;
  const candidates = (await Promise.all(entries.map(loadAccount))).filter(
    (account): account is Account =>
      account !== null && (schoolCode === null || account.school.code === schoolCode),
  );
  const matches: Account[] = [];
  // The hash is always computed at least once, so an unknown identifier takes as long.
  if (candidates.length === 0) await verifyPassword(input.password, DUMMY_HASH);
  for (const account of candidates) {
    const passwordOk = await verifyPassword(input.password, account.user.passwordHash);
    if (passwordOk && canSignIn(account.user)) matches.push(account);
    else await auditLogin(account, 'LOGIN_FAILED', 'Sign-in refused', context);
  }
  if (matches.length === 0) {
    if (candidates.length === 0)
      await withPublic((db) =>
        recordPlatform(db, {
          action: 'LOGIN_FAILED',
          outcome: 'DENIED',
          entity: 'login_directory',
          actorId: SYSTEM_ACTOR_ID,
          actorKind: 'SYSTEM',
          dataClass: 'D1_OPERATIONAL',
          description: 'School sign-in refused: unknown identifier',
          correlationId: context.correlationId,
        }),
      );
    throw new AppError('INVALID_CREDENTIALS', 401);
  }
  await clearAttempts(SCOPE, `account:${subject}`);

  const [only] = matches;
  if (matches.length === 1 && only) return proceed(only, context);

  const selectionToken = randomBytes(24).toString('base64url');
  await redis().set(
    selectionKey(selectionToken),
    JSON.stringify(
      matches.map(({ school, user }) => ({ schoolId: school.schoolId, userId: user.userId })),
    ),
    'EX',
    SELECTION_TTL_SECONDS,
  );
  return {
    next: 'CHOOSE_SCHOOL',
    selectionToken,
    schools: matches.map(({ school }) => ({
      schoolId: school.schoolId,
      code: school.code,
      name: school.name,
    })),
  };
}

/** Limit of the lookups of a school by its code, per IP and per 15 minutes. */
const SCHOOL_LOOKUP_LIMIT = 60;

/**
 * Name of an open school, for its sign-in page (/ecole/<code>, decision of 05/12/2026). The code
 * is in the link sent by e-mail, and the name is what the page shows: nothing else leaves. A
 * suspended or unknown school is the same NOT_FOUND.
 */
export async function findSchoolForSignIn(
  code: string,
  ip: string,
): Promise<{ code: string; name: string }> {
  await consumeAttempt('school-lookup', [`ip:${ip}`], SCHOOL_LOOKUP_LIMIT);
  const school = isValidSchoolCode(code)
    ? await withPublic((db) => findSchoolByCode(db, code))
    : undefined;
  if (!school || school.status !== 'ACTIVE') throw new AppError('NOT_FOUND', 404);
  return { code: school.code, name: school.name };
}

/** An account in several schools picks one, among those its password has just opened. */
export async function chooseSchool(
  input: { selectionToken: string; schoolId: string },
  context: RequestContext,
): Promise<LoginStep> {
  const stored = await redis().getdel(selectionKey(input.selectionToken));
  const entry = stored
    ? (JSON.parse(stored) as DirectoryEntry[]).find((item) => item.schoolId === input.schoolId)
    : undefined;
  const account = entry ? await loadAccount(entry) : null;
  if (!account || !canSignIn(account.user)) throw new AppError('INVALID_CREDENTIALS', 401);
  return proceed(account, context);
}

async function accountOfSubject(subject: string): Promise<Account | null> {
  const [schoolId, userId] = subject.split(':');
  return schoolId && userId ? loadAccount({ schoolId, userId }) : null;
}

export async function verifyMfa(
  input: { challengeId: string; code: string },
  context: RequestContext,
): Promise<SchoolSession> {
  await consumeAttempt('school-mfa', [`ip:${context.ip}`]);
  const subject = await verifyMfaChallenge(input.challengeId, input.code);
  const account = await accountOfSubject(subject);
  if (!account || !canSignIn(account.user)) throw new AppError('INVALID_CREDENTIALS', 401);
  return startSession(account, context, 'password and e-mail code');
}

/** New access token from the refresh cookie; refused once the account or the school is closed. */
export async function refresh(refreshToken: string): Promise<SchoolSession> {
  const rotated = await rotateSession(refreshToken);
  const { claims } = rotated;
  const account =
    claims.kind === 'SCHOOL_USER' && claims.schoolId
      ? await loadAccount({ schoolId: claims.schoolId, userId: claims.userId })
      : null;
  if (!account || !canSignIn(account.user)) {
    await closeSession(rotated.token);
    throw new AppError('UNAUTHENTICATED', 401);
  }
  return {
    next: 'SESSION',
    accessToken: await signAccessToken(claims),
    refreshToken: rotated.token,
  };
}

export const logout = (refreshToken: string): Promise<void> => closeSession(refreshToken);

/**
 * Forgotten password: a link of 1 hour by e-mail to each active account of the e-mail. Never
 * says whether the e-mail exists. Every account has one (decision of 04/12/2026).
 */
export async function requestPasswordReset(
  input: { email: string },
  context: RequestContext,
): Promise<void> {
  const identifier = signInEmail(input.email);
  const subject = identifier ? identifierHash(identifier) : sha256(input.email.trim());
  await consumeAttempt('school-reset', [`ip:${context.ip}`, `account:${subject}`]);
  if (!identifier) return;
  const entries = await withPublic((db) => findDirectoryEntries(db, identifierHash(identifier)));
  for (const entry of entries) {
    const account = await loadAccount(entry);
    if (!account || !canSignIn(account.user) || !account.user.email) continue;
    const token = await createLinkToken(
      PASSWORD_RESET,
      subjectOf(account.school.schoolId, account.user.userId),
      RESET_TTL_SECONDS,
    );
    const signIn = schoolSignInUrl(account.school.code);
    await sendMail({
      to: account.user.email,
      template: 'SCHOOL_PASSWORD_RESET',
      subject: `${account.school.name} : nouveau mot de passe`,
      ...renderMail({
        preview: 'Choisissez un nouveau mot de passe.',
        schoolName: account.school.name,
        title: 'Nouveau mot de passe',
        greeting: `Bonjour ${account.user.firstName},`,
        paragraphs: [
          `Vous avez demandé à changer le mot de passe de votre compte de ${account.school.name}.`,
        ],
        action: {
          label: 'Choisir un nouveau mot de passe',
          url: `${env().WEB_APP_URL}/set-password?token=${token}`,
        },
        note: "Ce lien est valable 1 heure et ne sert qu'une fois.",
        details: [{ label: 'Adresse de connexion', value: signIn, url: signIn }],
        footer:
          "Si vous n'avez rien demandé, ignorez ce message : votre mot de passe ne change pas.",
      }),
    });
    await auditLogin(account, 'ACCOUNT_RECOVERY', 'Password reset link sent', context);
  }
}

/** Sets the password from an invitation or a reset link; every session of the account ends. */
export async function setPasswordFromLink(
  input: { token: string; password: string },
  context: RequestContext,
): Promise<void> {
  await consumeAttempt('school-set-password', [`ip:${context.ip}`]);
  assertPasswordPolicy(input.password);
  let subject: string | null = null;
  for (const purpose of [INVITATION, PASSWORD_RESET]) {
    subject ??= await redis().getdel(`opti:link:${purpose}:${sha256(input.token)}`);
  }
  const account = subject ? await accountOfSubject(subject) : null;
  if (!account || account.user.status === 'DISABLED' || !account.user.isActive)
    throw new AppError('LINK_INVALID', 400, 'Link expired or already used');
  const passwordHash = await hashPassword(input.password);
  await withTenant(account.school, (db) => setPassword(db, account.user.userId, passwordHash));
  await closeAllSessions({ kind: 'SCHOOL_USER', userId: account.user.userId });
  await auditLogin(account, 'ACCOUNT_RECOVERY', 'Password set from a one-time link', context);
}

export interface Me {
  user: {
    userId: string;
    firstName: string;
    lastName: string;
    email: string | null;
    phone: string | null;
    themeCode: string | null;
    displayMode: DisplayMode;
    menu: { order: string[]; hidden: string[] };
  };
  school: {
    schoolId: string;
    code: string;
    name: string;
    defaultTheme: string;
    /** Themes the school offers; empty for the whole catalogue. */
    allowedThemes: string[];
    /** Theme "marque" derived from the brand colour of the school, when it has one. */
    brandTokens: unknown;
    hasLogo: boolean;
    /** FREE: the enrollment form asks for the registration number (US-08). */
    registrationNumberMode: 'GENERATED' | 'FREE';
    enabledModules: string[];
  };
  roles: Role[];
  mandates: { moduleCode: string; level: 'READ' | 'MANAGE' }[];
  permissions: Permission[];
}

/** Profile, school, roles, mandates in force and permissions: what builds the menu. */
export async function getMe(school: SchoolContext, userId: string): Promise<Me> {
  const actor = await loadActor(school, userId);
  const detail = await withTenant(school, async (db) => ({
    user: await findUserById(db, userId),
    mandates: await findActiveMandates(db, userId, school.timezone),
    profile: (
      await db.query<{
        allowed_themes: string[];
        brand_tokens: unknown;
        has_logo: boolean;
        registration_number_mode: 'GENERATED' | 'FREE';
      }>(
        `SELECT allowed_themes, brand_tokens, logo_attachment_id IS NOT NULL AS has_logo,
                registration_number_mode
           FROM school_profile`,
      )
    ).rows[0],
  }));
  if (!actor || !detail.user) throw new AppError('UNAUTHENTICATED', 401);
  const { user } = detail;
  return {
    user: {
      userId: user.userId,
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      phone: user.phone,
      themeCode: user.themeCode,
      displayMode: user.displayMode,
      menu: user.menu,
    },
    school: {
      schoolId: school.schoolId,
      code: school.code,
      name: school.name,
      defaultTheme: school.defaultTheme,
      allowedThemes: detail.profile?.allowed_themes ?? [],
      brandTokens: detail.profile?.brand_tokens ?? null,
      hasLogo: detail.profile?.has_logo ?? false,
      registrationNumberMode: detail.profile?.registration_number_mode ?? 'GENERATED',
      enabledModules: school.enabledModules,
    },
    roles: [...actor.roles],
    mandates: detail.mandates,
    // Only what the school can use: a permission of a module that is off is not announced.
    permissions: [...actor.permissions]
      .filter((permission) => actor.enabledModules.has(PERMISSIONS[permission].module))
      .sort(),
  };
}

/** Order and hidden entries of the menu of the account (US-03); it grants nothing. */
export async function updateMyMenu(
  school: SchoolContext,
  userId: string,
  menu: { order: string[]; hidden: string[] },
  correlationId: string,
): Promise<void> {
  await withTenant(school, async (db) => {
    const next = { order: [...new Set(menu.order)], hidden: [...new Set(menu.hidden)] };
    await updateMenu(db, userId, next);
    await record(db, {
      action: 'UPDATE',
      entity: 'users',
      entityId: userId,
      actorId: userId,
      actorKind: 'SCHOOL_USER',
      dataClass: 'D1_OPERATIONAL',
      description: 'Menu of the account arranged',
      afterState: next,
      correlationId,
    });
  });
}

/** Theme and display mode of the account (US-45): they follow it on every device. */
export async function updateMyAppearance(
  school: SchoolContext,
  userId: string,
  input: { themeCode?: string | null; displayMode?: DisplayMode },
  correlationId: string,
): Promise<void> {
  await withTenant(school, async (db) => {
    const user = await findUserById(db, userId);
    if (!user) throw new AppError('UNAUTHENTICATED', 401);
    const next = {
      themeCode: input.themeCode === undefined ? user.themeCode : input.themeCode,
      displayMode: input.displayMode ?? user.displayMode,
    };
    if (next.themeCode) {
      const theme = await db.query(
        'SELECT 1 FROM public.themes WHERE theme_code = $1 AND is_active',
        [next.themeCode],
      );
      if (theme.rowCount === 0) throw new AppError('THEME_UNKNOWN', 400, 'Unknown theme');
      // A theme the account already had stays; a new choice must be one the school offers.
      const offered = await db.query<{ allowed_themes: string[] }>(
        'SELECT allowed_themes FROM school_profile',
      );
      const allowed = offered.rows[0]?.allowed_themes ?? [];
      if (
        next.themeCode !== user.themeCode &&
        allowed.length > 0 &&
        !allowed.includes(next.themeCode)
      )
        throw new AppError('THEME_NOT_ALLOWED', 400, 'Theme not offered by the school');
    }
    await updateAppearance(db, userId, next);
    await record(db, {
      action: 'UPDATE',
      entity: 'users',
      entityId: userId,
      actorId: userId,
      actorKind: 'SCHOOL_USER',
      dataClass: 'D1_OPERATIONAL',
      description: 'Appearance of the account changed',
      beforeState: { themeCode: user.themeCode, displayMode: user.displayMode },
      afterState: next,
      correlationId,
    });
  });
}

async function demoSchool(): Promise<SchoolContext | null> {
  if (!emulation().testAccounts) return null;
  const row = await withPublic((db) => findSchoolByCode(db, DEMO_CODE));
  return row ? loadSchool(row.school_id) : null;
}

/** Emulation testAccounts only: the accounts of the DEMO school, one per role. */
export async function listTestAccounts(): Promise<
  { email: string; name: string; roles: Role[] }[]
> {
  const school = await demoSchool();
  if (!school || school.status !== 'ACTIVE') return [];
  return withTenant(school, async (db) => {
    const users = await db.query<{
      user_id: string;
      email: string;
      first_name: string;
      last_name: string;
    }>(
      `SELECT user_id, email, first_name, last_name FROM users
        WHERE email LIKE '%@opti.test' AND status = 'ACTIVE' AND is_active ORDER BY created_at`,
    );
    const accounts = [];
    for (const row of users.rows)
      accounts.push({
        email: row.email,
        name: `${row.first_name} ${row.last_name}`,
        roles: await findRoles(db, row.user_id),
      });
    return accounts;
  });
}

/** Emulation testAccounts only: opens a test account of DEMO without password or code. */
export async function testLogin(email: string, context: RequestContext): Promise<SchoolSession> {
  const school = await demoSchool();
  if (!school || !email.toLowerCase().endsWith(TEST_DOMAIN)) throw new AppError('NOT_FOUND', 404);
  const user = await withTenant(school, (db) => findUserByEmail(db, email));
  if (!canSignIn(user)) throw new AppError('NOT_FOUND', 404);
  return startSession({ school, user }, context, 'test account picker');
}

const DEMO_ACCOUNTS: { email: string; firstName: string; role: Role }[] = [
  { email: 'director@opti.test', firstName: 'Directeur', role: 'DIRECTOR' },
  { email: 'accountant@opti.test', firstName: 'Comptable', role: 'ACCOUNTANT' },
  { email: 'teacher@opti.test', firstName: 'Enseignant', role: 'TEACHER' },
  { email: 'staff@opti.test', firstName: 'Personnel', role: 'NON_TEACHING_STAFF' },
  { email: 'driver@opti.test', firstName: 'Chauffeur', role: 'DRIVER' },
];

/** Seed: one test account per role in the DEMO school, never created in production. */
export async function ensureDemoAccounts(): Promise<number> {
  const school = await demoSchool();
  if (!school) throw new AppError('NOT_FOUND', 404);
  let created = 0;
  for (const account of DEMO_ACCOUNTS) {
    if (await withTenant(school, (db) => findUserByEmail(db, account.email))) continue;
    await createUser(
      school,
      {
        firstName: account.firstName,
        lastName: 'Test',
        email: account.email,
        roles: [account.role],
      },
      { actorId: SYSTEM_ACTOR_ID, actorKind: 'SYSTEM', status: 'ACTIVE' },
    );
    created += 1;
  }
  return created;
}
