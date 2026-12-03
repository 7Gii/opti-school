import { SYSTEM_ACTOR_ID } from '../../common/audit/audit.js';
import { assertPasswordPolicy, hashPassword } from '../../common/auth/password.js';
import { consumeAttempt } from '../../common/auth/rate-limiter.js';
import { loadSchool } from '../../common/auth/school-context.js';
import { sha256 } from '../../common/auth/sessions.js';
import { AppError } from '../../common/errors/app-error.js';
import { logger } from '../../common/logger.js';
import { sendMail } from '../../common/mail/mailer.js';
import { redis } from '../../common/redis.js';
import { env } from '../../config/env.js';
import { isValidSchoolCode } from '../../db/schema-names.js';
import { withPublic, withTenant } from '../../db/tenant.js';
import { provisionSchool } from '../schools/provisioning.service.js';
import { findSchoolByCode } from '../schools/school.repository.js';
import { setPassword } from '../users/user.repository.js';
import { createUser } from '../users/user.service.js';
import { openCountries } from './countries.js';

export interface Registration {
  schoolName: string;
  code: string;
  countryCode: string;
  firstName: string;
  lastName: string;
  email: string;
  password: string;
}

export interface RegistrationResult {
  schoolId: string;
  code: string;
  name: string;
  /** False when the welcome e-mail could not leave: the school is open all the same. */
  welcomeMailSent: boolean;
}

const IDEMPOTENCY_TTL_SECONDS = 24 * 60 * 60;
const PENDING = 'PENDING';
/** The live check of the code runs at each pause of the typing: a wider limit than a sign-in. */
const CODE_CHECK_LIMIT = 60;

function assertOpen(): void {
  if (!env().SELF_REGISTRATION_ENABLED)
    throw new AppError('REGISTRATION_CLOSED', 403, 'Self-registration is closed');
}

/** Whether a school code is free (US-55). Says nothing else about the school that holds it. */
export async function isCodeAvailable(code: string, ip: string): Promise<boolean> {
  assertOpen();
  await consumeAttempt('register-code', [`ip:${ip}`], CODE_CHECK_LIMIT);
  if (!isValidSchoolCode(code)) return false;
  return (await withPublic((db) => findSchoolByCode(db, code))) === undefined;
}

async function open(input: Registration, correlationId: string): Promise<RegistrationResult> {
  const actor = { actorId: SYSTEM_ACTOR_ID, actorKind: 'SYSTEM' as const, correlationId };
  const country = openCountries().find((item) => item.code === input.countryCode);
  if (!country) throw new AppError('COUNTRY_NOT_OPEN', 400, 'Country not open to registration');
  const passwordHash = await hashPassword(input.password);
  const school = await provisionSchool(
    {
      code: input.code,
      name: input.schoolName,
      countryCode: country.code,
      timezone: country.timezone,
      currencyCode: country.currencyCode,
      registeredVia: 'SELF_REGISTRATION',
    },
    actor,
  );
  const context = await loadSchool(school.schoolId);
  if (!context) throw new AppError('NOT_FOUND', 404);
  // The director chose the password on the form: the account is active at once.
  const director = await createUser(
    context,
    {
      firstName: input.firstName,
      lastName: input.lastName,
      email: input.email,
      roles: ['DIRECTOR'],
    },
    { ...actor, status: 'INVITED' },
  );
  await withTenant(context, (db) => setPassword(db, director.userId, passwordHash));

  let welcomeMailSent = true;
  try {
    await sendMail({
      to: input.email,
      template: 'SCHOOL_WELCOME',
      subject: `Bienvenue sur opti-school, ${input.schoolName}`,
      text: `Bonjour ${input.firstName}, l'espace de ${input.schoolName} (code ${input.code}) est ouvert. Connectez-vous avec votre e-mail et votre mot de passe : ${env().WEB_APP_URL}/login`,
    });
  } catch (error) {
    // The school is open: a mail failure is shown on the success screen, never a rollback.
    logger.warn({ err: error, schoolId: school.schoolId }, 'Welcome e-mail not sent');
    welcomeMailSent = false;
  }
  return { schoolId: school.schoolId, code: school.code, name: input.schoolName, welcomeMailSent };
}

/**
 * Self-registration of a school (US-55): same provisioning as Atlas with the origin
 * SELF_REGISTRATION. Limited per IP and per e-mail; a repeat with the same idempotency key
 * (double click, retry after a timeout) returns the first answer instead of a second school.
 */
export async function registerSchool(
  input: Registration,
  context: { ip: string; correlationId: string; idempotencyKey: string | null },
): Promise<RegistrationResult> {
  assertOpen();
  const slot = context.idempotencyKey
    ? `opti:idem:register:${sha256(context.idempotencyKey)}`
    : null;
  if (slot) {
    const taken = await redis().set(slot, PENDING, 'EX', IDEMPOTENCY_TTL_SECONDS, 'NX');
    if (taken === null) {
      const stored = await redis().get(slot);
      if (stored && stored !== PENDING) return JSON.parse(stored) as RegistrationResult;
      throw new AppError('REQUEST_IN_PROGRESS', 409, 'The same request is still running');
    }
  }
  try {
    await consumeAttempt('register', [
      `ip:${context.ip}`,
      `email:${sha256(input.email.toLowerCase())}`,
    ]);
    assertPasswordPolicy(input.password);
    const result = await open(input, context.correlationId);
    if (slot) await redis().set(slot, JSON.stringify(result), 'EX', IDEMPOTENCY_TTL_SECONDS);
    return result;
  } catch (error) {
    // A refused request may be sent again once corrected.
    if (slot) await redis().del(slot);
    throw error;
  }
}
