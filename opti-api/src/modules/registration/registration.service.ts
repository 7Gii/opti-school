import { SYSTEM_ACTOR_ID } from '../../common/audit/audit.js';
import { assertPasswordPolicy, hashPassword } from '../../common/auth/password.js';
import { assertHuman, REGISTER_ACTION } from '../../common/captcha/turnstile.js';
import { consumeAttempt } from '../../common/auth/rate-limiter.js';
import { loadSchool } from '../../common/auth/school-context.js';
import { sha256 } from '../../common/auth/sessions.js';
import { findCountry } from '../../common/countries.js';
import { AppError } from '../../common/errors/app-error.js';
import { logger } from '../../common/logger.js';
import { renderMail } from '../../common/mail/layout.js';
import { sendMail } from '../../common/mail/mailer.js';
import { schoolSignInUrl } from '../../common/links.js';
import { redis } from '../../common/redis.js';
import { isValidSchoolCode } from '../../db/schema-names.js';
import { withPublic, withTenant } from '../../db/tenant.js';
import { provisionSchool } from '../schools/provisioning.service.js';
import { findSchoolByCode } from '../schools/school.repository.js';
import { setPassword } from '../users/user.repository.js';
import { createUser } from '../users/user.service.js';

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

/** Whether a school code is free (US-55). Says nothing else about the school that holds it. */
export async function isCodeAvailable(code: string, ip: string): Promise<boolean> {
  await consumeAttempt('register-code', [`ip:${ip}`], CODE_CHECK_LIMIT);
  if (!isValidSchoolCode(code)) return false;
  return (await withPublic((db) => findSchoolByCode(db, code))) === undefined;
}

async function open(input: Registration, correlationId: string): Promise<RegistrationResult> {
  const actor = { actorId: SYSTEM_ACTOR_ID, actorKind: 'SYSTEM' as const, correlationId };
  // Every country of the catalogue is open (decision of 04/12/2026); any other is refused.
  const country = findCountry(input.countryCode);
  if (!country) throw new AppError('COUNTRY_NOT_OPEN', 400, 'Country not open to registration');
  const passwordHash = await hashPassword(input.password);
  const school = await provisionSchool(
    {
      code: input.code,
      name: input.schoolName,
      countryCode: country.code,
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
    // The link opens the sign-in of this school, not the one of the platform.
    const signIn = schoolSignInUrl(school.code);
    await sendMail({
      to: input.email,
      template: 'SCHOOL_WELCOME',
      subject: `Bienvenue sur opti-school, ${input.schoolName}`,
      ...renderMail({
        preview: `L'espace de ${input.schoolName} est ouvert.`,
        schoolName: input.schoolName,
        title: "L'espace de votre école est ouvert",
        greeting: `Bonjour ${input.firstName},`,
        paragraphs: [
          `${input.schoolName} a son espace sur opti-school, et vous en êtes le directeur ou la directrice.`,
          "Connectez-vous avec votre adresse e-mail et le mot de passe choisi à l'inscription, puis invitez votre équipe.",
        ],
        action: { label: 'Se connecter à mon école', url: signIn },
        details: [
          { label: "Code de l'école", value: school.code },
          { label: 'Adresse de connexion', value: signIn, url: signIn },
          { label: 'Identifiant', value: input.email },
        ],
        footer:
          "Vous recevez cet e-mail parce que l'espace de cette école vient d'être ouvert avec votre adresse.",
      }),
    });
  } catch (error) {
    // The school is open: a mail failure is shown on the success screen, never a rollback.
    logger.warn({ err: error, schoolId: school.schoolId }, 'Welcome e-mail not sent');
    welcomeMailSent = false;
  }
  return { schoolId: school.schoolId, code: school.code, name: input.schoolName, welcomeMailSent };
}

/**
 * Self-registration of a school (US-55), the only way a school is opened: Atlas opens none
 * (decision of 04/12/2026). Origin SELF_REGISTRATION. Limited per IP and per e-mail, and checked
 * by Cloudflare Turnstile (decision of 05/12/2026); a repeat with the same idempotency key
 * (double click, retry after a timeout) returns the first answer instead of a second school.
 */
export async function registerSchool(
  input: Registration,
  context: {
    ip: string;
    correlationId: string;
    idempotencyKey: string | null;
    captchaToken?: string | undefined;
  },
): Promise<RegistrationResult> {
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
    // After the limiter: a robot cannot make the API call Cloudflare without end.
    await assertHuman(context.captchaToken, context.ip, REGISTER_ACTION);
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
